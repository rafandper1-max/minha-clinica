import "server-only";
import type { Prisma } from "@prisma/client";
import { audit } from "../audit";
import { confirmAppointment } from "../attendance";
import { getClient } from "../branding";
import { spDateOf, spInstant, spMinutesOf } from "../calendar";
import { db } from "../db";
import { todaySP } from "../format";
import { findFreeSlots } from "../free-slots";
import type { SendResult } from "../messaging/cloud-api";
import { patientsByPhone } from "../messaging/phone-owners";
import { phoneKey } from "../messaging/policy";
import { PACKAGE_APPTS, packageBalance } from "../packages";
import { createBasicPatient, normalizeName } from "../patient-registration";
import { createAppointments, moveAppointment, PackageError, ScheduleConflictError } from "../scheduling";
import { converse, IDLE, receiveMedia, startReschedule, type Deps, type NewPatient, type Outcome, type State, type Turn } from "./engine";
import { claudeInterpreter, type Interpreter } from "./interpreter";
import { readIntent, slotLabel, type AssistantSettings } from "./policy";
import { getAssistantSettings } from "./settings";

const ORIGIN = "Secretária virtual";
/** Conversa parada há mais que isto recomeça do zero: os horários oferecidos já envelheceram. */
const SESSION_MS = 2 * 3_600_000;
/** Enquanto a recepção não trata o que recebeu, a secretária virtual fica quieta com aquele número. */
const HUMAN_MS = 24 * 3_600_000;
const BUSY_MS = 45_000;
const MAX_REPLIES_PER_DAY = 60;

export const missingAssistantAi = () => !process.env.ANTHROPIC_API_KEY?.trim();
const interpreterFor = (s: AssistantSettings): Interpreter | null => (s.ai && !missingAssistantAi() ? claudeInterpreter : null);

class NeedsReception extends Error {}

