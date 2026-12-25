/**
 * Financeiro FICTÍCIO: recebimentos, contas a pagar e a receber e pagamento de profissionais
 * de janeiro/2026 a março/2027. Usado por prisma/demo-data.ts (demo:criar e demo:financeiro).
 *
 * - Até hoje os lançamentos entram como realizados (com alguns vencidos em aberto); depois de hoje, só como previstos.
 * - Tudo leva a marca MARCA em createdById e "(fictício)" na descrição; a limpeza usa a marca.
 * - Os recibos usam uma faixa própria (900001 em diante) para não gastar a numeração real da clínica.
 */
import type { CashStatus, CashType, PayModel, PayoutStatus, PrismaClient } from "@prisma/client";
import { addDays, todaySP } from "../src/lib/format";
import { addMonths } from "../src/lib/money";
import { spDateOf, weekday, weekStart } from "../src/lib/calendar";
import { estimateAppt } from "../src/lib/payroll";
import { defaultPayer } from "../src/lib/cashier-rules";

export const FIN_INICIO = "2026-01-01";
export const FIN_FIM = "2027-03-31";
export const MARCA = "demo-financeiro";
export const TAG = " (fictício)";
export const RECIBO_BASE = 900_001;
const REPASSE = "Repasse a profissionais";
const METODOS = ["PIX", "Cartão de crédito", "Cartão de débito", "Dinheiro", "PIX"];
const MES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
// Movimento do ano: férias em janeiro e julho, Carnaval em fevereiro, festas em dezembro
const SAZONAL = [0.82, 0.88, 1, 1, 1.03, 1.02, 0.88, 1.03, 1.05, 1.06, 1.02, 0.85];

export type FinPatient = { id: string; name: string; payerName: string; proId: string | null; service: string; priceCents: number };
export type FinPro = { id: string; name: string; payModel: PayModel; payRateCents: number | null; payPercent: number | null };
export type FinEntry = {
  type: CashType; category: string; description: string; amountCents: number; dueDate: string;
  status: CashStatus; paidAt: string | null; method: string | null;
  patientId?: string; professionalId?: string; payerName?: string; appointmentId?: string;
};
export type FinPayout = {
  proId: string; name: string; periodStart: string; periodEnd: string; payModel: PayModel; rateCents: number | null; percent: number | null;
  appointmentCount: number; minutes: number; grossCents: number; dueDate: string; status: PayoutStatus;
};
export type FinInput = {
  today: string;
  /** Pacientes particulares fictícios. */
  patients: FinPatient[];
  pros: FinPro[];
  insurers: string[];
  /** Período já coberto pela agenda fictícia: nele os recebimentos dos pacientes vêm dos próprios atendimentos. */
  agenda: { from: string; to: string } | null;
  /** Custo com profissionais que o fluxo de caixa já calcula pela agenda, por mês (AAAA-MM-01). */
  agendaCost: Map<string, number>;
};

const rotulo = (m: string) => `${MES[Number(m.slice(5, 7)) - 1]}/${m.slice(0, 4)}`;
const reais = (v: number) => Math.round(v) * 100;

