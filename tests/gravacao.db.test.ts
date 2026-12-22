/** Gravação da sessão contra o banco, com fornecedores falsos: nada sai da máquina. */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db";
import { DEFAULT_RECORDING, type Draft, type RecordingSettings } from "@/lib/recording/policy";
import { addSegment, closeForNote, discardRecording, finishRecording, purgeOldTranscripts, revokeConsent, startRecording } from "@/lib/recording/service";
import { saveRecordingSettings } from "@/lib/recording/settings";

const run = process.env.SKIP_DB === "1" ? describe.skip : describe;
type U = Parameters<typeof startRecording>[0];

run("gravação da sessão no banco", () => {
  const tag = `g${Date.now()}`;
  const ids: Record<string, string> = {};
  let user: U, other: U;
  let saved: string | null = null;
  const audio = new Uint8Array([1, 2, 3]);
  const transcribe = vi.fn(async () => `Voz 1: Olá Zuleica ${tag}, como foi a semana? Voz 2: foi boa, obrigada.`);
  const summarize = vi.fn<(text: string, area: string) => Promise<Draft>>(async () => ({ resumo: "Paciente relatou boa semana.", conduta: "Manter exercícios.", duvidas: [] }));
  const fake = { transcribe, summarize };
  const mode = (s: Partial<RecordingSettings>) => saveRecordingSettings({ ...DEFAULT_RECORDING, mode: "ligado", termApproved: true, ...s });
  const consent = (d: object = {}) => db.recordingConsent.create({
    data: { patientId: ids.pat, granted: true, fono: true, psico: false, signerName: "Fulana", signerRole: "PACIENTE", signedOn: new Date(), termVersion: 1, termText: "x", collectedBy: "t", ...d },
  });
  const begin = async () => {
    const r = await startRecording(user, ids.appt);
    if (!r.ok) throw new Error(r.message);
    return r;
  };
  const texts = () => db.recordingSegment.count({ where: { recording: { patientId: ids.pat } } });
  const clean = async () => {
    await db.sessionRecording.deleteMany({ where: { patientId: ids.pat } });
    await db.recordingConsent.deleteMany({ where: { patientId: ids.pat } });
    await db.clinicalNote.deleteMany({ where: { patientId: ids.pat, signedAt: null } });
  };

  beforeAll(async () => {
    for (const k of ["TRANSCRICAO_AWS_KEY_ID", "TRANSCRICAO_AWS_SECRET", "ANTHROPIC_API_KEY"]) vi.stubEnv(k, "falso");
    saved = (await db.setting.findUnique({ where: { key: "gravacao.ia" } }))?.value ?? null;
    const spec = await db.specialty.create({ data: { name: `Spec ${tag}` } });
    const svc = await db.service.create({ data: { name: `Sessão ${tag}`, durationMin: 30, priceCents: 0, specialtyId: spec.id } });
    const room = await db.room.create({ data: { name: `Sala ${tag}` } });
    const mk = async (n: string) => {
      const u = await db.user.create({ data: { name: `Dra ${n} ${tag}`, email: `${n}${tag}@teste.local`, passwordHash: "x", role: "FONOAUDIOLOGO" } });
      const p = await db.professional.create({ data: { name: u.name, council: "CRFA", councilNumber: "1", specialtyId: spec.id, userId: u.id } });
      return { user: (await db.user.findUniqueOrThrow({ where: { id: u.id }, include: { professional: true } })) as U, pro: p.id };
    };
    const a = await mk("a"), b = await mk("b");
    user = a.user; other = b.user;
    const pat = await db.patient.create({ data: { name: `Zuleica ${tag}` } });
    const now = new Date();
    const appt = await db.appointment.create({ data: { patientId: pat.id, professionalId: a.pro, roomId: room.id, serviceId: svc.id, priceCents: 0, startsAt: now, endsAt: new Date(now.getTime() + 1800_000) } });
    Object.assign(ids, { spec: spec.id, svc: svc.id, room: room.id, pat: pat.id, appt: appt.id, pa: a.pro, pb: b.pro, ua: a.user.id, ub: b.user.id });
  });
  beforeEach(async () => { await clean(); await mode({}); transcribe.mockClear(); summarize.mockClear(); });
  afterAll(async () => {
    vi.unstubAllEnvs();
    await clean();
    if (saved === null) await db.setting.deleteMany({ where: { key: "gravacao.ia" } });
    else await db.setting.update({ where: { key: "gravacao.ia" }, data: { value: saved } });
    await db.appointment.deleteMany({ where: { id: ids.appt } });
    await db.patient.deleteMany({ where: { id: ids.pat } });
    await db.professional.deleteMany({ where: { id: { in: [ids.pa, ids.pb] } } });
    await db.service.deleteMany({ where: { id: ids.svc } });
    await db.room.deleteMany({ where: { id: ids.room } });
    await db.specialty.deleteMany({ where: { id: ids.spec } });
    // Usuários ficam: a auditoria é imutável e aponta para eles
    await db.user.updateMany({ where: { id: { in: [ids.ua, ids.ub] } }, data: { active: false } });
  });

  it("não começa sem termo, com recusa, com outra área, desligada ou por outro profissional", async () => {
    expect(await startRecording(user, ids.appt)).toMatchObject({ ok: false, status: 403 });
    await consent({ granted: false, fono: false });
    expect(await startRecording(user, ids.appt)).toMatchObject({ ok: false, status: 403 });
    await consent({ fono: false, psico: true });
    expect(await startRecording(user, ids.appt)).toMatchObject({ ok: false, status: 403 });
    await consent();
    expect(await startRecording(other, ids.appt)).toMatchObject({ ok: false, status: 404 });
    await mode({ mode: "desligado" });
    expect(await startRecording(user, ids.appt)).toMatchObject({ ok: false, status: 403 });
    await mode({ termApproved: false });
    expect(await startRecording(user, ids.appt)).toMatchObject({ ok: false, status: 503 });
  });

  it("transcreve cada trecho uma vez, resume sem o nome do paciente e cria um rascunho não assinado", async () => {
    await consent();
    const { id } = await begin();
    expect((await addSegment(user, id, 0, 180, audio, fake)).ok).toBe(true);
    expect((await addSegment(user, id, 0, 180, audio, fake)).ok).toBe(true);
    expect(transcribe).toHaveBeenCalledTimes(1);
    expect(await finishRecording(user, id, 2, fake)).toMatchObject({ ok: false, status: 409 });
    await addSegment(user, id, 1, 60, audio, fake);
    const r = await finishRecording(user, id, 2, fake);
    expect(r.ok).toBe(true);
    const sent = summarize.mock.calls[0][0];
    expect(sent).toContain("[PACIENTE]");
    expect(sent).not.toMatch(/Zuleica/i);
    const note = await db.clinicalNote.findUniqueOrThrow({ where: { appointmentId: ids.appt } });
    expect(note).toMatchObject({ signedAt: null, aiAssisted: true, plan: "Manter exercícios.", authorId: ids.ua });
    expect((await db.sessionRecording.findUniqueOrThrow({ where: { id } })).seconds).toBe(240);
    // Repetir o pedido devolve o mesmo rascunho, sem chamar a IA de novo
    expect(await finishRecording(user, id, 2, fake)).toMatchObject({ ok: true, noteId: note.id });
    expect(summarize).toHaveBeenCalledTimes(1);
    expect(await texts()).toBe(2);
    await closeForNote(note.id, true);
    expect(await texts()).toBe(0);
    expect((await db.sessionRecording.findUniqueOrThrow({ where: { id } })).status).toBe("CONCLUIDA");
  });

  it("mantém o que o profissional já tinha escrito no rascunho", async () => {
    await consent();
    await db.clinicalNote.create({ data: { patientId: ids.pat, professionalId: ids.pa, authorId: ids.ua, appointmentId: ids.appt, date: new Date(), content: "Minha nota." } });
    const { id } = await begin();
    await addSegment(user, id, 0, 10, audio, fake);
    await finishRecording(user, id, 1, fake);
    expect((await db.clinicalNote.findUniqueOrThrow({ where: { appointmentId: ids.appt } })).content).toBe("Minha nota.\n\nPaciente relatou boa semana.");
  });

  it("falha do fornecedor não perde o texto e pode ser repetida", async () => {
    await consent();
    const { id } = await begin();
    transcribe.mockRejectedValueOnce(new Error("fora do ar"));
    expect(await addSegment(user, id, 0, 10, audio, fake)).toMatchObject({ ok: false, status: 502 });
    expect((await addSegment(user, id, 0, 10, audio, fake)).ok).toBe(true);
    summarize.mockRejectedValueOnce(new Error("fora do ar"));
    expect(await finishRecording(user, id, 1, fake)).toMatchObject({ ok: false, status: 502 });
    expect(await texts()).toBe(1);
    expect((await finishRecording(user, id, 1, fake)).ok).toBe(true);
  });

  it("dois pedidos de rascunho ao mesmo tempo geram um só", async () => {
    await consent();
    const { id } = await begin();
    await addSegment(user, id, 0, 10, audio, fake);
    const rs = await Promise.all([finishRecording(user, id, 1, fake), finishRecording(user, id, 1, fake)]);
    expect(rs.filter((r) => r.ok).length).toBeGreaterThanOrEqual(1);
    expect(summarize).toHaveBeenCalledTimes(1);
  });

  it("revogar apaga o texto e bloqueia o que vier depois, inclusive durante a transcrição", async () => {
    const c = await consent();
    const { id } = await begin();
    await addSegment(user, id, 0, 10, audio, fake);
    transcribe.mockImplementationOnce(async () => { await revokeConsent(user, c.id); return "texto que chegou tarde"; });
    expect(await addSegment(user, id, 1, 10, audio, fake)).toMatchObject({ ok: false, status: 403 });
    expect(await texts()).toBe(0);
    expect(await finishRecording(user, id, 1, fake)).toMatchObject({ ok: false, status: 403 });
    expect(await startRecording(user, ids.appt)).toMatchObject({ ok: false, status: 403 });
  });

  it("outro profissional não envia, não encerra e não descarta", async () => {
    await consent();
    const { id } = await begin();
    expect(await addSegment(other, id, 0, 10, audio, fake)).toMatchObject({ status: 404 });
    expect(await finishRecording(other, id, 1, fake)).toMatchObject({ status: 404 });
    expect(await discardRecording(other, id)).toMatchObject({ status: 404 });
  });

  it("respeita o limite de minutos e conta também o que foi descartado", async () => {
    await consent();
    const used = await db.sessionRecording.aggregate({ where: { simulated: false }, _sum: { seconds: true } });
    await mode({ monthlyMinutes: Math.ceil((used._sum.seconds ?? 0) / 60) + 1 });
    const { id } = await begin();
    await addSegment(user, id, 0, 120, audio, fake);
    expect((await discardRecording(user, id)).ok).toBe(true);
    expect(await texts()).toBe(0);
    expect(await startRecording(user, ids.appt)).toMatchObject({ ok: false, status: 429 });
  });

  it("apaga transcrições com mais de 7 dias", async () => {
    await consent();
    const { id } = await begin();
    await addSegment(user, id, 0, 10, audio, fake);
    await purgeOldTranscripts();
    expect(await texts()).toBe(1);
    await db.recordingSegment.updateMany({ where: { recordingId: id }, data: { createdAt: new Date(Date.now() - 8 * 86400_000) } });
    await purgeOldTranscripts();
    expect(await texts()).toBe(0);
  });
});
