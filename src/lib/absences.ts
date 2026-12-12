import type { AppointmentStatus } from "@prisma/client";

export type AbsenceInput = {
  id: string;
  status: AppointmentStatus;
  priceCents: number;
  compensatedBy: { id: string; status: AppointmentStatus } | null;
};

export type AbsenceSummary = {
  total: number;
  compensated: number;
  pendingCompensation: number; // encaixe marcado, ainda não realizado
  notCompensated: number;
  lostCents: number; // valor das faltas sem compensação realizada
};

/**
 * Resume as faltas de um conjunto de atendimentos.
 * Uma falta só conta como compensada quando o encaixe que a repõe foi REALIZADO.
 */
export function summarizeAbsences(appointments: AbsenceInput[]): AbsenceSummary {
  const summary: AbsenceSummary = { total: 0, compensated: 0, pendingCompensation: 0, notCompensated: 0, lostCents: 0 };
  for (const a of appointments) {
    if (a.status !== "FALTOU") continue;
    summary.total++;
    const comp = a.compensatedBy;
    if (comp?.status === "REALIZADO") {
      summary.compensated++;
    } else if (comp && (comp.status === "AGENDADO" || comp.status === "CONFIRMADO")) {
      summary.pendingCompensation++;
      summary.lostCents += a.priceCents;
    } else {
      summary.notCompensated++;
      summary.lostCents += a.priceCents;
    }
  }
  return summary;
}

export function absenceLabel(a: AbsenceInput): string {
  if (a.status !== "FALTOU") return "";
  if (a.compensatedBy?.status === "REALIZADO") return "Falta compensada";
  if (a.compensatedBy && ["AGENDADO", "CONFIRMADO"].includes(a.compensatedBy.status)) return "Compensação agendada";
  return "Falta não compensada";
}