/** Monta o plano (sem banco): mesma entrada, mesmo resultado. */
export function planFinance(input: FinInput): { entries: FinEntry[]; payouts: FinPayout[] } {
  const { today, patients, pros, insurers } = input;
  let seed = 20260101;
  const rnd = () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const vary = (v: number, pct: number) => v * (1 - pct + rnd() * 2 * pct);
  const pick = <T,>(xs: T[]) => xs[Math.floor(rnd() * xs.length)];
  const entries: FinEntry[] = [];
  const payouts: FinPayout[] = [];

  const add = (type: CashType, category: string, description: string, amountCents: number, due: string, extra: Partial<FinEntry> = {}) => {
    if (due < FIN_INICIO || due > FIN_FIM || amountCents <= 0) return;
    const day = weekday(due) === 0 ? addDays(due, due.endsWith("-31") || due === FIN_FIM ? -1 : 1) : due;
    const done = day <= today;
    entries.push({
      type, category, description: description + TAG, amountCents, dueDate: day,
      status: done ? "REALIZADO" : "PREVISTO", paidAt: done ? day : null,
      method: done ? (type === "SAIDA" ? "PIX" : pick(METODOS)) : null, ...extra,
    });
  };
  const inn = (c: string, d: string, v: number, due: string, x?: Partial<FinEntry>) => add("ENTRADA", c, d, v, due, x);
  const out = (c: string, d: string, v: number, due: string, x?: Partial<FinEntry>) => add("SAIDA", c, d, v, due, x);
  const who = (p: FinPatient): Partial<FinEntry> => ({ patientId: p.id, payerName: p.payerName, ...(p.proId ? { professionalId: p.proId } : {}) });

  const months: string[] = [];
  for (let m = FIN_INICIO; m <= FIN_FIM; m = addMonths(m, 1)) months.push(m);
  const season = (m: string) => SAZONAL[Number(m.slice(5, 7)) - 1] * (1 + 0.006 * months.indexOf(m));
  const on = (m: string, day: number) => addDays(m, day - 1);
  const currentMonth = `${today.slice(0, 7)}-01`;

  // ---------- Entradas ----------
  for (let d = weekStart(FIN_INICIO); d <= FIN_FIM; d = addDays(d, 7)) {
    const sat = addDays(d, 5);
    const label = `Atendimentos particulares da semana de ${d.slice(8)}/${d.slice(5, 7)}`;
    const s = season(`${sat.slice(0, 7)}-01`) || 1;
    inn("Atendimentos", `${label} · PIX`, reais(vary(2700, 0.15) * s), sat, { ...(sat <= today ? { method: "PIX" } : {}) });
    inn("Atendimentos", `${label} · cartão`, reais(vary(2100, 0.15) * s), sat, { ...(sat <= today ? { method: "Cartão de crédito" } : {}) });
  }
  for (const [i, m] of months.entries()) {
    const s = season(m);
    for (const p of patients) {
      const due = on(m, 5 + Math.floor(rnd() * 22));
      const n = rnd() < 0.3 * (2 - s) ? 3 : 4;
      const vai = rnd() < 0.9;
      if (!vai || (input.agenda && due >= input.agenda.from && due <= input.agenda.to)) continue;
      inn("Atendimentos", `${n} × ${p.service} · ${p.name} · ${rotulo(m)}`, n * p.priceCents, due, who(p));
    }
    // Pacotes de 12 sessões em 3 parcelas: dois novos por mês
    for (let k = 0; k < 2 && patients.length; k++) {
      const p = patients[(i * 2 + k) % patients.length];
      const parcela = Math.round((p.priceCents * 12 * 0.9) / 3 / 100) * 100;
      for (let j = 0; j < 3; j++) inn("Pacotes", `Pacote de 12 sessões · ${p.name} (${j + 1}/3)`, parcela, on(addMonths(m, j), 8 + k * 6), who(p));
    }
    for (const [k, name] of insurers.entries()) {
      const ref = addMonths(m, -1);
      inn("Convênios", `Repasse ${name.replace(TAG, "")} · atendimentos de ${rotulo(ref)}`, reais(vary(k ? 5400 : 7600, 0.08) * SAZONAL[Number(ref.slice(5, 7)) - 1]), on(m, 10 + k * 2), { ...(on(m, 12) <= today ? { method: "Transferência" } : {}) });
    }
    // Aparelhos auditivos: venda parcelada e o custo do fornecedor em 30 dias
    const vendas = 2 + (rnd() < 0.55 ? 1 : 0);
    for (let k = 0; k < vendas; k++) {
      const total = pick([5200, 6400, 7800, 8900, 9800]);
      const n = pick([1, 3, 3, 5]);
      const dia = 6 + k * 8;
      const prev = on(m, dia) > today;
      const p = patients.length && !prev ? pick(patients) : null;
      for (let j = 0; j < n; j++) {
        inn("Venda de produtos", `Aparelho auditivo (par) · ${p ? p.name : "venda prevista"}${n > 1 ? ` (${j + 1}/${n})` : ""}`, reais(total / n), on(addMonths(m, j), dia), p ? { patientId: p.id, payerName: p.payerName } : {});
      }
      out("Materiais e insumos", `Fornecedor de aparelhos auditivos · pedido de ${rotulo(m)}`, reais(total * 0.54), addDays(on(m, dia), 30));
    }
    inn("Venda de produtos", `Pilhas, moldes e acessórios · ${rotulo(m)}`, reais(vary(850, 0.25)), on(m, 27));
    if (i % 3 === 2) inn("Outras receitas", "Palestra e triagem auditiva em escola", reais(vary(1200, 0.2)), on(m, 17));
  }

  // ---------- Saídas ----------
  for (const m of months) {
    const mes = Number(m.slice(5, 7));
    const r = rotulo(m);
    const verao = [1, 2, 3, 10, 11, 12].includes(mes);
    out("Aluguel e condomínio", `Aluguel da clínica · ${r}`, reais(m >= "2026-08-01" ? 5450 : 5200), on(m, 5));
    out("Aluguel e condomínio", `Condomínio e IPTU · ${r}`, reais(780), on(m, 10));
    out("Água, luz, internet", `Energia elétrica · ${r}`, reais(vary(verao ? 940 : 640, 0.08)), on(m, 12));
    out("Água, luz, internet", `Água e esgoto · ${r}`, reais(vary(165, 0.1)), on(m, 15));
    out("Água, luz, internet", `Internet e telefone · ${r}`, 28990, on(m, 10));
    out("Salários e encargos", `Salários da recepção (2 pessoas) · ${r}`, reais(4600), on(m, 5));
    out("Salários e encargos", `Encargos, vale-transporte e alimentação · ${r}`, reais(vary(2150, 0.03)), on(m, 20));
    out("Salários e encargos", `Pró-labore da sócia · ${r}`, reais(6000), on(m, 5));
    if (mes === 11) out("Salários e encargos", "13º salário · 1ª parcela", reais(2300), on(m, 30));
    if (mes === 12) out("Salários e encargos", "13º salário · 2ª parcela", reais(2050), on(m, 18));
    out("Materiais e insumos", `Material de consultório e testes · ${r}`, reais(vary(820, 0.25)), on(m, 18));
    out("Marketing", `Instagram e Google · ${r}`, reais(vary(1350, 0.12)), on(m, 15));
    out("Outras despesas", `Contabilidade · ${r}`, reais(890), on(m, 10));
    out("Outras despesas", `Limpeza e lavanderia · ${r}`, reais(960), on(m, 7));
    if (mes === 1) out("Impostos e taxas", "Alvará, vigilância sanitária e conselho", reais(1480), on(m, 28));
    if (mes === 3) out("Manutenção", "Calibração anual do audiômetro e do imitanciômetro", reais(1650), on(m, 24));
    if (mes === 6 || mes === 10) out("Manutenção", "Manutenção do ar-condicionado", reais(vary(720, 0.1)), on(m, 14));
    if (mes === 8) out("Manutenção", "Pintura e revisão elétrica das salas", reais(3200), on(m, 19));
    // Simples Nacional sobre o que entrou no mês anterior
    const ant = addMonths(m, -1);
    const base = entries.filter((e) => e.type === "ENTRADA" && e.dueDate >= ant && e.dueDate < m).reduce((t, e) => t + e.amountCents, 0) || reais(52000);
    out("Impostos e taxas", `Simples Nacional · ref. ${rotulo(ant)}`, Math.round(base * 0.068), on(m, 20));
  }

  // ---------- Pagamento de profissionais (trabalho do mês, pago no dia 5 do mês seguinte) ----------
  const pagos = pros.filter((p) => p.payModel !== "NENHUM");
  const calc = (p: FinPro, k: number, m: string) => {
    const audio = p.payModel === "PERCENTUAL";
    const n = Math.round(vary([90, 82, 36, 76][k % 4], 0.05) * season(m));
    const minutes = n * (audio ? 50 : k === 3 ? 50 : 45);
    const rate = p.payRateCents ?? 0;
    const gross = p.payModel === "POR_HORA" ? Math.round((minutes * rate) / 60) : p.payModel === "POR_ATENDIMENTO" ? n * rate : Math.round(n * 21000 * ((p.payPercent ?? 0) / 100));
    return { appointmentCount: n, minutes, grossCents: gross };
  };
  out(REPASSE, "Pagamento de profissionais · ref. dez/2025", reais(13200), on(FIN_INICIO, 5));
  for (const m of months) {
    const pay = on(addMonths(m, 1), 5);
    if (pay > FIN_FIM) break;
    const c = pagos.map((p, k) => ({ p, k, ...calc(p, k, m) }));
    if (m >= currentMonth) {
      // Mês em andamento ou futuro: só previsão, descontando o que a agenda já provisiona no fluxo
      const total = c.reduce((t, x) => t + x.grossCents, 0) - (input.agendaCost.get(m) ?? 0);
      out(REPASSE, `Pagamento de profissionais · previsão ref. ${rotulo(m)}`, total, pay);
      continue;
    }
    const ultimo = addMonths(m, 1) === currentMonth;
    for (const x of c) {
      // No último mês fechado, um espera aprovação e outro já está aprovado, para demonstrar as etapas
      const status: PayoutStatus = ultimo && x.k === 2 ? "PREVISTO" : (ultimo && x.k === 3) || pay > today ? "APROVADO" : "PAGO";
      payouts.push({
        proId: x.p.id, name: x.p.name.replace(TAG, ""), periodStart: m, periodEnd: addDays(addMonths(m, 1), -1), payModel: x.p.payModel,
        rateCents: x.p.payRateCents, percent: x.p.payPercent, appointmentCount: x.appointmentCount, minutes: x.minutes, grossCents: x.grossCents,
        dueDate: status === "PAGO" || pay > today ? pay : addDays(today, status === "PREVISTO" ? 7 : 3), status,
      });
    }
  }

  // Alguns vencidos em aberto, para demonstrar a cobrança
  const recentes = entries.filter((e) => e.type === "ENTRADA" && e.patientId && e.status === "REALIZADO" && e.dueDate >= addDays(today, -45) && e.dueDate <= addDays(today, -3));
  for (const e of recentes.filter((_, i) => i % 3 === 1).slice(0, 3)) Object.assign(e, { status: "PREVISTO", paidAt: null, method: null });
  const conta = entries.filter((e) => e.type === "SAIDA" && e.category === "Materiais e insumos" && e.description.startsWith("Material") && e.dueDate <= addDays(today, -1)).pop();
  if (conta && conta.dueDate >= addDays(today, -30)) Object.assign(conta, { status: "PREVISTO", paidAt: null, method: null });

  return { entries, payouts };
}

