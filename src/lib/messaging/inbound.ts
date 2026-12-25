import "server-only";
import type { MessageStatus } from "@prisma/client";
import { db } from "../db";
import { audit } from "../audit";
import { confirmAppointment } from "../attendance";
import { readConfirmToken } from "../confirm-link";
import { canAnswer } from "../patient-reply";
import { cloudConfig, sendText } from "./cloud-api";
import { classifyReply, phoneKey, type Intent } from "./policy";
import { getAutoSettings } from "./settings";

/** Avisos que a Meta manda para /api/whatsapp/webhook: respostas dos pacientes e situação das mensagens enviadas. */

type MetaMessage = {
  id: string; from: string; type: string;
  text?: { body?: string };
  button?: { payload?: string; text?: string };
  interactive?: { button_reply?: { id?: string; title?: string } };
  context?: { id?: string };
};
type MetaStatus = { id: string; status: string; errors?: { title?: string; code?: number }[] };
export type MetaWebhook = {
  entry?: { changes?: { value?: { metadata?: { phone_number_id?: string }; messages?: MetaMessage[]; statuses?: MetaStatus[] } }[] }[];
};

const MEDIA: Record<string, string> = { audio: "[áudio]", image: "[imagem]", video: "[vídeo]", document: "[documento]", location: "[localização]", contacts: "[contato]", sticker: "[figurinha]" };

/** Atendimento a que um texto se refere: só quando há um único aguardando resposta deste número. */
async function targetAppointment(m: MetaMessage): Promise<string | null> {
  const jobs = await db.messageJob.findMany({
    where: {
      kind: { not: "CHEGADA" }, status: { in: ["ENVIADA", "ENTREGUE", "LIDA"] }, to: { endsWith: m.from.slice(-8) },
      appointment: { startsAt: { gt: new Date() }, status: { in: ["AGENDADO", "CONFIRMADO"] }, patientReply: null },
    },
    select: { appointmentId: true, to: true },
  });
  const ids = new Set(jobs.filter((j) => phoneKey(j.to) === phoneKey(m.from)).map((j) => j.appointmentId));
  return ids.size === 1 ? [...ids][0] : null;
}

async function patientsByPhone(from: string): Promise<string[]> {
  const tail = from.slice(-8);
  const found = await db.patient.findMany({
    where: { OR: [{ contacts: { some: { value: { endsWith: tail } } } }, { guardians: { some: { phone: { endsWith: tail } } } }] },
    select: { id: true, contacts: { select: { value: true } }, guardians: { select: { phone: true } } },
  });
  const key = phoneKey(from);
  return found.filter((p) => [...p.contacts.map((c) => c.value), ...p.guardians.map((g) => g.phone ?? "")].some((v) => phoneKey(v) === key)).map((p) => p.id);
}

/** Grava a resposta no atendimento. Devolve false se ele não aceita mais resposta (já passou, foi cancelado…). */
async function applyReply(appointmentId: string, intent: "CONFIRMOU" | "REMARCAR"): Promise<boolean> {
  const appt = await db.appointment.findUnique({ where: { id: appointmentId } });
  if (!appt || !canAnswer(appt)) return false;
  await db.appointment.update({
    where: { id: appt.id },
    data: { patientReply: intent, patientReplyAt: new Date(), replyHandledAt: null },
  });
  if (intent === "CONFIRMOU") await confirmAppointment(appt.id, { origin: "WHATSAPP_AUTOMATICO" });
  await audit(null, intent === "CONFIRMOU" ? "paciente_confirmou_whatsapp" : "paciente_pediu_remarcacao", "Appointment", appt.id, { origem: "WhatsApp automático" });
  return true;
}

const ACK: Partial<Record<Intent, string>> = {
  CONFIRMOU: "Presença confirmada. Obrigado, até lá!",
  REMARCAR: "Recebemos o seu pedido. A recepção vai falar com você para encontrar outro horário.",
  SAIR: "Pronto: você não vai mais receber avisos automáticos. A recepção continua à disposição.",
};

