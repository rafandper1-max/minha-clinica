import "server-only";
import { db } from "./db";
import { addDays, dayRangeSP, todaySP } from "./format";
import { addMonths } from "./money";
import { getClient } from "./branding";
import { parseHM, spDateOf, spMinutesOf, weekStart, weekday } from "./calendar";
import { summarizeAbsences } from "./absences";
import { projectedRevenueByMonth } from "./finance";
import { occupancyGrid, occupancyRate, type Busy } from "./occupancy";
import { renewalQueue } from "./renewal-queue";
import { cashierDay } from "./cashier";

const sumBy = (g: { type: string; status: string; _sum: { amountCents: number | null } }[], type: string, status: string) =>
  g.filter((x) => x.type === type && x.status === status).reduce((s, x) => s + (x._sum.amountCents ?? 0), 0);

/** Números do painel do dono para o mês e para a semana corrente. */
export async function ownerDashboard(month: string, today = todaySP()) {
  const cfg = getClient().agenda;
  const mStart = `${month}-01`;
  const mEnd = addMonths(mStart, 1);
  const range = { gte: dayRangeSP(mStart).start, lt: dayRangeSP(mEnd).start };

  const [byPaid, byDue, monthAppts, projected] = await Promise.all([
    db.cashEntry.groupBy({ by: ["type", "status"], where: { status: "REALIZADO", paidAt: { gte: new Date(mStart), lt: new Date(mEnd) } }, _sum: { amountCents: true } }),
    db.cashEntry.groupBy({ by: ["type", "status"], where: { status: "PREVISTO", dueDate: { gte: new Date(mStart), lt: new Date(mEnd) } }, _sum: { amountCents: true } }),
    db.appointment.findMany({
      where: { startsAt: range },
      select: { id: true, status: true, priceCents: true, compensatedBy: { select: { id: true, status: true } } },
    }),
    projectedRevenueByMonth(today > mStart ? today : mStart, addDays(mEnd, -1)),
  ]);
  const done = monthAppts.filter((a) => a.status === "REALIZADO").length;
  const abs = summarizeAbsences(monthAppts);
  const money = {
    received: sumBy(byPaid, "ENTRADA", "REALIZADO"),
    toReceive: sumBy(byDue, "ENTRADA", "PREVISTO") + (projected.get(mStart) ?? 0),
    paid: sumBy(byPaid, "SAIDA", "REALIZADO"),
    toPay: sumBy(byDue, "SAIDA", "PREVISTO"),
  };

  // Semana corrente: ocupação por sala, por profissional e mapa de calor
  const wStart = weekStart(today);
  const days = Array.from({ length: 7 }, (_, i) => addDays(wStart, i)).filter((d) => {
    const wd = weekday(d);
    return !((wd === 6 && !cfg.sabado) || (wd === 0 && !cfg.domingo));
  });
  const open = { startMin: parseHM(cfg.inicio), endMin: parseHM(cfg.fim) };
  const [rooms, weekAppts] = await Promise.all([
    db.room.findMany({ where: { active: true }, orderBy: { name: "asc" } }),
    db.appointment.findMany({
      where: { startsAt: { gte: dayRangeSP(days[0] ?? wStart).start, lt: dayRangeSP(days[days.length - 1] ?? wStart).end }, status: { notIn: ["CANCELADO", "REAGENDADO"] } },
      select: { startsAt: true, endsAt: true, roomId: true, professionalId: true, professional: { select: { name: true } } },
    }),
  ]);
  const busy: (Busy & { roomId: string; pro: string })[] = weekAppts.map((a) => ({
    date: spDateOf(a.startsAt), startMin: spMinutesOf(a.startsAt), endMin: spMinutesOf(a.endsAt) || 24 * 60, roomId: a.roomId, pro: a.professional.name,
  }));
  const byRoom = rooms.map((r) => ({ name: r.name, pct: occupancyRate(busy.filter((b) => b.roomId === r.id), days.length, open) }));
  const proMap = new Map<string, { minutes: number; count: number }>();
  for (const b of busy) {
    const v = proMap.get(b.pro) ?? { minutes: 0, count: 0 };
    proMap.set(b.pro, { minutes: v.minutes + (b.endMin - b.startMin), count: v.count + 1 });
  }
  const byPro = [...proMap.entries()].map(([name, v]) => ({ name, ...v })).sort((a, b) => b.minutes - a.minutes);
  const grid = occupancyGrid(busy, days, open, Math.max(1, rooms.length));
  const overall = occupancyRate(busy, days.length, open, Math.max(1, rooms.length));

  // Pendências que pedem ação
  const [payouts, reschedule, renewals, caixa, overdue, billsSoon] = await Promise.all([
    db.professionalPayout.aggregate({ where: { status: "PREVISTO" }, _count: true, _sum: { totalCents: true } }),
    db.appointment.count({ where: { patientReply: "REMARCAR", replyHandledAt: null, status: { in: ["AGENDADO", "CONFIRMADO"] }, startsAt: { gte: new Date() } } }),
    renewalQueue(today),
    cashierDay(today),
    db.cashEntry.aggregate({ where: { type: "ENTRADA", status: "PREVISTO", dueDate: { lt: new Date(today) } }, _count: true, _sum: { amountCents: true } }),
    db.cashEntry.aggregate({ where: { type: "SAIDA", status: "PREVISTO", dueDate: { lte: new Date(addDays(today, 7)) } }, _count: true, _sum: { amountCents: true } }),
  ]);
  const unpaid = caixa.charges.filter((c) => c.receivedCents < c.priceCents && c.status === "REALIZADO");

  return {
    money,
    appts: { done, noShows: abs.total, noShowRate: done + abs.total ? Math.round((abs.total / (done + abs.total)) * 100) : 0, lostCents: abs.lostCents },
    week: { days, byRoom, byPro, grid, overall },
    pending: {
      payouts: { count: payouts._count, cents: payouts._sum.totalCents ?? 0 },
      reschedule,
      renewals: renewals.packages.filter((p) => !p.notifiedAt).length,
      unpaid: { count: unpaid.length, cents: unpaid.reduce((s, c) => s + c.priceCents - c.receivedCents, 0) },
      overdue: { count: overdue._count, cents: overdue._sum.amountCents ?? 0 },
      billsSoon: { count: billsSoon._count, cents: billsSoon._sum.amountCents ?? 0 },
    },
  };
}