/** Apaga só o que tem a marca do financeiro fictício. */
export async function limparFinanceiro(db: PrismaClient): Promise<number> {
  const ids = (await db.professionalPayout.findMany({ where: { createdById: MARCA }, select: { id: true } })).map((p) => p.id);
  const where = { payoutId: { in: ids } };
  const [, , del] = await db.$transaction([
    db.appointment.updateMany({ where, data: { payoutId: null } }),
    db.workLog.updateMany({ where, data: { payoutId: null } }),
    db.cashEntry.deleteMany({ where: { OR: [{ createdById: MARCA }, where] } }),
    db.professionalPayout.deleteMany({ where: { id: { in: ids } } }),
  ]);
  return del.count;
}

const PRECO = (servico: string) => (/avalia/i.test(servico) ? 26000 : /processamento/i.test(servico) ? 38000 : /audiometria/i.test(servico) ? 19000 : /psico/i.test(servico) ? 18000 : 16000);
const REGRAS: [RegExp, { payModel: PayModel; payRateCents?: number; payPercent?: number }][] = [
  [/Camila/, { payModel: "POR_HORA", payRateCents: 7000 }], [/Rafael/, { payModel: "POR_ATENDIMENTO", payRateCents: 6000 }],
  [/Helena/, { payModel: "PERCENTUAL", payPercent: 40 }], [/Marina/, { payModel: "POR_HORA", payRateCents: 8000 }],
];

