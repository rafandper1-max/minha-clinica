import type { AppointmentStatus } from "@prisma/client";

/** O link de confirmação só aceita resposta enquanto o atendimento está marcado e ainda não começou. */
export function canAnswer(a: { status: AppointmentStatus; startsAt: Date; arrivedAt: Date | null }, now = new Date()): boolean {
  return (a.status === "AGENDADO" || a.status === "CONFIRMADO") && !a.arrivedAt && a.startsAt.getTime() > now.getTime();
}

export const REPLY_LABEL = { CONFIRMOU: "confirmou pelo link", REMARCAR: "pediu para remarcar" } as const;
