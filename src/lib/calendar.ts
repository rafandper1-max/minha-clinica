/**
 * Funções puras da agenda visual (sem banco, sem React): períodos, grade do mês,
 * posição dos atendimentos na grade e distribuição em faixas quando se sobrepõem.
 * São Paulo não tem horário de verão desde 2019, então o fuso é fixo em UTC−3.
 */
import { addDays, spDateTime } from "./format";

export type CalendarView = "dia" | "semana" | "mes";
export type GroupBy = "prof" | "sala";
export type ColorBy = "especialidade" | "profissional" | "status";

const SP_OFFSET_MS = 3 * 3600 * 1000;
const DAY_MS = 24 * 3600 * 1000;

export const WEEKDAY_SHORT = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
export const MONTHS = [
  "janeiro", "fevereiro", "março", "abril", "maio", "junho",
  "julho", "agosto", "setembro", "outubro", "novembro", "dezembro",
];

/** Data (YYYY-MM-DD) de um instante, no fuso de São Paulo. */
export function spDateOf(d: Date): string {
  return new Date(d.getTime() - SP_OFFSET_MS).toISOString().slice(0, 10);
}

/** Minutos desde a meia-noite de São Paulo. */
export function spMinutesOf(d: Date): number {
  const local = (d.getTime() - SP_OFFSET_MS) % DAY_MS;
  return Math.floor((local < 0 ? local + DAY_MS : local) / 60_000);
}

/** Dia da semana (0 = domingo) de uma data YYYY-MM-DD. */
export function weekday(date: string): number {
  return new Date(`${date}T12:00:00Z`).getUTCDay();
}

/** Segunda-feira da semana da data. */
export function weekStart(date: string): string {
  const wd = weekday(date);
  return addDays(date, wd === 0 ? -6 : 1 - wd);
}

export function monthStart(date: string): string {
  return `${date.slice(0, 7)}-01`;
}

export function addMonths(date: string, n: number): string {
  const [y, m] = date.split("-").map(Number);
  const total = y * 12 + (m - 1) + n;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, "0")}-01`;
}

/** 6 semanas (42 dias) a partir da segunda-feira que abre a grade do mês. */
export function monthGrid(date: string): string[] {
  const first = weekStart(monthStart(date));
  return Array.from({ length: 42 }, (_, i) => addDays(first, i));
}

/** Período (inclusive/exclusivo) que a visão precisa buscar no banco. */
export function viewRange(view: CalendarView, date: string): { from: string; to: string; days: string[] } {
  if (view === "dia") return { from: date, to: addDays(date, 1), days: [date] };
  if (view === "semana") {
    const s = weekStart(date);
    const days = Array.from({ length: 7 }, (_, i) => addDays(s, i));
    return { from: s, to: addDays(s, 7), days };
  }
  const days = monthGrid(date);
  return { from: days[0], to: addDays(days[41], 1), days };
}

/** Data de referência ao avançar/voltar um período. */
export function shiftDate(view: CalendarView, date: string, dir: 1 | -1): string {
  if (view === "dia") return addDays(date, dir);
  if (view === "semana") return addDays(date, 7 * dir);
  return addMonths(date, dir);
}

export function viewTitle(view: CalendarView, date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  if (view === "mes") return `${MONTHS[m - 1]} de ${y}`;
  if (view === "dia") return `${WEEKDAY_SHORT[weekday(date)]}, ${d} de ${MONTHS[m - 1]} de ${y}`;
  const s = weekStart(date);
  const e = addDays(s, 6);
  const [, sm, sd] = s.split("-").map(Number);
  const [ey, em, ed] = e.split("-").map(Number);
  return sm === em ? `${sd} a ${ed} de ${MONTHS[em - 1]} de ${ey}` : `${sd} de ${MONTHS[sm - 1]} a ${ed} de ${MONTHS[em - 1]} de ${ey}`;
}

/** "HH:MM" → minutos. */
export function parseHM(hm: string): number {
  const [h, m] = hm.split(":").map(Number);
  return h * 60 + m;
}

export function fmtHM(min: number): string {
  return `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
}

/** Arredonda para baixo no intervalo da grade (ex.: 15 em 15 min). */
export function snap(min: number, step: number): number {
  return Math.floor(min / step) * step;
}

/** Instante UTC de uma data + minutos do dia em São Paulo. */
export function spInstant(date: string, minutes: number): Date {
  return spDateTime(date, fmtHM(minutes));
}

/**
 * Distribui eventos sobrepostos em faixas lado a lado (como no Google Agenda).
 * Devolve, para cada id, a faixa e o total de faixas do seu grupo de sobreposição.
 */
export function layoutLanes<T extends { id: string; startMin: number; endMin: number }>(
  items: T[],
): Map<string, { lane: number; lanes: number }> {
  const sorted = [...items].sort((a, b) => a.startMin - b.startMin || b.endMin - a.endMin);
  const out = new Map<string, { lane: number; lanes: number }>();
  let cluster: { id: string; lane: number }[] = [];
  let laneEnds: number[] = [];
  let clusterEnd = -1;
  const flush = () => {
    for (const c of cluster) out.set(c.id, { lane: c.lane, lanes: laneEnds.length });
    cluster = [];
    laneEnds = [];
  };
  for (const ev of sorted) {
    if (ev.startMin >= clusterEnd) flush();
    let lane = laneEnds.findIndex((end) => end <= ev.startMin);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(ev.endMin);
    } else laneEnds[lane] = ev.endMin;
    cluster.push({ id: ev.id, lane });
    clusterEnd = Math.max(clusterEnd, ev.endMin);
  }
  flush();
  return out;
}

/** Atendimentos que ainda podem ser remarcados (arrastando ou pelo formulário). */
export function canMove(a: { status: string; arrivedAt?: string | Date | null }): boolean {
  return (a.status === "AGENDADO" || a.status === "CONFIRMADO") && !a.arrivedAt;
}

/** Próximo dia em que a clínica atende (pula sábado/domingo conforme a configuração da agenda). */
export function nextOpenDay(date: string, open: { sabado: boolean; domingo: boolean }): string {
  let d = addDays(date, 1);
  for (let i = 0; i < 7; i++) {
    const wd = weekday(d);
    if ((wd === 6 && !open.sabado) || (wd === 0 && !open.domingo)) d = addDays(d, 1);
    else break;
  }
  return d;
}
