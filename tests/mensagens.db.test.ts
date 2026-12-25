/** Fila de mensagens automáticas e respostas dos pacientes contra o banco. Nenhuma mensagem sai: o envio é falso. */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db";
import { confirmToken } from "@/lib/confirm-link";
import { runMessageQueue } from "@/lib/messaging/dispatcher";
import { handleWebhook } from "@/lib/messaging/inbound";
import { DEFAULT_AUTO, type AutoMode, type Outgoing } from "@/lib/messaging/policy";
import { saveAutoSettings } from "@/lib/messaging/settings";

const run = process.env.SKIP_DB === "1" ? describe.skip : describe;
const HOUR = 3600_000;

run("mensagens automáticas no banco", () => {
  const ids: Record<string, string> = {};
  const tag = `m${Date.now()}`;
  const phone = `55169${String(Date.now()).slice(-8)}`;
  // Meio-dia em São Paulo, para cair na janela de envio seja qual for a hora do teste
  const now = new Date(`${new Date(Date.now() + 24 * HOUR).toISOString().slice(0, 10)}T15:00:00Z`);
  let saved: string | null = null;
  let seq = 0;
  const outbox: { to: string; o: Outgoing; token: string }[] = [];
  const send = async (to: string, o: Outgoing, token: string) => {
    if (to === phone || to === `${phone}9`) outbox.push({ to, o, token });
    return { ok: true as const, id: `wamid.${tag}.${++seq}` };
  };
  const mode = (m: AutoMode) => saveAutoSettings({ ...DEFAULT_AUTO, mode: m });
  const mine = () => db.messageJob.findMany({ where: { appointmentId: ids.appt }, orderBy: { createdAt: "asc" } });
  const reset = (hours: number, data: object = {}) =>
    db.appointment.update({
      where: { id: ids.appt },
      data: {
        startsAt: new Date(now.getTime() + hours * HOUR), endsAt: new Date(now.getTime() + (hours + 0.5) * HOUR), createdAt: new Date(now.getTime() - 240 * HOUR),
        status: "AGENDADO", patientReply: null, patientReplyAt: null, reminderSentAt: null, reminderSentBy: null, arrivedAt: null, startedAt: null, confirmedAt: null, confirmationOrigin: null, ...data,
      },
    });
  const reply = vi.fn(async () => ({ ok: true as const, id: "x" }));
  const receive = (m: object, id = `in.${tag}.${++seq}`) =>
    handleWebhook({ entry: [{ changes: [{ value: { metadata: { phone_number_id: "pid" }, messages: [{ id, from: phone, type: "text", ...m }] } }] }] }, reply);

  beforeAll(async () => {
    vi.stubEnv("WHATSAPP_PHONE_ID", "pid");
    saved = (await db.setting.findUnique({ where: { key: "whatsapp.automatico" } }))?.value ?? null;
    const spec = await db.specialty.create({ data: { name: `Spec ${tag}` } });
    const svc = await db.service.create({ data: { name: `Sessão ${tag}`, durationMin: 30, priceCents: 0, specialtyId: spec.id } });
    const room = await db.room.create({ data: { name: `Sala ${tag}` } });
    const pro = await db.professional.create({ data: { name: `Dra ${tag}`, council: "CRFA", councilNumber: "1", specialtyId: spec.id, phone: `${phone}9` } });
    const pat = await db.patient.create({ data: { name: `Paciente ${tag}`, contacts: { create: { kind: "WHATSAPP", value: phone } } } });
    const a = await db.appointment.create({ data: { patientId: pat.id, professionalId: pro.id, roomId: room.id, serviceId: svc.id, priceCents: 0, startsAt: now, endsAt: new Date(now.getTime() + HOUR) } });
    Object.assign(ids, { spec: spec.id, svc: svc.id, room: room.id, pro: pro.id, pat: pat.id, appt: a.id });
  });
  beforeEach(async () => {
    await db.messageJob.deleteMany({ where: { appointmentId: ids.appt } });
    await db.patient.update({ where: { id: ids.pat }, data: { autoMessagesOffAt: null } });
    outbox.length = 0;
    reply.mockClear();
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    if (saved === null) await db.setting.deleteMany({ where: { key: "whatsapp.automatico" } });
    else await db.setting.update({ where: { key: "whatsapp.automatico" }, data: { value: saved } });
    await db.inboundMessage.deleteMany({ where: { from: phone } });
    await db.appointment.delete({ where: { id: ids.appt } });
    await db.patient.delete({ where: { id: ids.pat } });
    await db.professional.delete({ where: { id: ids.pro } });
    await db.room.delete({ where: { id: ids.room } });
    await db.service.delete({ where: { id: ids.svc } });
    await db.specialty.delete({ where: { id: ids.spec } });
  });

  it("desligado não cria nada; teste registra sem enviar", async () => {
    await reset(47);
    await mode("desligado");
    await runMessageQueue(now, send);
    expect(await mine()).toEqual([]);
    await mode("teste");
    await runMessageQueue(now, send);
    expect((await mine()).map((j) => [j.kind, j.status])).toEqual([["CONFIRMACAO_48H", "SIMULADA"]]);
    expect(outbox).toEqual([]);
  });

  it("ligado envia uma vez só, mesmo com execuções simultâneas", async () => {
    await reset(23);
    await mode("ligado");
    await Promise.all([runMessageQueue(now, send), runMessageQueue(now, send)]);
    await runMessageQueue(now, send);
    expect(outbox.map((x) => [x.o.template, x.token])).toEqual([["confirmacao_consulta", confirmToken(ids.appt)]]);
    expect((await mine()).map((j) => j.status)).toEqual(["ENVIADA"]);
    expect((await db.appointment.findUniqueOrThrow({ where: { id: ids.appt } })).reminderSentBy).toBe("WhatsApp automático");
  });

  it("falha temporária tenta de novo; envio incerto não repete", async () => {
    await reset(47);
    await mode("ligado");
    await runMessageQueue(now, async () => ({ ok: false, error: "429", retry: true }));
    let [j] = await mine();
    expect([j.status, j.nextAttemptAt > now]).toEqual(["PENDENTE", true]);
    await runMessageQueue(new Date(now.getTime() + 5 * 60_000), async () => ({ ok: false, error: "incerto", retry: false }));
    [j] = await mine();
    expect([j.status, j.attempts]).toEqual(["FALHOU", 2]);
  });

  it("descarta o aviso pendente quando o atendimento é cancelado", async () => {
    await reset(47);
    await mode("ligado");
    await runMessageQueue(now, async () => ({ ok: false, error: "429", retry: true }));
    await db.appointment.update({ where: { id: ids.appt }, data: { status: "CANCELADO" } });
    await runMessageQueue(new Date(now.getTime() + 5 * 60_000), send);
    expect((await mine()).map((j) => j.status)).toEqual(["DESCARTADA"]);
    expect(outbox).toEqual([]);
  });

  it("chegada avisa o profissional, e não depois que o atendimento começou", async () => {
    await mode("ligado");
    await reset(0.2, { arrivedAt: now, startedAt: now, status: "CONFIRMADO" });
    await runMessageQueue(now, send);
    expect(outbox).toEqual([]);
    await reset(0.2, { arrivedAt: now, status: "CONFIRMADO" });
    await runMessageQueue(now, send);
    await runMessageQueue(now, send);
    expect(outbox.map((x) => [x.to, x.o.template])).toEqual([[`${phone}9`, "chegada_paciente"]]);
  });

  it("botão confirma o atendimento; o mesmo aviso repetido pela Meta não conta duas vezes", async () => {
    await reset(47);
    await mode("ligado");
    const id = `dup.${tag}`;
    const tap = { type: "button", button: { text: "Confirmar", payload: `c:${confirmToken(ids.appt)}` } };
    await receive(tap, id);
    await receive(tap, id);
    const a = await db.appointment.findUniqueOrThrow({ where: { id: ids.appt } });
    expect([a.status, a.patientReply, a.confirmationOrigin]).toEqual(["CONFIRMADO", "CONFIRMOU", "WHATSAPP_AUTOMATICO"]);
    expect(a.confirmedAt).not.toBeNull();
    expect(reply).toHaveBeenCalledTimes(1);
  });

  it("código adulterado e resposta a horário antigo vão para a recepção", async () => {
    await reset(47);
    await mode("ligado");
    await receive({ type: "button", button: { text: "Confirmar", payload: `c:${ids.appt}.AAAAAAAAAAAAAAAA` } });
    await runMessageQueue(now, send);
    const [job] = await mine();
    await db.appointment.update({ where: { id: ids.appt }, data: { startsAt: new Date(now.getTime() + 70 * HOUR), endsAt: new Date(now.getTime() + 71 * HOUR) } });
    await receive({ type: "button", button: { text: "Confirmar", payload: `c:${confirmToken(ids.appt)}` }, context: { id: job.providerId } });
    expect((await db.appointment.findUniqueOrThrow({ where: { id: ids.appt } })).status).toBe("AGENDADO");
    expect(await db.inboundMessage.count({ where: { from: phone, handledAt: null } })).toBe(2);
    expect(reply).not.toHaveBeenCalled();
  });

  it("texto SIM confirma; cancelamento nunca é automático; SAIR desliga os avisos", async () => {
    await reset(47);
    await mode("ligado");
    await runMessageQueue(now, send);
    await receive({ text: { body: "quero cancelar" } });
    expect((await db.appointment.findUniqueOrThrow({ where: { id: ids.appt } })).status).toBe("AGENDADO");
    await receive({ text: { body: "Sim" } });
    expect((await db.appointment.findUniqueOrThrow({ where: { id: ids.appt } })).status).toBe("CONFIRMADO");
    await receive({ text: { body: "SAIR" } });
    expect((await db.patient.findUniqueOrThrow({ where: { id: ids.pat } })).autoMessagesOffAt).toBeTruthy();
    await reset(23);
    await db.messageJob.deleteMany({ where: { appointmentId: ids.appt } });
    await runMessageQueue(now, send);
    expect(await mine()).toEqual([]);
  });

  it("situação da entrega só avança", async () => {
    await reset(47);
    await mode("ligado");
    await runMessageQueue(now, send);
    const [job] = await mine();
    const status = (s: string) => handleWebhook({ entry: [{ changes: [{ value: { metadata: { phone_number_id: "pid" }, statuses: [{ id: job.providerId!, status: s }] } }] }] }, reply);
    await status("read");
    await status("delivered");
    expect((await mine())[0].status).toBe("LIDA");
  });
});
