import type { AppointmentStatus, PayModel } from "@prisma/client";

export type PayConfig = { payModel: PayModel; payRateCents: number | null; payPercent: number | null; payNoShow: boolean };
export type PayAppt = { status: AppointmentStatus; startsAt: Date; endsAt: Date; priceCents: number };
export type PayWork = { minutes: number };

export type PayCalc = {
  appointmentCount: number; // atendimentos que entram no pagamento
  minutes: number; // minutos de atendimento + horas avulsas
  grossCents: number;
};

export const PAY_MODEL_LABEL: Record<PayModel, string> = {
  NENHUM: "Sem repasse (salário/sócio)",
  POR_HORA: "Por hora trabalhada",
  POR_ATENDIMENTO: "Por atendimento",
  PERCENTUAL: "% do valor do atendimento",
};

/** O atendimento entra no pagamento? Realizado sempre; falta só se o profissional recebe por falta. */
export function isPayable(status: AppointmentStatus, payNoShow: boolean): boolean {
  return status === "REALIZADO" || (status === "FALTOU" && payNoShow);
}

/**
 * Quanto o profissional tem a receber pelos atendimentos (e horas avulsas) informados.
 * Por hora usa a duração agendada do atendimento; horas avulsas só contam no modelo por hora.
 */
export function computePay(cfg: PayConfig, appts: PayAppt[], work: PayWork[] = []): PayCalc {
  const payable = appts.filter((a) => isPayable(a.status, cfg.payNoShow));
  const apptMinutes = payable.reduce((s, a) => s + Math.round((a.endsAt.getTime() - a.startsAt.getTime()) / 60_000), 0);
  const workMinutes = cfg.payModel === "POR_HORA" ? work.reduce((s, w) => s + w.minutes, 0) : 0;
  const minutes = apptMinutes + workMinutes;
  const rate = cfg.payRateCents ?? 0;
  let grossCents = 0;
  if (cfg.payModel === "POR_HORA") grossCents = Math.round((minutes * rate) / 60);
  else if (cfg.payModel === "POR_ATENDIMENTO") grossCents = payable.length * rate;
  else if (cfg.payModel === "PERCENTUAL") {
    grossCents = Math.round(payable.reduce((s, a) => s + a.priceCents, 0) * ((cfg.payPercent ?? 0) / 100));
  }
  return { appointmentCount: payable.length, minutes, grossCents };
}

/** Valor estimado de um atendimento futuro (provisão a partir da agenda). */
export function estimateAppt(cfg: PayConfig, a: PayAppt): number {
  return computePay(cfg, [{ ...a, status: "REALIZADO" }]).grossCents;
}

export function fmtHours(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h}h${String(m).padStart(2, "0")}` : `${h}h`;
}