/** Cria o financeiro fictício sobre os pacientes e profissionais fictícios que já existem. Não apaga cadastro nem agenda. */
export async function criarFinanceiro(db: PrismaClient, today = todaySP()) {
  const demoPatient = { legacyCode: { startsWith: "DEMO-" } };
  const demoPro = { name: { endsWith: TAG } };
  if (!(await db.professional.count({ where: demoPro })) || !(await db.patient.count({ where: demoPatient }))) {
    throw new Error("Não há pacientes e profissionais fictícios. Rode antes: npm run demo:criar");
  }
  await limparFinanceiro(db);

  // Só nos fictícios: forma de pagamento que faltar e preço dos atendimentos que estão com valor zero
  for (const [re, data] of REGRAS) {
    const pro = (await db.professional.findMany({ where: { ...demoPro, payModel: "NENHUM" } })).find((p) => re.test(p.name));
    if (pro) await db.professional.update({ where: { id: pro.id }, data });
  }
  const demoAppt = { patient: demoPatient, professional: demoPro };
  for (const s of await db.service.findMany()) {
    await db.appointment.updateMany({ where: { ...demoAppt, serviceId: s.id, priceCents: 0 }, data: { priceCents: PRECO(s.name) } });
  }

  const pros = await db.professional.findMany({ where: demoPro, orderBy: { councilNumber: "asc" } });
  const appts = await db.appointment.findMany({
    where: demoAppt, orderBy: { startsAt: "asc" },
    include: { service: true, professional: true, patient: { include: { guardians: true } }, cashEntries: { select: { id: true } } },
  });
  const insurers = (await db.insuranceProvider.findMany({ where: { name: { endsWith: TAG } }, orderBy: { name: "asc" } })).map((i) => i.name);
  const month = `${today.slice(0, 7)}-01`;
  const agendaCost = new Map<string, number>();
  for (const a of appts) {
    const d = spDateOf(a.startsAt);
    const conta = a.payoutId ? false : a.status === "REALIZADO" ? d >= month : ["AGENDADO", "CONFIRMADO"].includes(a.status) && d > today;
    if (conta) agendaCost.set(`${d.slice(0, 7)}-01`, (agendaCost.get(`${d.slice(0, 7)}-01`) ?? 0) + estimateAppt(a.professional, a));
  }
  const patients: FinPatient[] = [];
  for (const p of await db.patient.findMany({ where: { ...demoPatient, insurances: { none: {} } }, include: { guardians: true }, orderBy: { legacyCode: "asc" } })) {
    const a = appts.find((x) => x.patientId === p.id && x.service.kind === "SESSAO");
    const servico = a?.service.name ?? "Sessão de fonoterapia";
    patients.push({ id: p.id, name: p.name, payerName: defaultPayer(p, p.guardians).name, proId: a?.professionalId ?? null, service: servico.replace(/^S/, "s"), priceCents: a?.priceCents || PRECO(servico) });
  }
  const dates = appts.map((a) => spDateOf(a.startsAt));
  const { entries, payouts } = planFinance({
    today, patients, insurers, agendaCost, agenda: dates.length ? { from: dates[0], to: dates[dates.length - 1] } : null,
    pros,
  });

  // Atendimentos particulares realizados na agenda: recebidos no caixa do dia, menos os 3 últimos
  const pagos = appts.filter((a) => a.status === "REALIZADO" && !a.insuranceId && !a.packageId && a.priceCents > 0 && !a.cashEntries.length && spDateOf(a.startsAt) <= today);
  for (const [i, a] of pagos.slice(0, Math.max(0, pagos.length - 3)).entries()) {
    const d = spDateOf(a.startsAt);
    entries.push({
      type: "ENTRADA", category: "Atendimentos", description: `${a.service.name} · ${a.patient.name}${TAG}`, amountCents: a.priceCents, dueDate: d,
      status: "REALIZADO", paidAt: d, method: METODOS[i % METODOS.length], patientId: a.patientId, professionalId: a.professionalId, appointmentId: a.id,
      payerName: defaultPayer(a.patient, a.patient.guardians).name,
    });
  }
  entries.sort((a, b) => a.dueDate.localeCompare(b.dueDate));

  await db.$transaction(async (tx) => {
    let recibo = RECIBO_BASE;
    await tx.cashEntry.createMany({
      data: entries.map((e) => ({ ...e, dueDate: new Date(e.dueDate), paidAt: e.paidAt ? new Date(e.paidAt) : null, receiptNo: recibo++, createdById: MARCA })),
    });
    for (const p of payouts) {
      const paid = p.status === "PAGO";
      const when = new Date(`${addDays(p.periodEnd, 1)}T12:00:00Z`);
      const po = await tx.professionalPayout.create({
        data: {
          professionalId: p.proId, periodStart: new Date(p.periodStart), periodEnd: new Date(p.periodEnd), payModel: p.payModel, rateCents: p.rateCents, percent: p.percent,
          appointmentCount: p.appointmentCount, minutes: p.minutes, grossCents: p.grossCents, totalCents: p.grossCents, dueDate: new Date(p.dueDate), status: p.status,
          notes: "Dados fictícios: totais ilustrativos, sem a lista completa de atendimentos.", createdById: MARCA, createdAt: when,
          approvedAt: p.status === "PREVISTO" ? null : when, paidAt: paid ? new Date(`${p.dueDate}T12:00:00Z`) : null,
        },
      });
      await tx.cashEntry.create({
        data: {
          type: "SAIDA", category: REPASSE, description: `Pagamento ${p.name} · ${rotulo(p.periodStart)}${TAG}`, amountCents: p.grossCents, dueDate: new Date(p.dueDate),
          status: paid ? "REALIZADO" : "PREVISTO", paidAt: paid ? new Date(p.dueDate) : null, method: paid ? "PIX" : null,
          professionalId: p.proId, payoutId: po.id, receiptNo: recibo++, createdById: MARCA,
        },
      });
      // Atendimentos fictícios já realizados no período entram no fechamento, para não serem apurados de novo
      const ids = appts.filter((a) => a.professionalId === p.proId && a.status === "REALIZADO" && !a.payoutId && spDateOf(a.startsAt) >= p.periodStart && spDateOf(a.startsAt) <= p.periodEnd).map((a) => a.id);
      if (ids.length) await tx.appointment.updateMany({ where: { id: { in: ids } }, data: { payoutId: po.id } });
    }
  }, { timeout: 60_000 });
  return { entries: entries.length + payouts.length, payouts: payouts.length };
}
