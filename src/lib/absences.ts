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

export type AttendanceRates = {
  attended: number;
  missed: number;
  cancelled: number;
  total: number;
  /** % de comparecimento, cancelamento e ausência sobre o total (null sem atendimentos encerrados) */
  attendedPct: number | null;
  cancelledPct: number | null;
  missedPct: number | null;
};

/** Indicadores de comparecimento: só atendimentos encerrados (realizado, falta ou cancelado) entram na conta. */
export function attendanceRates(appts: { status: AppointmentStatus }[]): AttendanceRates {
  const n = (s: AppointmentStatus) => appts.filter((a) => a.status === s).length;
  const attended = n("REALIZADO");
  const missed = n("FALTOU");
  const cancelled = n("CANCELADO");
  const total = attended + missed + cancelled;
  const pct = (x: number) => (total ? Math.round((x / total) * 1000) / 10 : null);
  return { attended, missed, cancelled, total, attendedPct: pct(attended), cancelledPct: pct(cancelled), missedPct: pct(missed) };
}
