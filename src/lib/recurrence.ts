import { addDays } from "./format";
import { weekday } from "./calendar";

export type Recurrence = {
  /** 0 = não repete; 1 = toda semana; 2 = a cada 2 semanas; 4 = a cada 4 semanas */
  everyWeeks: number;
  /** Dias da semana (0 = domingo … 6 = sábado). Vazio = o dia da semana da 1ª data. */
  weekdays: number[];
  /** Quantidade de sessões a criar. */
  count: number;
  /** Data limite (inclusive), opcional. */
  until?: string | null;
};

export const MAX_SERIES = 104;

/**
 * Datas de uma série recorrente a partir da 1ª data (inclusive).
 * Ex.: toda semana às segundas e quartas, 10 sessões.
 */
export function recurringDates(first: string, r: Recurrence): string[] {
  const count = Math.min(Math.max(1, r.count), MAX_SERIES);
  if (!r.everyWeeks) return [first];
  const days = new Set(r.weekdays.length ? r.weekdays : [weekday(first)]);
  // Semana de referência começa no domingo da 1ª data
  const weekStart = addDays(first, -weekday(first));
  const out: string[] = [];
  for (let i = 0; out.length < count && i < 366 * 3; i++) {
    const d = addDays(first, i);
    if (r.until && d > r.until) break;
    const weekIndex = Math.floor(daysBetween(weekStart, d) / 7);
    if (weekIndex % r.everyWeeks === 0 && days.has(weekday(d))) out.push(d);
  }
  return out;
}

function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);
}
