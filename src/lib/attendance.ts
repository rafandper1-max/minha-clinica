import "server-only";
import type { AppointmentStatus, ConfirmationOrigin, Role } from "@prisma/client";
import { db } from "./db";
import { audit } from "./audit";

/**
 * Jornada do atendimento. Todos os canais (tela, link do paciente, WhatsApp automático, secretária virtual)
 * passam por aqui, para que a confirmação sempre guarde data, hora, usuário e origem e vá para a auditoria.
 */
export const ORIGIN_CONFIRM_LABEL: Record<ConfirmationOrigin, string> = {
  WHATSAPP_AUTOMATICO: "WhatsApp automático",
  LINK_PACIENTE: "Link do paciente",
  SECRETARIA: "Secretária (recepção)",
  PROFISSIONAL: "Profissional",
  ATENDIMENTO_ELETRONICO: "Atendimento eletrônico",
  IA: "Inteligência artificial",
  OUTRO: "Outro canal",
};

/** Origem da confirmação feita na tela, conforme o perfil de quem clicou. */
export function originForRole(role: Role): ConfirmationOrigin {
  return role === "PSICOLOGO" || role === "FONOAUDIOLOGO" ? "PROFISSIONAL" : "SECRETARIA";
}

const OPEN: AppointmentStatus[] = ["AGENDADO", "CONFIRMADO"];

/**
 * Confirma a presença. Devolve false se o atendimento não aceita mais confirmação
 * (cancelado, realizado, falta) ou já estava confirmado: a primeira confirmação é a que vale.
 */
export async function confirmAppointment(id: string, by: { origin: ConfirmationOrigin; userId?: string | null }, now = new Date()): Promise<boolean> {
  const r = await db.appointment.updateMany({
    where: { id, status: { in: OPEN }, confirmedAt: null },
    data: { status: "CONFIRMADO", confirmedAt: now, confirmedById: by.userId ?? null, confirmationOrigin: by.origin },
  });
  if (r.count === 0) return false;
  await audit(by.userId ?? null, "confirmar", "Appointment", id, { origem: ORIGIN_CONFIRM_LABEL[by.origin] });
  return true;
}

export const STEPS = ["confirmar", "chegou", "iniciar", "finalizar", "faltou", "cancelar"] as const;
export type Step = (typeof STEPS)[number];

/** Registra um passo da jornada. Atendimento encerrado (cancelado, reagendado, realizado, falta) não muda. */
export async function registerStep(id: string, step: Step, by: { userId?: string | null; origin: ConfirmationOrigin }, now = new Date()): Promise<boolean> {
  if (step === "confirmar") return confirmAppointment(id, by, now);
  const appt = await db.appointment.findUnique({ where: { id } });
  if (!appt || !OPEN.includes(appt.status)) return false;
  const data = {
    chegou: { arrivedAt: appt.arrivedAt ?? now, status: "CONFIRMADO" as const },
    iniciar: { startedAt: appt.startedAt ?? now, arrivedAt: appt.arrivedAt ?? now },
    finalizar: { finishedAt: now, status: "REALIZADO" as const, startedAt: appt.startedAt ?? now },
    faltou: { status: "FALTOU" as const },
    cancelar: { status: "CANCELADO" as const },
  }[step];
  await db.appointment.update({ where: { id }, data });
  await audit(by.userId ?? null, step, "Appointment", id);
  return true;
}

/**
 * Falta automática (desligada por padrão): atendimentos dos últimos 7 dias que terminaram há mais de `hours`
 * horas sem chegada nem início registrados.
 */
export async function registerLateAbsences(hours: number, now = new Date()): Promise<number> {
  if (hours <= 0) return 0;
  const late = await db.appointment.findMany({
    where: {
      status: { in: OPEN }, arrivedAt: null, startedAt: null,
      endsAt: { lt: new Date(now.getTime() - hours * 3_600_000), gte: new Date(now.getTime() - 7 * 86_400_000) },
    },
    select: { id: true },
  });
  let n = 0;
  for (const a of late) {
    // Condição repetida: se a recepção registrou a chegada neste instante, a falta não entra por cima
    const r = await db.appointment.updateMany({ where: { id: a.id, status: { in: OPEN }, arrivedAt: null, startedAt: null }, data: { status: "FALTOU" } });
    if (!r.count) continue;
    n++;
    await audit(null, "falta_automatica", "Appointment", a.id, { horasDepoisDoFim: hours });
  }
  return n;
}