export async function handleMessage(m: MetaMessage, reply = sendText): Promise<void> {
  const payload = m.button?.payload ?? m.interactive?.button_reply?.id ?? "";
  const text = (m.text?.body ?? m.button?.text ?? m.interactive?.button_reply?.title ?? MEDIA[m.type] ?? "[mensagem]").slice(0, 4000);
  const tapped = /^([cr]):(.+)$/.exec(payload);
  const intent: Intent = tapped ? (tapped[1] === "c" ? "CONFIRMOU" : "REMARCAR") : m.text?.body ? classifyReply(m.text.body) : "OUTRO";
  const quoted = m.context?.id ? await db.messageJob.findUnique({ where: { providerId: m.context.id }, include: { appointment: { select: { startsAt: true } } } }) : null;
  const cited = quoted && quoted.kind !== "CHEGADA" ? quoted : null;
  // Respondeu a um aviso antigo e o horário já mudou: a pessoa viu outra data, então quem decide é a recepção
  const outdated = !!cited && !cited.key.endsWith(cited.appointment.startsAt.toISOString());
  const appointmentId = tapped ? readConfirmToken(tapped[2]) : (cited?.appointmentId ?? (await targetAppointment(m)));
  const byPhone = await patientsByPhone(m.from);
  const appt = appointmentId ? await db.appointment.findUnique({ where: { id: appointmentId }, select: { patientId: true } }) : null;
  const patientId = appt?.patientId ?? (byPhone.length === 1 ? byPhone[0] : null);

  // Gravar antes de agir: se algo falhar depois, a mensagem fica na fila da recepção em vez de sumir
  const row = await db.inboundMessage
    .create({ data: { providerId: m.id, from: m.from, text, intent, patientId, appointmentId: appt ? appointmentId : null } })
    .catch((e: { code?: string }) => {
      if (e.code === "P2002") return null; // a Meta reenvia o mesmo aviso
      throw e;
    });
  if (!row) return;

  let done = false;
  if ((intent === "CONFIRMOU" || intent === "REMARCAR") && appt && appointmentId && !outdated) done = await applyReply(appointmentId, intent);
  else if (intent === "SAIR" && byPhone.length) {
    await db.patient.updateMany({ where: { id: { in: byPhone } }, data: { autoMessagesOffAt: new Date() } });
    for (const id of byPhone) await audit(null, "avisos_automaticos_desligados", "Patient", id, { origem: "WhatsApp" });
    done = true;
  }
  if (!done) return;
  await db.inboundMessage.update({ where: { id: row.id }, data: { handledAt: new Date(), handledBy: "Automático" } });
  if ((await getAutoSettings()).mode === "ligado") await reply(m.from, ACK[intent]!);
}

const BEFORE: Record<string, { to: MessageStatus; from: MessageStatus[] }> = {
  delivered: { to: "ENTREGUE", from: ["ENVIADA"] },
  read: { to: "LIDA", from: ["ENVIADA", "ENTREGUE"] },
  failed: { to: "FALHOU", from: ["ENVIADA"] },
};

async function handleStatus(s: MetaStatus) {
  const step = BEFORE[s.status];
  if (!step) return;
  const err = s.errors?.[0];
  await db.messageJob.updateMany({
    where: { providerId: s.id, status: { in: step.from } },
    data: { status: step.to, ...(s.status === "failed" ? { error: err ? `${err.title ?? "Falha"} (código ${err.code ?? "?"})` : "A Meta não entregou" } : {}) },
  });
}

export async function handleWebhook(body: MetaWebhook, reply = sendText): Promise<void> {
  const own = cloudConfig().phoneId;
  for (const entry of body.entry ?? []) {
    for (const { value } of entry.changes ?? []) {
      // O mesmo aplicativo da Meta pode atender outro número
      if (!value || value.metadata?.phone_number_id !== own) continue;
      for (const s of value.statuses ?? []) await handleStatus(s);
      for (const m of value.messages ?? []) await handleMessage(m, reply);
    }
  }
}
