import "server-only";
import { db } from "./db";
import { addDays, dayRangeSP, todaySP } from "./format";
import { spDateOf, spMinutesOf, weekday } from "./calendar";
import { pickWhatsApp } from "./whatsapp";
import { getWaitlistRules } from "./settings";
import {
  DAY_MS, EVALUATION_WINDOW_DAYS, daysUntilBirthday, npsSummary, outreachAllowed, turningAge, byWaitlistPriority, waitlistMatches, waitlistScore, type NpsSummary,
} from "./growth";

const ACTIVE = ["AGENDADO", "CONFIRMADO"] as const;
const contactSelect = { contacts: { select: { kind: true, value: true } }, guardians: { select: { name: true, phone: true, isLegal: true } } } as const;

type Contactable = { contacts: { kind: string; value: string }[]; guardians: { name: string; phone: string | null; isLegal: boolean }[] };
const wa = (p: Contactable) => pickWhatsApp(p.contacts, p.guardians);

export type ReturnItem = {
  patientId: string;
  patientName: string;
  lastDate: string;
  professionalName: string;
  serviceName: string;
  days: number;
  whatsapp: ReturnType<typeof pickWhatsApp>;
};

/** Pacientes que já foram atendidos, não têm nada marcado e não vêm há mais de `days` dias. */
export async function inactivePatients(days: number, now = new Date()): Promise<ReturnItem[]> {
  const cutoff = new Date(now.getTime() - days * DAY_MS);
  const oldest = new Date(now.getTime() - 730 * DAY_MS); // depois de 2 anos, o contato vira campanha, não retorno
  const last = await db.appointment.groupBy({ by: ["patientId"], where: { status: "REALIZADO" }, _max: { startsAt: true } });
  const lapsed = last.filter((l) => l._max.startsAt && l._max.startsAt < cutoff && l._max.startsAt >= oldest);
  if (!lapsed.length) return [];
  const future = await db.appointment.findMany({
    where: { patientId: { in: lapsed.map((l) => l.patientId) }, startsAt: { gte: now }, status: { in: [...ACTIVE] } },
    select: { patientId: true },
    distinct: ["patientId"],
  });
  const busy = new Set(future.map((f) => f.patientId));
  const ids = lapsed.filter((l) => !busy.has(l.patientId)).map((l) => l.patientId);
  const patients = await db.patient.findMany({
    where: { id: { in: ids }, active: true },
    select: {
      id: true, name: true, outreachAt: true, ...contactSelect,
      appointments: {
        where: { status: "REALIZADO" }, orderBy: { startsAt: "desc" }, take: 1,
        select: { startsAt: true, professional: { select: { name: true } }, service: { select: { name: true } } },
      },
    },
  });
  return patients
    .filter((p) => outreachAllowed(p.outreachAt, now) && p.appointments[0])
    .map((p) => {
      const a = p.appointments[0];
      return {
        patientId: p.id, patientName: p.name, lastDate: spDateOf(a.startsAt), professionalName: a.professional.name, serviceName: a.service.name,
        days: Math.floor((now.getTime() - a.startsAt.getTime()) / DAY_MS), whatsapp: wa(p),
      };
    })
    .sort((x, y) => x.days - y.days);
}

/** Avaliações feitas nos últimos 120 dias em que o paciente não voltou nem tem nada marcado. */
export async function evaluationsWithoutTreatment(now = new Date()): Promise<ReturnItem[]> {
  const evals = await db.appointment.findMany({
    where: { status: "REALIZADO", service: { kind: "AVALIACAO" }, startsAt: { gte: new Date(now.getTime() - EVALUATION_WINDOW_DAYS * DAY_MS), lt: now }, patient: { active: true } },
    orderBy: { startsAt: "desc" },
    select: {
      patientId: true, startsAt: true, professional: { select: { name: true } }, service: { select: { name: true } },
      patient: { select: { name: true, outreachAt: true, ...contactSelect } },
    },
  });
  const seen = new Set<string>();
  const latest = evals.filter((e) => (seen.has(e.patientId) ? false : (seen.add(e.patientId), true)));
  if (!latest.length) return [];
  const after = await db.appointment.findMany({
    where: { patientId: { in: latest.map((e) => e.patientId) }, status: { in: [...ACTIVE, "REALIZADO"] } },
    select: { patientId: true, startsAt: true },
  });
  return latest
    .filter((e) => !after.some((a) => a.patientId === e.patientId && a.startsAt > e.startsAt))
    .filter((e) => outreachAllowed(e.patient.outreachAt, now))
    .map((e) => ({
      patientId: e.patientId, patientName: e.patient.name, lastDate: spDateOf(e.startsAt), professionalName: e.professional.name,
      serviceName: e.service.name, days: Math.floor((now.getTime() - e.startsAt.getTime()) / DAY_MS), whatsapp: wa(e.patient),
    }));
}