/** Consultas e ações reais. `phone` é quem está conversando. */
export function realDeps(phone: string, settings: AssistantSettings, interpret: Interpreter | null): Deps {
  /** Só cria a ficha na hora de marcar, para conversa abandonada não virar cadastro. */
  async function ensurePatient(patientId: string | null, p: NewPatient | null): Promise<string> {
    if (patientId) return patientId;
    if (!p) throw new NeedsReception("Faltaram os dados do paciente");
    const mine = (await patientsByPhone(phone)).find((x) => normalizeName(x.name) === normalizeName(p.name));
    if (mine?.active) return mine.id;
    const data = { name: p.name, phone, birthDate: p.birth ?? null, guardianName: p.guardian ?? null };
    let r = await createBasicPatient(data, { source: ORIGIN });
    // Mesmo telefone com outro nome é a família; mesmo nome em outro telefone, só a recepção pode dizer se é a mesma pessoa
    if (!r.ok && r.duplicates?.length && r.duplicates.every((d) => d.reason === "telefone" && normalizeName(d.name) !== normalizeName(p.name))) {
      r = await createBasicPatient(data, { source: ORIGIN, confirmedNew: true });
    }
    if (!r.ok) throw new NeedsReception(r.duplicates?.length ? "Quer marcar e parece já ter ficha com outro telefone" : `Não consegui cadastrar: ${r.message}`);
    return r.id;
  }
  async function attempt(run: () => Promise<void>): Promise<Outcome> {
    try {
      await run();
      return { ok: true };
    } catch (e) {
      if (e instanceof ScheduleConflictError) return { ok: false, why: "ocupado" };
      if (e instanceof PackageError || e instanceof NeedsReception) return { ok: false, why: "recepcao", reason: e.message.replace(/\.$/, "") };
      throw e;
    }
  }

  return {
    patients: () => patientsByPhone(phone),
    services: async () =>
      (await db.service.findMany({ where: { id: { in: settings.serviceIds }, active: true, kind: { not: "PRODUTO" } }, orderBy: { name: "asc" }, select: { id: true, name: true } })).map((s) => ({ id: s.id, label: s.name })),
    insurances: async () =>
      (await db.insuranceProvider.findMany({ where: { id: { in: settings.insuranceIds }, active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } })).map((i) => ({ id: i.id, label: i.name })),
    upcoming: async (ids) =>
      (await db.appointment.findMany({
        where: { patientId: { in: ids }, startsAt: { gt: new Date() }, status: { in: ["AGENDADO", "CONFIRMADO"] }, arrivedAt: null },
        orderBy: { startsAt: "asc" }, take: 20,
        include: { patient: { select: { name: true } }, professional: { select: { name: true } }, service: { select: { name: true } }, package: { select: { expiresOn: true } } },
      })).map((a) => ({
        id: a.id, patientId: a.patientId, patientName: a.patient.name, startsAt: a.startsAt.toISOString(),
        label: slotLabel({ date: spDateOf(a.startsAt), minutes: spMinutesOf(a.startsAt), professionalName: a.professional.name }),
        serviceId: a.serviceId, serviceName: a.service.name, insuranceId: a.insuranceId, professionalId: a.professionalId, professionalName: a.professional.name,
        until: a.package?.expiresOn?.toISOString().slice(0, 10) ?? null,
      })),
    history: async (patientId, serviceId) => {
      const service = await db.service.findUniqueOrThrow({ where: { id: serviceId }, select: { specialtyId: true } });
      const [packages, last] = await Promise.all([
        db.sessionPackage.findMany({ where: { patientId, serviceId, status: "ATIVO" }, orderBy: { startsOn: "asc" }, include: { ...PACKAGE_APPTS, professional: { select: { id: true, name: true, active: true } } } }),
        db.appointment.findFirst({
          where: { patientId, service: { specialtyId: service.specialtyId }, status: { in: ["AGENDADO", "CONFIRMADO", "REALIZADO", "FALTOU"] }, professional: { active: true } },
          orderBy: { startsAt: "desc" }, select: { professional: { select: { id: true, name: true } } },
        }),
      ]);
      const today = todaySP();
      const pkg = packages.find((p) => (!p.expiresOn || p.expiresOn.toISOString().slice(0, 10) >= today) && packageBalance(p.sessionsTotal, p.noShowConsumes, p.appointments).available > 0);
      const pro = pkg?.professional?.active ? pkg.professional : last?.professional;
      return {
        packageId: pkg?.id ?? null, insuranceId: pkg?.insuranceId ?? null, until: pkg?.expiresOn?.toISOString().slice(0, 10) ?? null,
        professional: pro ? { id: pro.id, label: pro.name } : null,
      };
    },
    slots: (q) => findFreeSlots({ ...q, limit: 100 }),
    book: (r) =>
      attempt(async () => {
        const patientId = await ensurePatient(r.patientId, r.newPatient);
        const [a] = await createAppointments([{
          patientId, professionalId: r.slot.professionalId, roomId: r.slot.roomId, serviceId: r.serviceId, insuranceId: r.insuranceId, packageId: r.packageId,
          startsAt: spInstant(r.slot.date, r.slot.minutes), notes: `Marcado pela ${ORIGIN.toLowerCase()} no WhatsApp`,
        }]);
        await audit(null, "agendar", "Appointment", a.id, { origem: ORIGIN });
      }),
    move: (id, slot) =>
      attempt(async () => {
        // A conversa pode ter parado enquanto a recepção mexia: só remarca o que ainda está marcado
        const a = await db.appointment.findUnique({ where: { id }, select: { status: true, arrivedAt: true, startsAt: true } });
        if (!a || !["AGENDADO", "CONFIRMADO"].includes(a.status) || a.arrivedAt || a.startsAt <= new Date()) throw new NeedsReception("Quer remarcar um horário que não está mais em aberto");
        const r = await moveAppointment(id, { startsAt: spInstant(slot.date, slot.minutes), professionalId: slot.professionalId, roomId: slot.roomId });
        await audit(null, "remarcar", "Appointment", id, { origem: ORIGIN, antes: r.before, depois: r.after });
      }),
    confirm: async (id) => {
      const ok = await confirmAppointment(id, { origin: "IA" });
      if (ok) await db.appointment.update({ where: { id }, data: { patientReply: "CONFIRMOU", patientReplyAt: new Date(), replyHandledAt: null } });
      return ok;
    },
    waitlist: (r) =>
      attempt(async () => {
        const patientId = await ensurePatient(r.patientId, r.newPatient);
        const where = { patientId, serviceId: r.serviceId, status: "AGUARDANDO" as const };
        if (await db.waitlistEntry.findFirst({ where })) return;
        const e = await db.waitlistEntry.create({
          data: { ...where, professionalId: r.professionalId, periods: r.preference.period ? [r.preference.period] : [], weekdays: r.preference.weekdays ?? [], notes: "Pedido pelo WhatsApp", createdBy: ORIGIN },
        });
        await audit(null, "lista_espera_incluir", "WaitlistEntry", e.id, { origem: ORIGIN, paciente: patientId });
      }),
    interpret,
  };
}

