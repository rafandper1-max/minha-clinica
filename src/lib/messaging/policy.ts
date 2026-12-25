/**
 * Regras puras das mensagens automáticas (sem banco): qual aviso cabe a um atendimento agora,
 * o texto de cada modelo e o que o paciente quis dizer na resposta.
 */
import { fmtHM, spDateOf, spInstant, spMinutesOf, weekday } from "../calendar";

export type AutoMode = "desligado" | "teste" | "ligado";
export type AutoSettings = {
  mode: AutoMode;
  h48: boolean;
  h24: boolean;
  dia: boolean;
  chegada: boolean;
  /** Janela de envio aos pacientes, em minutos desde a meia-noite de São Paulo. */
  startMin: number;
  endMin: number;
};

export const DEFAULT_AUTO: AutoSettings = { mode: "desligado", h48: true, h24: true, dia: true, chegada: true, startMin: 7 * 60 + 30, endMin: 20 * 60 };

const HOUR = 3600_000;
/** No dia, não vale mais pedir confirmação faltando menos que isto. */
export const MIN_LEAD_MS = 30 * 60_000;
/** O aviso de chegada perde o sentido depois disto. */
export const ARRIVAL_MAX_AGE_MS = 10 * 60_000;

export type ConfirmationKind = "CONFIRMACAO_48H" | "CONFIRMACAO_24H" | "CONFIRMACAO_DIA";
export type StageAppointment = {
  startsAt: Date;
  createdAt: Date;
  status: string;
  patientReply: string | null;
  reminderSentAt: Date | null;
};

/** Hora de envio: X horas antes, adiantada para caber na janela quando cairia tarde da noite. */
function dueAt(startsAt: Date, hours: number, s: AutoSettings): Date {
  const due = new Date(startsAt.getTime() - hours * HOUR);
  const last = Math.max(s.startMin, s.endMin - 30);
  return spMinutesOf(due) > last ? spInstant(spDateOf(due), last) : due;
}

/**
 * Qual confirmação enviar agora? No máximo uma, sempre a da etapa atual.
 * - 48h: só para quem ainda não respondeu.
 * - 24h: pede confirmação a quem não respondeu; quem já confirmou recebe só o lembrete.
 *   Não sai se a recepção já marcou o lembrete como enviado.
 * - No dia: só para quem não respondeu, até 30 minutos antes.
 * Quem pediu para remarcar não recebe mais nada. Consulta marcada depois da hora de uma etapa pula essa etapa.
 */
export function stageFor(a: StageAppointment, now: Date, s: AutoSettings): ConfirmationKind | null {
  if (a.status !== "AGENDADO" && a.status !== "CONFIRMADO") return null;
  if (a.patientReply === "REMARCAR") return null;
  const minute = spMinutesOf(now);
  if (minute < s.startMin || minute >= s.endMin) return null;
  const left = a.startsAt.getTime() - now.getTime();
  if (left < MIN_LEAD_MS) return null;
  const unanswered = a.status === "AGENDADO" && !a.patientReply;
  const today = spDateOf(now);
  if (spDateOf(a.startsAt) === today) {
    return s.dia && unanswered && spDateOf(a.createdAt) < today ? "CONFIRMACAO_DIA" : null;
  }
  const due24 = dueAt(a.startsAt, 24, s);
  if (now >= due24) return s.h24 && !a.reminderSentAt && a.createdAt < due24 ? "CONFIRMACAO_24H" : null;
  const due48 = dueAt(a.startsAt, 48, s);
  if (now >= due48) return s.h48 && unanswered && a.createdAt < due48 ? "CONFIRMACAO_48H" : null;
  return null;
}

/** O horário faz parte da chave: remarcou, os avisos do novo horário saem de novo. */
export function jobKey(kind: string, appointmentId: string, startsAt: Date, mode: AutoMode): string {
  return `${mode === "teste" ? "teste:" : ""}${kind}:${appointmentId}:${startsAt.toISOString()}`;
}

/* ---------------- Modelos (precisam ser aprovados na Meta com estes nomes e textos) ---------------- */

export type TemplateName = "confirmacao_consulta" | "lembrete_consulta" | "chegada_paciente";
type MetaTemplate = { body: string; footer?: string; buttons: { label: string; action: "c" | "r" }[]; sample: string[] };

const OPT_OUT = "Responda SAIR para não receber avisos automáticos.";
const CONFIRM = { label: "Confirmar", action: "c" } as const;
const RESCHEDULE = { label: "Preciso remarcar", action: "r" } as const;