export type BirthdayItem = { patientId: string; patientName: string; birth: string; inDays: number; age: number; whatsapp: ReturnType<typeof pickWhatsApp> };

/** Aniversariantes de hoje até `ahead` dias. */
export async function upcomingBirthdays(ahead = 7, today = todaySP()): Promise<BirthdayItem[]> {
  const people = await db.patient.findMany({ where: { active: true, birthDate: { not: null } }, select: { id: true, name: true, birthDate: true, ...contactSelect } });
  return people
    .map((p) => {
      const birth = p.birthDate!.toISOString().slice(0, 10);
      return { patientId: p.id, patientName: p.name, birth, inDays: daysUntilBirthday(birth, today), age: turningAge(birth, today), whatsapp: wa(p) };
    })
    .filter((b) => b.inDays <= ahead)
    .sort((a, b) => a.inDays - b.inDays || a.patientName.localeCompare(b.patientName));
}

export type SurveyItem = { appointmentId: string; patientId: string; patientName: string; date: string; professionalName: string; serviceName: string; whatsapp: ReturnType<typeof pickWhatsApp> };

/** Atendimentos realizados nos últimos 7 dias para enviar a pesquisa (um por paciente; quem recebeu nos últimos 60 dias fica de fora). */
export async function surveyQueue(now = new Date()): Promise<SurveyItem[]> {
  const recent = await db.appointment.findMany({
    where: { status: "REALIZADO", startsAt: { gte: new Date(now.getTime() - 7 * DAY_MS), lt: now }, surveySentAt: null, npsAt: null, patient: { active: true } },
    orderBy: { startsAt: "desc" },
    select: { id: true, patientId: true, startsAt: true, professional: { select: { name: true } }, service: { select: { name: true } }, patient: { select: { name: true, ...contactSelect } } },
  });
  if (!recent.length) return [];
  const surveyed = await db.appointment.findMany({
    where: { patientId: { in: recent.map((r) => r.patientId) }, OR: [{ surveySentAt: { gte: new Date(now.getTime() - 60 * DAY_MS) } }, { npsAt: { gte: new Date(now.getTime() - 60 * DAY_MS) } }] },
    select: { patientId: true },
  });
  const skip = new Set(surveyed.map((s) => s.patientId));
  const out: SurveyItem[] = [];
  for (const r of recent) {
    if (skip.has(r.patientId)) continue;
    skip.add(r.patientId);
    out.push({ appointmentId: r.id, patientId: r.patientId, patientName: r.patient.name, date: spDateOf(r.startsAt), professionalName: r.professional.name, serviceName: r.service.name, whatsapp: wa(r.patient) });
  }
  return out;
}

export type NpsResult = NpsSummary & {
  byProfessional: { name: string; summary: NpsSummary }[];
  comments: { date: string; score: number; comment: string; professionalName: string; patientName: string }[];
  sent: number;
};

/** Resultado da pesquisa de satisfação nos últimos `days` dias. */
export async function npsResults(days = 90, now = new Date()): Promise<NpsResult> {
  const since = new Date(now.getTime() - days * DAY_MS);
  const [answers, sent] = await Promise.all([
    db.appointment.findMany({
      where: { npsAt: { gte: since }, npsScore: { not: null } },
      orderBy: { npsAt: "desc" },
      select: { npsScore: true, npsComment: true, npsAt: true, professional: { select: { name: true } }, patient: { select: { name: true } } },
    }),
    db.appointment.count({ where: { surveySentAt: { gte: since } } }),
  ]);
  const byProf = new Map<string, number[]>();
  for (const a of answers) byProf.set(a.professional.name, [...(byProf.get(a.professional.name) ?? []), a.npsScore!]);
  return {
    ...npsSummary(answers.map((a) => a.npsScore!)),
    byProfessional: [...byProf].map(([name, s]) => ({ name, summary: npsSummary(s) })).sort((a, b) => b.summary.count - a.summary.count),
    comments: answers
      .filter((a) => a.npsComment)
      .slice(0, 15)
      .map((a) => ({ date: spDateOf(a.npsAt!), score: a.npsScore!, comment: a.npsComment!, professionalName: a.professional.name, patientName: a.patient.name })),
    sent,
  };
}

export type SourceRow = { source: string; patients: number; attended: number; revenueCents: number };

/** De onde vieram os pacientes cadastrados nos últimos `days` dias, quantos foram atendidos e quanto geraram no caixa. */
export async function sourceReport(days = 365, now = new Date()): Promise<SourceRow[]> {
  const patients = await db.patient.findMany({
    where: { createdAt: { gte: new Date(now.getTime() - days * DAY_MS) } },
    select: {
      source: true,
      _count: { select: { appointments: { where: { status: "REALIZADO" } } } },
      cashEntries: { where: { type: "ENTRADA", status: "REALIZADO" }, select: { amountCents: true } },
    },
  });
  const rows = new Map<string, SourceRow>();
  for (const p of patients) {
    const key = p.source ?? "Não informado";
    const r = rows.get(key) ?? { source: key, patients: 0, attended: 0, revenueCents: 0 };
    r.patients += 1;
    if (p._count.appointments > 0) r.attended += 1;
    r.revenueCents += p.cashEntries.reduce((s, c) => s + c.amountCents, 0);
    rows.set(key, r);
  }
  return [...rows.values()].sort((a, b) => b.patients - a.patients);
}

