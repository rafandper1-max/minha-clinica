import "server-only";
import { db } from "./db";
import { addDays, dayRangeSP, todaySP } from "./format";
import { addMonths } from "./money";
import { computePay, estimateAppt, isPayable, type PayCalc } from "./payroll";
import { spDateOf } from "./calendar";

export const CATEGORIES = {
  ENTRADA: ["Atendimentos", "Pacotes", "Convênios", "Venda de produtos", "Outras receitas"],
  SAIDA: ["Repasse a profissionais", "Salários e encargos", "Aluguel e condomínio", "Água, luz, internet", "Materiais e insumos", "Impostos e taxas", "Marketing", "Manutenção", "Outras despesas"],
} as const;

export const PAYOUT_CATEGORY = "Repasse a profissionais";

/** Primeiro dia do mês (AAAA-MM-01). */
export const monthOf = (date: string) => `${date.slice(0, 7)}-01`;
export const dateOnly = (d: Date) => d.toISOString().slice(0, 10);

export type PendingPay = PayCalc & {
  professionalId: string;
  name: string;
  payModel: string;
  apptIds: string[];
  workIds: string[];
  firstDate: string | null;
  lastDate: string | null;
};

/**
 * Apurado e ainda não fechado: atendimentos pagáveis (realizados; faltas se o profissional recebe por falta)
 * e horas avulsas, até a data limite. É a provisão do que a clínica já deve aos profissionais.
 */
export async function pendingPay(opts: { until: string; from?: string; professionalId?: string }): Promise<PendingPay[]> {
  const pros = await db.professional.findMany({
    where: { payModel: { not: "NENHUM" }, ...(opts.professionalId ? { id: opts.professionalId } : {}) },
    orderBy: { name: "asc" },
  });
  const end = dayRangeSP(opts.until).end;
  const start = opts.from ? dayRangeSP(opts.from).start : undefined;
  const out: PendingPay[] = [];
  for (const p of pros) {
    const [appts, work] = await Promise.all([
      db.appointment.findMany({
        where: { professionalId: p.id, payoutId: null, status: { in: p.payNoShow ? ["REALIZADO", "FALTOU"] : ["REALIZADO"] }, startsAt: { lt: end, ...(start ? { gte: start } : {}) } },
        select: { id: true, status: true, startsAt: true, endsAt: true, priceCents: true },
        orderBy: { startsAt: "asc" },
      }),
      db.workLog.findMany({
        where: { professionalId: p.id, payoutId: null, date: { lte: new Date(opts.until), ...(opts.from ? { gte: new Date(opts.from) } : {}) } },
        orderBy: { date: "asc" },
      }),
    ]);
    const payable = appts.filter((a) => isPayable(a.status, p.payNoShow));
    const calc = computePay(p, payable, work);
    if (!calc.appointmentCount && !calc.minutes && !calc.grossCents && !work.length) continue;
    const dates = [...payable.map((a) => spDateOf(a.startsAt)), ...work.map((w) => dateOnly(w.date))].sort();
    out.push({
      ...calc, professionalId: p.id, name: p.name, payModel: p.payModel,
      apptIds: payable.map((a) => a.id), workIds: p.payModel === "POR_HORA" ? work.map((w) => w.id) : [],
      firstDate: dates[0] ?? null, lastDate: dates[dates.length - 1] ?? null,
    });
  }
  return out;
}

/** Custo previsto com profissionais pelos atendimentos agendados no intervalo, por mês. */
export async function projectedPayByMonth(from: string, to: string): Promise<Map<string, number>> {
  const appts = await db.appointment.findMany({
    where: {
      status: { in: ["AGENDADO", "CONFIRMADO"] },
      startsAt: { gte: dayRangeSP(from).start, lt: dayRangeSP(to).end },
      professional: { payModel: { not: "NENHUM" } },
    },
    select: { startsAt: true, endsAt: true, priceCents: true, status: true, professional: true },
  });
  const out = new Map<string, number>();
  for (const a of appts) {
    const m = monthOf(spDateOf(a.startsAt));
    out.set(m, (out.get(m) ?? 0) + estimateAppt(a.professional, a));
  }
  return out;
}