export const META_TEMPLATES: Record<TemplateName, MetaTemplate> = {
  confirmacao_consulta: {
    body: "Olá, {{1}}! Aqui é do {{2}}. O horário de {{3}} com {{4}} está marcado para {{5}}, às {{6}}. Podemos confirmar a presença?",
    footer: OPT_OUT,
    buttons: [CONFIRM, RESCHEDULE],
    sample: ["Maria", "Instituto", "João", "Ana Souza", "quinta-feira, 24/12", "14:00"],
  },
  lembrete_consulta: {
    body: "Olá, {{1}}! Aqui é do {{2}}. Lembrete: o horário de {{3}} com {{4}} é {{5}}, às {{6}}. Se precisar mudar, toque no botão abaixo.",
    footer: OPT_OUT,
    buttons: [RESCHEDULE],
    sample: ["Maria", "Instituto", "João", "Ana Souza", "quinta-feira, 24/12", "14:00"],
  },
  chegada_paciente: {
    body: "O paciente {{1}} chegou para o horário das {{2}} e está aguardando na recepção.",
    buttons: [],
    sample: ["João S.", "14:00"],
  },
};

const WEEKDAYS = ["domingo", "segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado"];
const first = (name: string) => name.trim().split(/\s+/)[0] ?? "";

/** "João Silva" → "João S.": o profissional reconhece e o nome completo não circula fora do sistema. */
export function shortName(name: string): string {
  const p = name.trim().split(/\s+/);
  return p.length > 1 ? `${p[0]} ${p[p.length - 1][0].toUpperCase()}.` : (p[0] ?? "");
}

export type Outgoing = { template: TemplateName; params: string[] };

/** O serviço não entra no texto de propósito: a mensagem aparece na tela bloqueada e revelaria dado de saúde. */
export function confirmationMessage(v: { patient: string; guardian: string | null; clinic: string; professional: string; startsAt: Date; confirmed: boolean }): Outgoing {
  const date = spDateOf(v.startsAt);
  const [, m, d] = date.split("-");
  return {
    template: v.confirmed ? "lembrete_consulta" : "confirmacao_consulta",
    params: [first(v.guardian ?? v.patient), v.clinic, first(v.patient), v.professional, `${WEEKDAYS[weekday(date)]}, ${d}/${m}`, fmtHM(spMinutesOf(v.startsAt))],
  };
}

export function arrivalMessage(patient: string, startsAt: Date): Outgoing {
  return { template: "chegada_paciente", params: [shortName(patient), fmtHM(spMinutesOf(startsAt))] };
}

export function renderPreview(o: Outgoing): string {
  return META_TEMPLATES[o.template].body.replace(/\{\{(\d+)\}\}/g, (_, n: string) => o.params[Number(n) - 1] ?? "");
}

/* ---------------- Respostas ---------------- */

export type Intent = "CONFIRMOU" | "REMARCAR" | "CANCELAR" | "SAIR" | "OUTRO";

/**
 * Entende só respostas curtas e inequívocas; todo o resto vai para a recepção ler.
 * "Sim, mas posso chegar 14h30?" não pode virar confirmação.
 */
export function classifyReply(text: string): Intent {
  const t = text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z\s]/g, " ").replace(/\s+/g, " ").trim();
  if (!t) return /^[\s👍👌✅]+$/u.test(text) && text.trim() ? "CONFIRMOU" : "OUTRO";
  if (/^(sair|parar|stop|descadastrar|nao quero receber( mais)?( mensagens| avisos)?)$/.test(t)) return "SAIR";
  if (/^(sim|s|ok|confirmo|confirmado|confirmada|confirmar|sim confirmo|pode confirmar|sim pode confirmar|confirmo sim|estarei ai|estarei la)( obrigad[oa])?$/.test(t)) return "CONFIRMOU";
  if (/\b(remarcar|reagendar|desmarcar e remarcar|trocar o horario|mudar o horario|outro horario)\b/.test(t)) return "REMARCAR";
  if (/\b(cancelar|cancela|desmarcar|desmarca|nao vou poder|nao poderei|nao consigo ir|nao vou conseguir)\b/.test(t)) return "CANCELAR";
  return "OUTRO";
}

/** Compara celulares brasileiros com ou sem o nono dígito (a Meta às vezes devolve sem). */
export function phoneKey(phone: string): string {
  const d = phone.replace(/\D/g, "");
  return d.startsWith("55") && d.length >= 12 ? `${d.slice(0, 4)}${d.slice(-8)}` : d;
}
