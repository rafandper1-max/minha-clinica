/** Secretária virtual pelo webhook, contra o banco. O envio e o Claude são falsos. */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db";
import { addDays, todaySP } from "@/lib/format";
import { IDLE, type State } from "@/lib/assistant/engine";
import { attend, recentConversations, simulate } from "@/lib/assistant/service";
import { getAssistantSettings, saveAssistantSettings } from "@/lib/assistant/settings";
import { DEFAULT_ASSISTANT, type AssistantSettings } from "@/lib/assistant/policy";
import { confirmToken } from "@/lib/confirm-link";
import { handleWebhook } from "@/lib/messaging/inbound";
import { DEFAULT_AUTO, phoneKey } from "@/lib/messaging/policy";
import { saveAutoSettings } from "@/lib/messaging/settings";

const run = process.env.SKIP_DB === "1" ? describe.skip : describe;
const KEYS = ["whatsapp.automatico", "whatsapp.secretaria"];

run("secretária virtual no banco", () => {
  const tag = `v${Date.now()}`;
  const tail = String(Date.now()).slice(-7);
  const phone = `551698${tail}`;
  const stranger = `551697${tail}`;
  const ids: Record<string, string> = {};
  const saved = new Map<string, string | null>();
  let seq = 0;
  let sent: string[] = [];
  const reply = vi.fn(async (_to: string, text: string): Promise<{ ok: true; id: string } | { ok: false; error: string; retry: boolean }> => {
    sent.push(text);
    return { ok: true, id: "x" };
  });
  const hook = (from: string, m: object, id = `v.${tag}.${++seq}`) =>
    handleWebhook({ entry: [{ changes: [{ value: { metadata: { phone_number_id: "pid" }, messages: [{ id, from, type: "text", ...m }] } }] }] }, reply);
  const say = async (body: string, from = phone) => {
    sent = [];
    await hook(from, { text: { body } });
    return sent.join("\n");
  };
  const settings = (s: Partial<AssistantSettings> = {}) => saveAssistantSettings({ ...DEFAULT_ASSISTANT, mode: "ligada", marcar: true, serviceIds: [ids.svc], minLeadHours: 1, ...s });
  const appts = () => db.appointment.findMany({ where: { serviceId: ids.svc }, orderBy: { createdAt: "asc" }, include: { patient: true } });
  const queue = (from = phone) => db.inboundMessage.findMany({ where: { from, handledAt: null }, orderBy: { receivedAt: "asc" } });
  const existing = async () => {
    const startsAt = new Date(`${addDays(todaySP(), 20)}T13:00:00Z`);
    return db.appointment.create({ data: { patientId: ids.pat, professionalId: ids.pro, roomId: ids.room, serviceId: ids.svc, priceCents: 0, startsAt, endsAt: new Date(startsAt.getTime() + 30 * 60_000) } });
  };

  beforeAll(async () => {
    vi.stubEnv("WHATSAPP_PHONE_ID", "pid");
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    for (const key of KEYS) saved.set(key, (await db.setting.findUnique({ where: { key } }))?.value ?? null);
    const spec = await db.specialty.create({ data: { name: `Spec ${tag}` } });
    const room = await db.room.create({ data: { name: `Sala ${tag}` } });
    const svc = await db.service.create({ data: { name: `Sessão ${tag}`, durationMin: 30, priceCents: 15000, specialtyId: spec.id, roomIds: [room.id] } });
    const pro = await db.professional.create({ data: { name: `Dra ${tag}`, council: "CRFA", councilNumber: "1", specialtyId: spec.id, phone: `551696${tail}` } });
    const pat = await db.patient.create({ data: { name: `Paciente ${tag}`, contacts: { create: { kind: "WHATSAPP", value: phone } } } });
    Object.assign(ids, { spec: spec.id, room: room.id, svc: svc.id, pro: pro.id, pat: pat.id });
  });
  const clean = async () => {
    await db.inboundMessage.deleteMany({ where: { from: { endsWith: tail } } });
    await db.assistantReply.deleteMany({ where: { phone: { endsWith: tail } } });
    await db.assistantSession.deleteMany({ where: { phone: { endsWith: tail } } });
    await db.appointment.deleteMany({ where: { serviceId: ids.svc } });
    await db.waitlistEntry.deleteMany({ where: { serviceId: ids.svc } });
    await db.patient.deleteMany({ where: { id: { not: ids.pat }, contacts: { some: { value: { endsWith: tail } } } } });
  };
  beforeEach(async () => {
    await clean();
    await saveAutoSettings({ ...DEFAULT_AUTO, mode: "ligado" });
    await settings();
    reply.mockClear();
    sent = [];
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    await clean();
    for (const [key, value] of saved) {
      if (value === null) await db.setting.deleteMany({ where: { key } });
      else await db.setting.update({ where: { key }, data: { value } });
    }
    await db.patient.delete({ where: { id: ids.pat } });
    await db.professional.delete({ where: { id: ids.pro } });
    await db.service.delete({ where: { id: ids.svc } });
    await db.room.delete({ where: { id: ids.room } });
    await db.specialty.delete({ where: { id: ids.spec } });
  });

  it("desligada: ninguém recebe resposta e a mensagem fica com a recepção", async () => {
    await settings({ mode: "desligada" });
    expect(await say("quero marcar")).toBe("");
    expect(await queue()).toHaveLength(1);
    await db.setting.delete({ where: { key: "whatsapp.secretaria" } });
    expect((await getAssistantSettings()).mode).toBe("desligada");
  });

  it("marca na agenda real, com origem na auditoria, e não deixa nada na fila", async () => {
    await say("Oi, quero marcar");
    for (const x of ["1", "1", "1", "tanto faz", "1"]) await say(x);
    expect(await appts()).toHaveLength(0);
    expect(await say("sim")).toContain("Marcado:");
    const [a] = await appts();
    expect([a.patientId, a.status, a.priceCents, a.overbooked]).toEqual([ids.pat, "AGENDADO", 15000, false]);
    expect((await db.auditLog.findFirstOrThrow({ where: { entityId: a.id, action: "agendar" } })).data).toMatchObject({ origem: "Secretária virtual" });
    expect(await queue()).toHaveLength(0);
    expect((await recentConversations()).find((c) => c.phone === phoneKey(phone))!.lines.length).toBeGreaterThan(8);
  });

  it("número novo: cria a ficha básica só ao marcar", async () => {
    for (const x of ["quero marcar", `Bia Nova Souza`, "10/10/1990"]) await say(x, stranger);
    const find = () => db.patient.findMany({ where: { contacts: { some: { value: { endsWith: stranger.slice(-8) } } } } });
    expect(await find()).toHaveLength(0);
    for (const x of ["1", "1", "4", "1", "sim"]) await say(x, stranger);
    const [p] = await find();
    expect([p.name, p.incomplete]).toEqual(["Bia Nova Souza", true]);
    expect((await appts())[0].patientId).toBe(p.id);
  });

  it("mesmo nome com outro telefone: não duplica nem revela, passa para a recepção", async () => {
    await db.patient.update({ where: { id: ids.pat }, data: { name: "Zuleica Teste Única" } });
    for (const x of ["quero marcar", "Zuleica Teste Unica", "10/10/1990", "1", "1", "4", "1"]) await say(x, stranger);
    const out = await say("sim", stranger);
    await db.patient.update({ where: { id: ids.pat }, data: { name: `Paciente ${tag}` } });
    expect(out).not.toMatch(/ficha|cadastro/i);
    expect((await queue(stranger))[0].handoffReason).toContain("parece já ter ficha");
    expect(await appts()).toHaveLength(0);
  });

  it("sim no meio da conversa não confirma o aviso de outra consulta", async () => {
    const a = await existing();
    await db.messageJob.create({ data: { key: `t:${tag}:${a.startsAt.toISOString()}`, kind: "CONFIRMACAO_48H", appointmentId: a.id, to: phone, preview: "", status: "ENVIADA", providerId: `w.${tag}` } });
    for (const x of ["quero marcar", "1", "1", "1", "4", "1", "sim"]) await say(x);
    expect((await db.appointment.findUniqueOrThrow({ where: { id: a.id } })).status).toBe("AGENDADO");
    expect(await appts()).toHaveLength(2);
    // Sem conversa aberta, o mesmo "sim" volta a responder ao aviso
    await say("sim");
    expect((await db.appointment.findUniqueOrThrow({ where: { id: a.id } })).status).toBe("CONFIRMADO");
  });

  it("botão de remarcar: marca o pedido, oferece horários e muda", async () => {
    const a = await existing();
    await hook(phone, { type: "button", button: { payload: `r:${confirmToken(a.id)}`, text: "Preciso remarcar" } });
    expect(sent.join()).toContain("Vamos remarcar");
    expect((await db.appointment.findUniqueOrThrow({ where: { id: a.id } })).patientReply).toBe("REMARCAR");
    await say("4");
    await say("1");
    expect(await say("sim")).toContain("Remarcado:");
    const b = await db.appointment.findUniqueOrThrow({ where: { id: a.id } });
    expect(b.startsAt.getTime()).toBeLessThan(a.startsAt.getTime());
    expect([b.status, b.patientReply]).toEqual(["AGENDADO", null]);
  });

  it("horário tomado por outra pessoa enquanto o paciente pensava", async () => {
    for (const x of ["quero marcar", "1", "1", "1", "4", "1"]) await say(x);
    const { choice } = (await db.assistantSession.findUniqueOrThrow({ where: { phone: phoneKey(phone) } })).state as unknown as State;
    const startsAt = new Date(`${choice!.date}T00:00:00-03:00`);
    startsAt.setTime(startsAt.getTime() + choice!.minutes * 60_000);
    const other = await db.patient.create({ data: { name: `Outro ${tag}`, contacts: { create: { kind: "WHATSAPP", value: `551695${tail}` } } } });
    await db.appointment.create({ data: { patientId: other.id, professionalId: ids.pro, roomId: ids.room, serviceId: ids.svc, priceCents: 0, startsAt, endsAt: new Date(startsAt.getTime() + 30 * 60_000) } });
    expect(await say("sim")).toContain("acabou de ser ocupado");
    expect(await appts()).toHaveLength(1);
  });

  it("depois de passar para a recepção fica quieta até alguém tratar", async () => {
    expect(await say("quero cancelar minha consulta")).toContain("recepção");
    expect((await queue())[0].handoffReason).toContain("Pediu para cancelar");
    expect(await say("quero marcar")).toBe("");
    // Risco à vida é respondido mesmo assim
    expect(await say("quero morrer")).toContain("188");
    expect((await queue()).at(-1)!.urgent).toBe(true);
    await db.inboundMessage.updateMany({ where: { from: phone }, data: { handledAt: new Date() } });
    expect(await say("quero marcar")).toContain("Para quem");
  });

  it("áudio vai para a recepção; profissional da casa não recebe robô; repetição da Meta não responde de novo", async () => {
    await hook(phone, { type: "audio", audio: {} });
    expect(sent.join()).toContain("áudios");
    expect((await queue())[0].handoffReason).toContain("áudio");
    expect(await say("quero marcar", `551696${tail}`)).toBe("");
    await clean();
    sent = [];
    await hook(phone, { text: { body: "oi" } }, `dup.${tag}`);
    await hook(phone, { text: { body: "oi" } }, `dup.${tag}`);
    expect(sent).toHaveLength(2); // apresentação e menu, uma vez só
  });

  it("mensagens ao mesmo tempo são tratadas uma de cada vez e não marcam em dobro", async () => {
    for (const x of ["quero marcar", "1", "1", "1", "4", "1"]) await say(x);
    await Promise.all([hook(phone, { text: { body: "sim" } }), hook(phone, { text: { body: "sim" } })]);
    expect(await appts()).toHaveLength(1);
  });

  it("resposta que a Meta não aceitou: marcou, mas avisa a recepção", async () => {
    for (const x of ["quero marcar", "1", "1", "1", "4", "1"]) await say(x);
    reply.mockResolvedValueOnce({ ok: false, error: "fora do ar", retry: false });
    await say("sim");
    expect(await appts()).toHaveLength(1);
    expect((await queue())[0].handoffReason).toContain("marcou, mas o paciente não foi avisado");
  });

  it("conversa parada há mais de duas horas recomeça", async () => {
    await say("quero marcar");
    const send = vi.fn(async () => ({ ok: true as const, id: "x" }));
    const later = new Date(Date.now() + 3 * 3_600_000);
    await attend(phone, { id: "nenhum", text: "oi" }, send, { now: later });
    expect(send.mock.calls.map((c) => (c as unknown as string[])[1]).join()).toContain("Sou a assistente virtual");
  });

  it("simulador percorre a agenda real sem gravar nada", async () => {
    const s = await getAssistantSettings();
    let state: State = IDLE;
    let last = "";
    for (const x of ["quero marcar", "1", "1", "1", "4", "1", "sim"]) {
      const t = await simulate(x, phone, state, s);
      state = t.state;
      last = t.action ?? "";
    }
    expect(last).toBe("marcou");
    expect(await appts()).toHaveLength(0);
    expect(await db.assistantSession.count({ where: { phone: phoneKey(phone) } })).toBe(0);
  });
});
