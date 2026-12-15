export const TZ = "America/Sao_Paulo";

export function brl(cents: number): string {
  return (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

export function fmtDate(d: Date): string {
  return d.toLocaleDateString("pt-BR", { timeZone: TZ });
}

export function fmtTime(d: Date): string {
  return d.toLocaleTimeString("pt-BR", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
}

export function fmtDateTime(d: Date): string {
  return `${fmtDate(d)} ${fmtTime(d)}`;
}

/** "2026-12-14" + "14:00" no fuso de São Paulo (UTC−3, sem horário de verão desde 2019) → Date em UTC. */
export function spDateTime(date: string, time: string): Date {
  return new Date(`${date}T${time}:00-03:00`);
}

/** Data de hoje (YYYY-MM-DD) no fuso de São Paulo. */
export function todaySP(now = new Date()): string {
  return now.toLocaleDateString("en-CA", { timeZone: TZ });
}

/** Início e fim (exclusivo) de um dia no fuso de São Paulo. */
export function dayRangeSP(date: string): { start: Date; end: Date } {
  const start = spDateTime(date, "00:00");
  return { start, end: new Date(start.getTime() + 24 * 3600 * 1000) };
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * Datas sem horário (colunas @db.Date: nascimento, validade da carteirinha). O banco devolve meia-noite
 * em UTC; formatar no fuso de São Paulo mostraria o dia anterior. Por isso usamos UTC aqui.
 */
export function fmtDay(d: Date): string {
  return d.toLocaleDateString("pt-BR", { timeZone: "UTC" });
}
