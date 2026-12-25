import "server-only";
import type { MessageJob, Prisma } from "@prisma/client";
import { db } from "../db";
import { getClient } from "../branding";
import { confirmToken } from "../confirm-link";
import { pickWhatsApp } from "../whatsapp";
import { sendTemplate, type SendResult } from "./cloud-api";
import { ARRIVAL_MAX_AGE_MS, arrivalMessage, confirmationMessage, jobKey, MIN_LEAD_MS, renderPreview, stageFor, type AutoSettings, type Outgoing } from "./policy";
import { getAutoSettings } from "./settings";

/**
 * Fila das mensagens automáticas, chamada a cada minuto por /api/tarefas/mensagens.
 * 1) cria os avisos devidos (a chave única impede repetir); 2) envia os pendentes.
 * Em modo teste os avisos ficam registrados como SIMULADA e nada sai.
 */
type Sender = (to: string, o: Outgoing, token: string) => Promise<SendResult>;
const BATCH = 40;
const MAX_ATTEMPTS = 4;

const include = {
  patient: { include: { contacts: true, guardians: true } },
  professional: { select: { name: true, phone: true } },
} satisfies Prisma.AppointmentInclude;
type Appt = Prisma.AppointmentGetPayload<{ include: typeof include }>;

function compose(kind: MessageJob["kind"], a: Appt): { to: string; toName: string | null; out: Outgoing } | null {
  if (kind === "CHEGADA") {
    return a.professional.phone ? { to: a.professional.phone, toName: a.professional.name, out: arrivalMessage(a.patient.name, a.startsAt) } : null;
  }
  const wa = pickWhatsApp(a.patient.contacts, a.patient.guardians);
  if (!wa) return null;
  const out = confirmationMessage({
    patient: a.patient.name, guardian: wa.to, clinic: getClient().nomeCurto, professional: a.professional.name, startsAt: a.startsAt,
    confirmed: a.status === "CONFIRMADO",
  });
  return { to: wa.phone, toName: wa.to ?? a.patient.name, out };
}

async function enqueue(s: AutoSettings, now: Date): Promise<number> {
  const [upcoming, arrived] = await Promise.all([
    db.appointment.findMany({
      // Folga além de 48h: a etapa pode ser adiantada para caber na janela de envio
      where: {
        startsAt: { gt: now, lte: new Date(now.getTime() + 72 * 3600_000) }, status: { in: ["AGENDADO", "CONFIRMADO"] }, arrivedAt: null,
        patient: { active: true, autoMessagesOffAt: null },
      },
      include,
    }),
    s.chegada
      ? db.appointment.findMany({
          where: { arrivedAt: { gte: new Date(now.getTime() - ARRIVAL_MAX_AGE_MS), lte: now }, startedAt: null, status: { in: ["AGENDADO", "CONFIRMADO"] }, professional: { phone: { not: null } } },
          include,
        })
      : [],
  ]);
  const data: Prisma.MessageJobCreateManyInput[] = [];
  const add = (kind: MessageJob["kind"], a: Appt) => {
    const m = compose(kind, a);
    if (!m) return;
    data.push({
      key: jobKey(kind, a.id, a.startsAt, s.mode), kind, appointmentId: a.id, to: m.to, toName: m.toName, preview: renderPreview(m.out),
      status: s.mode === "teste" ? "SIMULADA" : "PENDENTE", nextAttemptAt: now,
    });
  };
  for (const a of upcoming) {
    const kind = stageFor(a, now, s);
    if (kind) add(kind, a);
  }
  for (const a of arrived) add("CHEGADA", a);
  return data.length ? (await db.messageJob.createMany({ data, skipDuplicates: true })).count : 0;
}

/** O aviso ainda faz sentido? A situação pode ter mudado entre a criação e o envio. */
function staleReason(job: MessageJob, a: Appt, now: Date): string | null {
  if (a.status !== "AGENDADO" && a.status !== "CONFIRMADO") return "O atendimento não está mais marcado";
  if (!job.key.endsWith(a.startsAt.toISOString())) return "O atendimento mudou de horário";
  if (job.kind === "CHEGADA") {
    if (a.startedAt) return "O atendimento já começou";
    return !a.arrivedAt || now.getTime() - a.arrivedAt.getTime() > ARRIVAL_MAX_AGE_MS ? "A chegada já passou" : null;
  }
  if (a.patient.autoMessagesOffAt) return "O paciente pediu para não receber avisos";
  if (a.patientReply === "REMARCAR") return "O paciente pediu para remarcar";
  if (job.kind !== "CONFIRMACAO_24H" && (a.status === "CONFIRMADO" || a.patientReply)) return "O paciente já respondeu";
  return a.arrivedAt || a.startsAt.getTime() - now.getTime() < MIN_LEAD_MS ? "Passou da hora de avisar" : null;
}

async function deliver(now: Date, send: Sender) {
  // Processo interrompido no meio do envio: não se sabe se saiu, então não repete
  await db.messageJob.updateMany({
    where: { status: "ENVIANDO", updatedAt: { lt: new Date(now.getTime() - 10 * 60_000) } },
    data: { status: "FALHOU", error: "Envio interrompido; confira no WhatsApp se saiu" },
  });
  const jobs = await db.messageJob.findMany({
    where: { status: "PENDENTE", nextAttemptAt: { lte: now } }, // Chegada primeiro (última do enum): é a única com alguém esperando
    orderBy: [{ kind: "desc" }, { nextAttemptAt: "asc" }], take: BATCH, include: { appointment: { include } },
  });
  const result = { sent: 0, failed: 0, dropped: 0 };
  for (const { appointment: a, ...job } of jobs) {
    const claimed = await db.messageJob.updateMany({ where: { id: job.id, status: "PENDENTE" }, data: { status: "ENVIANDO", attempts: { increment: 1 } } });
    if (!claimed.count) continue;
    const m = compose(job.kind, a);
    const stale = m ? staleReason(job, a, now) : "Sem número de WhatsApp";
    if (stale || !m) {
      await db.messageJob.update({ where: { id: job.id }, data: { status: "DESCARTADA", error: stale } });
      result.dropped++;
      continue;
    }
    const r = await send(m.to, m.out, confirmToken(a.id));
    if (r.ok) {
      const sentAt = new Date();
      await db.messageJob.update({ where: { id: job.id }, data: { status: "ENVIADA", providerId: r.id, sentAt, error: null, to: m.to, toName: m.toName, preview: renderPreview(m.out) } });
      // A tela Lembretes deixa de cobrar o envio manual da véspera
      if (job.kind === "CONFIRMACAO_24H") {
        await db.appointment.updateMany({ where: { id: a.id, reminderSentAt: null }, data: { reminderSentAt: sentAt, reminderSentBy: "WhatsApp automático" } });
      }
      result.sent++;
    } else {
      const again = r.retry && job.attempts + 1 < MAX_ATTEMPTS;
      await db.messageJob.update({
        where: { id: job.id },
        data: { status: again ? "PENDENTE" : "FALHOU", error: r.error, nextAttemptAt: new Date(now.getTime() + 2 ** (job.attempts + 1) * 60_000) },
      });
      if (!again) result.failed++;
    }
  }
  return result;
}

export async function runMessageQueue(now = new Date(), send: Sender = sendTemplate) {
  const s = await getAutoSettings();
  if (s.mode === "desligado") return { mode: s.mode, created: 0, sent: 0, failed: 0, dropped: 0 };
  const created = await enqueue(s, now);
  const out = s.mode === "ligado" ? await deliver(now, send) : { sent: 0, failed: 0, dropped: 0 };
  return { mode: s.mode, created, ...out };
}