/** Consulta a agenda de verdade, mas não cadastra, não marca e não remarca nada. */
export const simulatedDeps = (d: Deps): Deps => ({
  ...d, book: async () => ({ ok: true }), move: async () => ({ ok: true }), confirm: async () => true, waitlist: async () => ({ ok: true }),
});

/** Uma mensagem no simulador das Configurações: nada é gravado nem enviado. */
export async function simulate(text: string, phone: string, state: State, settings: AssistantSettings): Promise<Turn> {
  return converse(text, state, { settings, clinic: getClient().nomeCurto, now: new Date(), bookingsToday: 0, deps: simulatedDeps(realDeps(phone, settings, interpreterFor(settings))) });
}

/** Há uma pergunta em aberto? Então "sim" responde à conversa, e não ao aviso de confirmação. */
export async function conversationOpen(from: string, now = new Date()): Promise<boolean> {
  if ((await getAssistantSettings()).mode !== "ligada") return false;
  const s = await db.assistantSession.findUnique({ where: { phone: phoneKey(from) } });
  return !!s && !!(s.state as State).step && now.getTime() - s.updatedAt.getTime() < SESSION_MS;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Mensagens seguidas do mesmo número são tratadas uma de cada vez. */
async function claim(phone: string, wait: number) {
  await db.assistantSession.createMany({ data: { phone, state: IDLE as Prisma.InputJsonObject, day: todaySP() }, skipDuplicates: true });
  for (const end = Date.now() + wait; ; await sleep(200)) {
    const now = new Date();
    // SQL direto: updatedAt marca a última conversa e não pode mudar só por pegar a vez
    const got = await db.$executeRaw`UPDATE "AssistantSession" SET "busyUntil" = ${new Date(now.getTime() + BUSY_MS)} WHERE phone = ${phone} AND ("busyUntil" IS NULL OR "busyUntil" < ${now})`;
    if (got) return db.assistantSession.findUniqueOrThrow({ where: { phone } });
    if (Date.now() >= end) return null;
  }
}

export type Handled = { answered: true } | { answered: false; reason: string | null; urgent: boolean };

/**
 * Atende uma mensagem real. `answered: false` deixa a mensagem na fila da recepção; o motivo, quando há, aparece lá.
 * Chamar só com as mensagens automáticas ligadas, porque é o mesmo número que envia.
 */
export async function attend(
  from: string,
  message: { id: string; text: string; media?: boolean; rescheduleId?: string | null },
  send: (to: string, text: string) => Promise<SendResult>,
  opts: { interpret?: Interpreter | null; now?: Date; wait?: number } = {},
): Promise<Handled> {
  const quiet: Handled = { answered: false, reason: null, urgent: false };
  const settings = await getAssistantSettings();
  if (settings.mode !== "ligada") return quiet;
  const phone = phoneKey(from);
  const session = await claim(phone, opts.wait ?? 20_000);
  if (!session) return quiet;
  const now = opts.now ?? new Date();
  const today = todaySP(now);
  const fresh = session.day === today ? { replies: session.replies, bookings: session.bookings } : { replies: 0, bookings: 0 };
  let next: State = IDLE;
  let counts = fresh;
  try {
    const withHuman = await db.inboundMessage.count({
      where: { id: { not: message.id }, from: { endsWith: from.slice(-8) }, handledAt: null, handoffReason: { not: null }, receivedAt: { gte: new Date(now.getTime() - HUMAN_MS) } },
    });
    const pro = await db.professional.count({ where: { active: true, phone: { endsWith: from.slice(-8) } } });
    // Sinal de risco recebe os telefones de emergência mesmo com a recepção já avisada
    if (pro || (withHuman && readIntent(message.text) !== "URGENCIA")) return quiet;
    if (fresh.replies >= MAX_REPLIES_PER_DAY) return { answered: false, reason: "Muitas mensagens hoje: a secretária virtual parou de responder", urgent: false };

    const stored = session.state as State;
    const state = now.getTime() - session.updatedAt.getTime() < SESSION_MS ? stored : IDLE;
    const deps = realDeps(from, settings, opts.interpret === undefined ? interpreterFor(settings) : opts.interpret);
    const ctx = { settings, clinic: getClient().nomeCurto, now, deps, bookingsToday: fresh.bookings };
    const turn = message.media
      ? receiveMedia(state)
      : message.rescheduleId && settings.remarcar ? await startReschedule(message.rescheduleId, state, ctx) : await converse(message.text, state, ctx);
    next = turn.state;
    counts = { replies: fresh.replies + turn.replies.length, bookings: fresh.bookings + (turn.action === "marcou" || turn.action === "espera" ? 1 : 0) };

    for (const text of turn.replies) {
      const r = await send(from, text);
      await db.assistantReply.create({ data: { phone, text, error: r.ok ? null : r.error } });
      if (!r.ok) {
        next = IDLE;
        const done = turn.action ? ` Atenção: ela ${turn.action === "espera" ? "incluiu na lista de espera" : turn.action}, mas o paciente não foi avisado.` : "";
        return { answered: false, reason: turn.handoff?.reason ?? `A resposta da secretária virtual não foi enviada.${done}`, urgent: turn.handoff?.urgent ?? false };
      }
    }
    return turn.handoff ? { answered: false, ...turn.handoff } : { answered: true };
  } catch (e) {
    console.error("secretária virtual:", e instanceof Error ? e.message : e);
    return { answered: false, reason: "A secretária virtual falhou nesta conversa", urgent: false };
  } finally {
    await db.assistantSession.update({ where: { phone }, data: { state: next as Prisma.InputJsonObject, busyUntil: null, day: today, ...counts } });
  }
}

/** Conversas dos últimos 3 dias para a recepção conferir, da mais recente para a mais antiga. */
export async function recentConversations(now = new Date()) {
  const since = new Date(now.getTime() - 3 * 86_400_000);
  const replies = await db.assistantReply.findMany({ where: { createdAt: { gte: since } }, orderBy: { createdAt: "asc" }, take: 2000 });
  const phones = [...new Set(replies.map((r) => r.phone))];
  if (!phones.length) return [];
  const [inbound, sessions] = await Promise.all([
    db.inboundMessage.findMany({ where: { receivedAt: { gte: since } }, orderBy: { receivedAt: "asc" }, take: 2000, include: { patient: { select: { name: true } } } }),
    db.assistantSession.findMany({ where: { phone: { in: phones } } }),
  ]);
  return phones
    .map((phone) => {
      const received = inbound.filter((m) => phoneKey(m.from) === phone);
      const lines = [
        ...received.map((m) => ({ id: m.id, bot: false, text: m.text, at: m.receivedAt, error: null as string | null })),
        ...replies.filter((r) => r.phone === phone).map((r) => ({ id: r.id, bot: true, text: r.text, at: r.createdAt, error: r.error })),
      ].sort((a, b) => a.at.getTime() - b.at.getTime());
      const session = sessions.find((s) => s.phone === phone);
      return {
        phone, from: received.at(-1)?.from ?? phone, name: received.findLast((m) => m.patient)?.patient?.name ?? null, lines, lastAt: lines.at(-1)!.at,
        waiting: !!(session?.state as State | undefined)?.step && now.getTime() - session!.updatedAt.getTime() > 15 * 60_000,
      };
    })
    .sort((a, b) => b.lastAt.getTime() - a.lastAt.getTime());
}

/** Conversas antigas não têm por que ficar: 90 dias bastam para conferir um agendamento. */
export async function purgeOldConversations(now = new Date()): Promise<number> {
  const before = new Date(now.getTime() - 90 * 86_400_000);
  const r = await db.assistantReply.deleteMany({ where: { createdAt: { lt: before } } });
  await db.assistantSession.deleteMany({ where: { updatedAt: { lt: before } } });
  return r.count;
}
