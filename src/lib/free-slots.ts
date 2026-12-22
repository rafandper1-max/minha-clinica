import "server-only";
import { db } from "./db";
import { getClient } from "./branding";
import { addDays, dayRangeSP } from "./format";
import { parseHM, spDateOf, spMinutesOf, weekday } from "./calendar";
import { splitByDay, suggestSlots, type BusyInterval, type FreeSlot, type Interval } from "./availability";
import type { Period } from "./growth";
import { loadTerms } from "./pricing";

export type { FreeSlot } from "./availability";

export type FreeSlotQuery = {
  serviceId: string;
  insuranceId?: string | null;
  /** Vazio = qualquer profissional da especialidade do serviço */
  professionalId?: string | null;
  /** Não sugere horário em que o paciente já tem outro atendimento */
  patientId?: string | null;
  /** Primeiro dia (AAAA-MM-DD) e quantos dias procurar */
  from: string;
  days?: number;
  period?: Period | null;
  limit?: number;
  /** Ao remarcar: ignora este atendimento, que vai sair do lugar */
  ignoreAppointmentId?: string | null;
};

export const NOT_BUSY = ["CANCELADO", "REAGENDADO"] as const;

/** Horário de funcionamento da clínica, em minutos. */
export function clinicOpen(): Interval {
  const a = getClient().agenda;
  return { startMin: parseHM(a.inicio), endMin: parseHM(a.fim) };
}

export function hoursMap(rows: { weekday: number; startMin: number; endMin: number }[]): Map<number, Interval[]> | null {
  if (!rows.length) return null;
  const map = new Map<number, Interval[]>();
  for (const r of rows) map.set(r.weekday, [...(map.get(r.weekday) ?? []), { startMin: r.startMin, endMin: r.endMin }]);
  return map;
}

/**
 * Horários realmente livres: cruza jornada do profissional, atendimentos, salas permitidas para o serviço,
 * bloqueios e a duração do serviço naquele convênio. É a função que a tela, a lista de espera e a
 * secretária virtual devem usar. Para marcar, chame createAppointments (confere tudo de novo na hora).
 */
export async function findFreeSlots(q: FreeSlotQuery, now = new Date()): Promise<FreeSlot[]> {
  const agenda = getClient().agenda;
  const today = spDateOf(now);
  const from = q.from < today ? today : q.from;
  const span = Math.min(Math.max(q.days ?? 14, 1), 60);
  const days = Array.from({ length: span }, (_, i) => addDays(from, i)).filter((d) => {
    const wd = weekday(d);
    return !(wd === 6 && !agenda.sabado) && !(wd === 0 && !agenda.domingo);
  });
  const service = await db.service.findFirst({ where: { id: q.serviceId, active: true, kind: { not: "PRODUTO" } } });
  if (!service || !days.length) return [];
  const [terms, professionals, rooms, appts, blocks] = await Promise.all([
    loadTerms(db, [q]).then((t) => t(q)),
    db.professional.findMany({
      where: { active: true, ...(q.professionalId ? { id: q.professionalId } : { specialtyId: service.specialtyId }) },
      include: { workingHours: true },
      orderBy: { name: "asc" },
    }),
    db.room.findMany({ where: { active: true, ...(service.roomIds.length ? { id: { in: service.roomIds } } : {}) }, orderBy: { name: "asc" } }),
    db.appointment.findMany({
      where: {
        startsAt: { lt: dayRangeSP(addDays(from, span)).start }, endsAt: { gt: dayRangeSP(from).start },
        status: { notIn: [...NOT_BUSY] },
        ...(q.ignoreAppointmentId ? { id: { not: q.ignoreAppointmentId } } : {}),
      },
      select: { startsAt: true, endsAt: true, professionalId: true, roomId: true, patientId: true },
    }),
    db.scheduleBlock.findMany({
      where: { removedAt: null, startsAt: { lt: dayRangeSP(addDays(from, span)).start }, endsAt: { gt: dayRangeSP(from).start } },
      select: { startsAt: true, endsAt: true, professionalId: true, roomId: true },
    }),
  ]);
  const usual = await usualRooms(professionals.map((p) => p.id), service.id);
  const busy: BusyInterval[] = [
    ...appts.flatMap((a) => splitByDay(a.startsAt, a.endsAt).map((d) => ({ ...d, professionalId: a.professionalId, roomId: a.roomId, patientId: a.patientId }))),
    ...blocks.flatMap((b) => splitByDay(b.startsAt, b.endsAt).map((d) => ({ ...d, professionalId: b.professionalId, roomId: b.roomId, everyone: !b.professionalId && !b.roomId }))),
  ];
  return suggestSlots({
    days, durationMin: terms.durationMin, stepMin: agenda.intervaloMin, open: clinicOpen(),
    professionals: professionals.map((p) => ({ id: p.id, name: p.name, hours: hoursMap(p.workingHours), usualRoomId: usual.get(p.id) })),
    rooms, busy, patientId: q.patientId, period: q.period,
    after: { date: today, minutes: spMinutesOf(now) },
    limit: Math.min(Math.max(q.limit ?? 9, 1), 100),
  });
}

/** Sala mais usada por profissional neste serviço nos últimos 90 dias. */
async function usualRooms(professionalIds: string[], serviceId: string): Promise<Map<string, string>> {
  const rows = await db.appointment.groupBy({
    by: ["professionalId", "roomId"],
    where: { professionalId: { in: professionalIds }, serviceId, startsAt: { gte: new Date(Date.now() - 90 * 86_400_000) } },
    _count: { _all: true },
  });
  const out = new Map<string, string>();
  for (const r of rows.sort((a, b) => b._count._all - a._count._all)) if (!out.has(r.professionalId)) out.set(r.professionalId, r.roomId);
  return out;
}