/** Receita estimada da agenda: atendimentos particulares avulsos (sem pacote e sem convênio), por mês. */
export async function projectedRevenueByMonth(from: string, to: string): Promise<Map<string, number>> {
  const appts = await db.appointment.findMany({
    where: {
      status: { in: ["AGENDADO", "CONFIRMADO"] },
      packageId: null, insuranceId: null, priceCents: { gt: 0 },
      startsAt: { gte: dayRangeSP(from).start, lt: dayRangeSP(to).end },
    },
    select: { startsAt: true, priceCents: true },
  });
  const out = new Map<string, number>();
  for (const a of appts) {
    const m = monthOf(spDateOf(a.startsAt));
    out.set(m, (out.get(m) ?? 0) + a.priceCents);
  }
  return out;
}

export type MonthFlow = {
  month: string; // AAAA-MM-01
  inDone: number; inPlanned: number; outDone: number; outPlanned: number;
  provisionPay: number; // apurado e não fechado (só no mês atual) + agenda futura
  projectedRevenue: number; // agenda: particulares avulsos
  net: number; // saldo do mês (realizado + previsto + provisões)
  cumulative: number; // saldo acumulado a partir do saldo inicial
};

/**
 * Fluxo de caixa mensal: lançamentos realizados e previstos, mais provisões
 * (pagamento de profissionais já apurado e o custo da agenda futura) e receita estimada da agenda.
 */
export async function cashflow(firstMonth: string, months: number, opts: { includeAgenda: boolean }): Promise<{ rows: MonthFlow[]; opening: number }> {
  const start = monthOf(firstMonth);
  const end = addDays(addMonths(start, months), -1);
  const today = todaySP();
  const [entries, before] = await Promise.all([
    db.cashEntry.findMany({ where: { status: { not: "CANCELADO" }, OR: [{ dueDate: { gte: new Date(start), lte: new Date(end) } }, { paidAt: { gte: new Date(start), lte: new Date(end) } }] } }),
    // Saldo inicial: tudo o que já foi realizado antes do 1º mês
    db.cashEntry.groupBy({ by: ["type"], where: { status: "REALIZADO", paidAt: { lt: new Date(start) } }, _sum: { amountCents: true } }),
  ]);
  const opening = before.reduce((s, g) => s + (g.type === "ENTRADA" ? 1 : -1) * (g._sum.amountCents ?? 0), 0);
  const rows = new Map<string, MonthFlow>();
  for (let i = 0; i < months; i++) {
    const m = addMonths(start, i);
    rows.set(m, { month: m, inDone: 0, inPlanned: 0, outDone: 0, outPlanned: 0, provisionPay: 0, projectedRevenue: 0, net: 0, cumulative: 0 });
  }
  for (const e of entries) {
    const when = e.status === "REALIZADO" && e.paidAt ? dateOnly(e.paidAt) : dateOnly(e.dueDate);
    const row = rows.get(monthOf(when));
    if (!row) continue;
    const key = e.type === "ENTRADA" ? (e.status === "REALIZADO" ? "inDone" : "inPlanned") : e.status === "REALIZADO" ? "outDone" : "outPlanned";
    row[key] += e.amountCents;
  }
  if (opts.includeAgenda) {
    // Provisão do que já foi trabalhado e não fechado: entra no mês atual (ou no 1º mês exibido, se for depois)
    const pending = await pendingPay({ until: today });
    const pendingTotal = pending.reduce((s, p) => s + p.grossCents, 0);
    const target = rows.get(monthOf(today)) ?? (monthOf(today) < start ? rows.get(start) : undefined);
    if (target) target.provisionPay += pendingTotal;
    const futureFrom = addDays(today, 1) > start ? addDays(today, 1) : start;
    if (futureFrom <= end) {
      const [pay, rev] = await Promise.all([projectedPayByMonth(futureFrom, end), projectedRevenueByMonth(futureFrom, end)]);
      for (const [m, v] of pay) { const r = rows.get(m); if (r) r.provisionPay += v; }
      for (const [m, v] of rev) { const r = rows.get(m); if (r) r.projectedRevenue += v; }
    }
  }
  let acc = opening;
  const out = [...rows.values()];
  for (const r of out) {
    r.net = r.inDone + r.inPlanned + r.projectedRevenue - r.outDone - r.outPlanned - r.provisionPay;
    acc += r.net;
    r.cumulative = acc;
  }
  return { rows: out, opening };
}