/** Lista de espera na ordem de prioridade definida pela clínica, com os motivos da posição. */
export async function rankedWaitlist(now = new Date()) {
  const [rules, entries] = await Promise.all([
    getWaitlistRules(),
    db.waitlistEntry.findMany({
      where: { status: "AGUARDANDO", patient: { active: true } },
      include: {
        professional: { select: { name: true } },
        service: { select: { name: true, durationMin: true } },
        patient: {
          select: {
            id: true, name: true, birthDate: true, ...contactSelect,
            appointments: { where: { status: "REALIZADO", startsAt: { gte: new Date(now.getTime() - 60 * DAY_MS) } }, select: { id: true }, take: 1 },
          },
        },
      },
    }),
  ]);
  return entries
    .map((e) => ({
      ...e,
      ...waitlistScore({ createdAt: e.createdAt, priority: e.priority, birthDate: e.patient.birthDate?.toISOString().slice(0, 10) ?? null, inTreatment: e.patient.appointments.length > 0 }, rules, now),
    }))
    .sort(byWaitlistPriority);
}

export type FreedSlot = {
  key: string;
  professionalId: string;
  professionalName: string;
  serviceName: string;
  roomName: string;
  date: string;
  minutes: number;
  durationMin: number;
  candidates: { entryId: string; patientId: string; patientName: string; notes: string | null; reasons: string[]; whatsapp: ReturnType<typeof pickWhatsApp> }[];
};

/**
 * Horários liberados por cancelamento ou remarcação nos próximos `ahead` dias que ainda estão livres
 * (profissional e sala sem atendimento ativo nem bloqueio no horário), com quem da lista de espera encaixa, por prioridade.
 */
export async function freedSlots(ahead = 14, now = new Date()): Promise<FreedSlot[]> {
  const end = dayRangeSP(addDays(todaySP(now), ahead)).end;
  const freed = await db.appointment.findMany({
    where: { status: { in: ["CANCELADO", "REAGENDADO"] }, startsAt: { gte: now, lt: end } },
    orderBy: { startsAt: "asc" },
    select: { startsAt: true, endsAt: true, professionalId: true, roomId: true, patientId: true, professional: { select: { name: true } }, service: { select: { name: true } }, room: { select: { name: true } } },
  });
  if (!freed.length) return [];
  const [busy, blocks, waiting] = await Promise.all([
    db.appointment.findMany({
      where: { status: { in: [...ACTIVE] }, startsAt: { lt: end }, endsAt: { gt: now } },
      select: { professionalId: true, roomId: true, startsAt: true, endsAt: true },
    }),
    db.scheduleBlock.findMany({
      where: { removedAt: null, startsAt: { lt: end }, endsAt: { gt: now } },
      select: { professionalId: true, roomId: true, startsAt: true, endsAt: true },
    }),
    rankedWaitlist(now),
  ]);
  const out = new Map<string, FreedSlot>();
  for (const f of freed) {
    const key = `${f.professionalId}|${f.startsAt.toISOString()}`;
    if (out.has(key)) continue;
    if (busy.some((b) => (b.professionalId === f.professionalId || b.roomId === f.roomId) && b.startsAt < f.endsAt && b.endsAt > f.startsAt)) continue;
    // Bloqueio sem profissional nem sala vale para a clínica inteira
    if (blocks.some((b) => ((!b.professionalId && !b.roomId) || b.professionalId === f.professionalId || b.roomId === f.roomId) && b.startsAt < f.endsAt && b.endsAt > f.startsAt)) continue;
    const date = spDateOf(f.startsAt);
    const minutes = spMinutesOf(f.startsAt);
    const slot = { professionalId: f.professionalId, weekday: weekday(date), minutes };
    const durationMin = Math.round((f.endsAt.getTime() - f.startsAt.getTime()) / 60000);
    out.set(key, {
      key, professionalId: f.professionalId, professionalName: f.professional.name, serviceName: f.service.name, roomName: f.room.name, date, minutes,
      durationMin,
      candidates: waiting
        .filter((w) => w.patientId !== f.patientId && waitlistMatches(w, slot) && (!w.service || w.service.durationMin <= durationMin))
        .slice(0, 5)
        .map((w) => ({ entryId: w.id, patientId: w.patientId, patientName: w.patient.name, notes: w.notes, reasons: w.reasons, whatsapp: wa(w.patient) })),
    });
  }
  return [...out.values()];
}
