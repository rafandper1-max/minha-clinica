/** Ocupação da grade (salas × horas), sem banco: testável. */

export type Busy = { date: string; startMin: number; endMin: number; key?: string };

/** Minutos ocupados entre [from, to) somando todos os atendimentos (sobreposição em salas diferentes soma). */
function overlap(b: Busy, from: number, to: number): number {
  return Math.max(0, Math.min(b.endMin, to) - Math.max(b.startMin, from));
}

/**
 * Mapa de calor: para cada hora cheia da grade e cada dia, % da capacidade (salas × 60 min) ocupada.
 * Devolve linhas por hora, colunas na ordem de `days`.
 */
export function occupancyGrid(busy: Busy[], days: string[], open: { startMin: number; endMin: number }, rooms: number): { hour: number; pct: number[] }[] {
  const out: { hour: number; pct: number[] }[] = [];
  const first = Math.floor(open.startMin / 60) * 60;
  for (let h = first; h < open.endMin; h += 60) {
    const from = Math.max(h, open.startMin);
    const to = Math.min(h + 60, open.endMin);
    const cap = Math.max(1, rooms * (to - from));
    out.push({
      hour: h / 60,
      pct: days.map((d) => Math.min(100, Math.round((busy.filter((b) => b.date === d).reduce((s, b) => s + overlap(b, from, to), 0) / cap) * 100))),
    });
  }
  return out;
}

/** % de ocupação de uma sala (ou de toda a clínica) no período: minutos ocupados ÷ minutos abertos. */
export function occupancyRate(busy: Busy[], daysOpen: number, open: { startMin: number; endMin: number }, rooms = 1): number {
  const cap = daysOpen * (open.endMin - open.startMin) * rooms;
  if (cap <= 0) return 0;
  const used = busy.reduce((s, b) => s + overlap(b, open.startMin, open.endMin), 0);
  return Math.min(100, Math.round((used / cap) * 100));
}
