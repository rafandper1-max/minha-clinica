/**
 * Disponibilidade da agenda, sem banco: cruza jornada do profissional, horários ocupados, salas e bloqueios
 * e sugere os melhores horários. A versão que lê o banco está em free-slots.ts.
 */
import { spDateOf, spMinutesOf, weekday } from "./calendar";
import { addDays } from "./format";
import { periodOf, type Period } from "./growth";

export type Interval = { startMin: number; endMin: number };

/** Período ocupado num dia. `everyone` = bloqueio da clínica toda. */
export type BusyInterval = Interval & {
  date: string;
  professionalId?: string | null;
  roomId?: string | null;
  patientId?: string | null;
  everyone?: boolean;
};

export type SlotProfessional = {
  id: string;
  name: string;
  /** Jornada por dia da semana; null = horário da clínica */
  hours: Map<number, Interval[]> | null;
  /** Sala que ele mais usa: é a primeira tentativa */
  usualRoomId?: string | null;
};

export type FreeSlot = {
  date: string;
  minutes: number;
  durationMin: number;
  professionalId: string;
  professionalName: string;
  roomId: string;
  roomName: string;
  /** Encosta em outro atendimento do profissional: não deixa buraco na agenda */
  tight: boolean;
};

export type SlotSearch = {
  days: string[];
  durationMin: number;
  stepMin: number;
  open: Interval;
  professionals: SlotProfessional[];
  rooms: { id: string; name: string }[];
  busy: BusyInterval[];
  patientId?: string | null;
  period?: Period | null;
  /** Só horários depois deste instante */
  after: { date: string; minutes: number };
  limit: number;
  perDay?: number;
};

const overlaps = (a: Interval, b: Interval) => a.startMin < b.endMin && a.endMin > b.startMin;

/** Divide um período (que pode atravessar dias) em pedaços por dia, no fuso de São Paulo. */
export function splitByDay(startsAt: Date, endsAt: Date): (Interval & { date: string })[] {
  const out: (Interval & { date: string })[] = [];
  const last = spDateOf(new Date(endsAt.getTime() - 1));
  for (let date = spDateOf(startsAt), i = 0; date <= last && i < 800; date = addDays(date, 1), i++) {
    const startMin = date === spDateOf(startsAt) ? spMinutesOf(startsAt) : 0;
    const endMin = date === spDateOf(endsAt) ? spMinutesOf(endsAt) : 24 * 60;
    if (endMin > startMin) out.push({ date, startMin, endMin });
  }
  return out;
}

/** Jornada do profissional naquele dia da semana (null = horário da clínica). */
export function hoursFor(hours: Map<number, Interval[]> | null, wd: number, open: Interval): Interval[] {
  return hours ? (hours.get(wd) ?? []) : [open];
}

/** O horário cabe inteiro na jornada do profissional? */
export function withinHours(hours: Map<number, Interval[]> | null, date: string, slot: Interval, open: Interval): boolean {
  return hoursFor(hours, weekday(date), open).some((h) => slot.startMin >= h.startMin && slot.endMin <= h.endMin);
}

/**
 * Melhores horários livres: por dia, primeiro os que encostam em outro atendimento do profissional
 * (evitam buracos), depois os mais cedo. No máximo `perDay` por dia, sem sugestões que se sobreponham.
 */
export function suggestSlots(q: SlotSearch): FreeSlot[] {
  const perDay = q.perDay ?? 3;
  const out: FreeSlot[] = [];
  for (const date of q.days) {
    if (out.length >= q.limit) break;
    if (date < q.after.date) continue;
    const today = q.busy.filter((b) => b.date === date);
    const candidates: FreeSlot[] = [];
    for (const pro of q.professionals) {
      const mine = today.filter((b) => b.everyone || b.professionalId === pro.id || (q.patientId && b.patientId === q.patientId));
      const own = today.filter((b) => b.professionalId === pro.id);
      const rooms = [...q.rooms].sort((a, b) => Number(b.id === pro.usualRoomId) - Number(a.id === pro.usualRoomId));
      for (const h of hoursFor(pro.hours, weekday(date), q.open)) {
        // Além da grade fixa, testa o fim de cada atendimento: é o encaixe sem buraco
        const starts = new Set<number>();
        for (let m = Math.ceil(h.startMin / q.stepMin) * q.stepMin; m + q.durationMin <= h.endMin; m += q.stepMin) starts.add(m);
        for (const b of own) if (b.endMin >= h.startMin && b.endMin + q.durationMin <= h.endMin) starts.add(b.endMin);
        for (const minutes of starts) {
          if (date === q.after.date && minutes <= q.after.minutes) continue;
          if (q.period && periodOf(minutes) !== q.period) continue;
          const slot = { startMin: minutes, endMin: minutes + q.durationMin };
          if (mine.some((b) => overlaps(b, slot))) continue;
          const room = rooms.find((r) => !today.some((b) => b.roomId === r.id && overlaps(b, slot)));
          if (!room) continue;
          candidates.push({
            date, minutes, durationMin: q.durationMin, professionalId: pro.id, professionalName: pro.name, roomId: room.id, roomName: room.name,
            tight: own.some((b) => b.endMin === slot.startMin || b.startMin === slot.endMin),
          });
        }
      }
    }
    candidates.sort((a, b) => Number(b.tight) - Number(a.tight) || a.minutes - b.minutes || a.professionalName.localeCompare(b.professionalName));
    const chosen: FreeSlot[] = [];
    for (const c of candidates) {
      if (chosen.length >= perDay) break;
      const clash = chosen.some((x) => x.professionalId === c.professionalId && overlaps(
        { startMin: x.minutes, endMin: x.minutes + x.durationMin }, { startMin: c.minutes, endMin: c.minutes + c.durationMin },
      ));
      if (!clash) chosen.push(c);
    }
    out.push(...chosen.sort((a, b) => a.minutes - b.minutes));
  }
  return out.slice(0, q.limit);
}
