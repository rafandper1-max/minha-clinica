import "server-only";
import { billableRows, conciliationRows, type ConciliationRow } from "../billing";
import { nextOpenDay, spDateOf } from "../calendar";
import { getClient } from "../branding";
import { db } from "../db";
import { cashflow, dateOnly, pendingPay } from "../finance";
import { addDays, brl, dayRangeSP, fmtDate, fmtDateTime, fmtDay, fmtTime } from "../format";
import { evaluationsWithoutTreatment, freedSlots, inactivePatients, npsResults, surveyQueue } from "../growth-queue";
import { healthReceiptRows } from "../health-receipts";
import { addMonths } from "../money";
import { cashierEntries } from "../cashier";
import { totalsByMethod } from "../cashier-rules";
import { packageBalance } from "../packages";
import { normalizeName } from "../patient-registration";
import { computePay } from "../payroll";
import { isParticular } from "../pricing";
import { renewalQueue } from "../renewal-queue";
import { getGrowthSettings, getOperationSettings } from "../settings";
import { pickWhatsApp } from "../whatsapp";
import type { AgentKey, Group, Item } from "./catalog";

export type Ctx = { now: Date; today: string };

const HOUR = 3_600_000;
const OPEN = ["AGENDADO", "CONFIRMADO"] as const;
const day = (iso: string) => iso.split("-").reverse().join("/");
const mins = (a: Date, b: Date) => Math.round((b.getTime() - a.getTime()) / 60_000);
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const agendaHref = (d: Date) => `/agenda?data=${spDateOf(d)}`;
const startOf = (iso: string) => dayRangeSP(iso).start;

/** Agrupa por chave mantendo a ordem de chegada. */
function groupBy<T>(rows: T[], key: (r: T) => string): T[][] {
  const m = new Map<string, T[]>();
  for (const r of rows) m.set(key(r), [...(m.get(key(r)) ?? []), r]);
  return [...m.values()];
}

/* ============================ Caixa ============================ */

async function caixa({ today }: Ctx): Promise<Group[]> {
  const since = startOf(addDays(today, -180));
  const [charges, moved, received, closings] = await Promise.all([
    db.appointment.findMany({
      where: { packageId: null, insuranceId: null, priceCents: { gt: 0 }, status: "REALIZADO", startsAt: { gte: since, lt: startOf(today) } },
      select: { id: true, startsAt: true, priceCents: true, patient: { select: { name: true } }, service: { select: { name: true } }, cashEntries: { where: { type: "ENTRADA", status: "REALIZADO" }, select: { amountCents: true } } },
      orderBy: { startsAt: "asc" },
    }),
    // Dinheiro recebido por um atendimento que não aconteceu: devolver, ou lançar no novo horário
    db.appointment.findMany({
      where: { status: { in: ["CANCELADO", "REAGENDADO"] }, startsAt: { gte: since }, cashEntries: { some: { type: "ENTRADA", status: "REALIZADO" } } },
      select: { id: true, status: true, startsAt: true, patientId: true, patient: { select: { name: true } }, cashEntries: { where: { type: "ENTRADA", status: "REALIZADO" }, select: { amountCents: true } } },
    }),
    db.cashEntry.findMany({
      where: { type: "ENTRADA", status: "REALIZADO", paidAt: { gte: new Date(addDays(today, -60)) }, OR: [{ appointmentId: { not: null } }, { packageId: { not: null } }] },
      select: { id: true, amountCents: true, paidAt: true, appointmentId: true, packageId: true, method: true, receiptNo: true, patient: { select: { name: true } } },
      orderBy: { receiptNo: "asc" },
    }),
    db.cashClosing.findMany({ where: { date: { gte: new Date(addDays(today, -30)) } }, select: { date: true } }),
  ]);
  const rows = charges.map((a) => ({ a, got: a.cashEntries.reduce((s, e) => s + e.amountCents, 0) }));
  const item = ({ a, got }: (typeof rows)[number], cents: number): Item => ({
    key: a.id, label: a.patient.name, detail: `${fmtDate(a.startsAt)} · ${a.service.name} · preço ${brl(a.priceCents)}, recebido ${brl(got)}`, cents, href: `/caixa?data=${spDateOf(a.startsAt)}#at-${a.id}`,
  });
  const twice = groupBy(received, (e) => `${e.appointmentId ?? e.packageId}|${e.amountCents}|${dateOnly(e.paidAt!)}|${e.method}`).filter((g) => g.length > 1);
  const closed = new Set(closings.map((c) => dateOnly(c.date)));
  const unclosed = groupBy(received.filter((e) => dateOnly(e.paidAt!) < today && dateOnly(e.paidAt!) >= addDays(today, -30) && !closed.has(dateOnly(e.paidAt!))), (e) => dateOnly(e.paidAt!));
  return [
    {
      check: "CX_SEM_RECEBER", severity: "critico", money: true, title: "Atendido e não recebido",
      action: "Receba no Caixa do dia. Se foi cortesia ou acordo, o proprietário confere e escreve o motivo.",
      items: rows.filter((r) => r.got < r.a.priceCents).map((r) => item(r, r.a.priceCents - r.got)),
    },
    {
      check: "CX_CANCELADO_PAGO", severity: "critico", money: true, title: "Recebido por atendimento cancelado ou remarcado",
      action: "Combine com o paciente: devolver, ou estornar e lançar no novo horário.",
      items: moved.map((a) => {
        const cents = a.cashEntries.reduce((s, e) => s + e.amountCents, 0);
        return { key: a.id, label: a.patient.name, detail: `${fmtDate(a.startsAt)} · ${a.status === "CANCELADO" ? "cancelado" : "remarcado"}`, cents, href: `/pacientes/${a.patientId}` };
      }),
    },
    {
      check: "CX_DUPLICADO", severity: "atencao", money: true, title: "Recebimento que parece repetido",
      action: "Mesmo valor, forma e dia para o mesmo atendimento ou pacote. Se foi lançado duas vezes, estorne um.",
      items: twice.map((g) => ({ key: g.map((e) => e.id).sort().join("+"), label: g[0].patient?.name ?? "Sem paciente", detail: `${fmtDay(g[0].paidAt!)} · recibos ${g.map((e) => e.receiptNo).join(", ")} · ${brl(g[0].amountCents)} cada`, cents: g[0].amountCents * (g.length - 1), href: `/caixa?data=${dateOnly(g[0].paidAt!)}` })),
    },
    {
      check: "CX_A_MAIOR", severity: "atencao", money: true, title: "Recebido acima do preço",
      action: "Confira o valor digitado ou devolva a diferença.",
      items: rows.filter((r) => r.got > r.a.priceCents).map((r) => item(r, r.got - r.a.priceCents)),
    },
    {
      check: "CX_NAO_FECHADO", severity: "atencao", title: "Dia com recebimento e caixa não fechado",
      action: "Abra o dia, conte o dinheiro e feche o caixa.",
      items: unclosed.map((g) => { const d = dateOnly(g[0].paidAt!); return { key: d, label: day(d), detail: plural(g.length, "recebimento", "recebimentos"), stamp: "", href: `/caixa?data=${d}` }; }),
    },
  ];
}

/* ============================ Financeiro ============================ */

async function financeiro({ now, today }: Ctx): Promise<Group[]> {
  const t = new Date(today);
  const month = today.slice(0, 7);
  const [open, outs, closings, packages, free, receipts, lastReceipts, sensitive, flow] = await Promise.all([
    // Lote de convênio e fechamento de profissional têm agentes próprios
    db.cashEntry.findMany({ where: { status: "PREVISTO", batchId: null, payoutId: null, dueDate: { lte: new Date(addDays(today, 3)) } }, include: { patient: { select: { name: true } } }, orderBy: { dueDate: "asc" } }),
    db.cashEntry.findMany({ where: { type: "SAIDA", status: { not: "CANCELADO" }, payoutId: null, dueDate: { gte: new Date(addDays(today, -90)), lte: new Date(addDays(today, 60)) } }, orderBy: { dueDate: "asc" } }),
    db.cashClosing.findMany({ where: { date: { gte: new Date(addDays(today, -60)) } } }),
    db.sessionPackage.findMany({ where: { status: "ATIVO", origin: "PARTICULAR", priceCents: { gt: 0 } }, include: { patient: { select: { name: true } }, service: { select: { name: true } }, cashEntries: { where: { type: "ENTRADA", status: { not: "CANCELADO" } }, select: { amountCents: true } } } }),
    db.appointment.findMany({ where: { status: "REALIZADO", packageId: null, insuranceId: null, priceCents: { lte: 0 }, startsAt: { gte: startOf(addDays(today, -60)) } }, include: { patient: { select: { name: true } }, service: { select: { name: true } } } }),
    healthReceiptRows(month),
    healthReceiptRows(addMonths(`${month}-01`, -1).slice(0, 7)),
    db.auditLog.findMany({ where: { action: { in: ["estornar_recebimento", "reabrir_caixa", "estornar_convenio"] }, at: { gte: new Date(now.getTime() - 14 * 24 * HOUR) } }, include: { user: { select: { name: true } } }, orderBy: { at: "desc" } }),
    cashflow(`${month}-01`, 4, { includeAgenda: true }),
  ]);
  const entry = (e: (typeof open)[number]): Item => ({
    key: e.id, label: e.description, detail: `${e.dueDate < t ? "venceu" : "vence"} em ${fmtDay(e.dueDate)} · ${e.category}`, cents: e.amountCents, stamp: `${e.amountCents}|${dateOnly(e.dueDate)}`, href: `/financeiro?aba=lancamentos&mes=${dateOnly(e.dueDate).slice(0, 7)}`,
  });
  // Mesma conta lançada duas vezes: mesma categoria, descrição e valor com vencimento em até 5 dias
  const repeated = groupBy(outs, (e) => `${e.category}|${normalizeName(e.description)}|${e.amountCents}`).flatMap((g) =>
    g.slice(1).filter((e, i) => (e.dueDate.getTime() - g[i].dueDate.getTime()) / (24 * HOUR) <= 5));
  const counted = await Promise.all(closings.map(async (c) => {
    const saved = c.totals as Record<string, number>;
    const sum = (o: Record<string, number>) => Object.values(o).reduce((s, v) => s + v, 0);
    return { c, cash: saved["Dinheiro"] ?? 0, saved: sum(saved), now: sum(totalsByMethod(await cashierEntries(dateOnly(c.date)))) };
  }));
  const negative = flow.rows.find((r) => r.cumulative < 0);
  const noCpf = [...receipts, ...lastReceipts].filter((r) => !r.payerCpf);
  const SENSITIVE: Record<string, string> = { estornar_recebimento: "Estornou recebimento", reabrir_caixa: "Reabriu o caixa", estornar_convenio: "Estornou recebimento de convênio" };
  return [
    { check: "FI_PAGAR_VENCIDA", severity: "critico", money: true, title: "Conta a pagar vencida", action: "Pague e registre, ou corrija o vencimento. O sistema não paga nada sozinho.", items: open.filter((e) => e.type === "SAIDA" && e.dueDate < t).map(entry) },
    { check: "FI_RECEBER_VENCIDA", severity: "critico", money: true, title: "Conta a receber vencida", action: "Cobre o responsável e registre o recebimento ou o novo combinado.", items: open.filter((e) => e.type === "ENTRADA" && e.dueDate < t).map(entry) },
    {
      check: "FI_DUPLICADA", severity: "critico", money: true, title: "Conta a pagar que parece repetida", action: "Mesma descrição e valor com vencimento próximo. Cancele uma antes de pagar.",
      items: repeated.map((e) => ({ ...entry(e as (typeof open)[number]), detail: `vencimento ${fmtDay(e.dueDate)} · ${e.category} · ${e.status === "REALIZADO" ? "já paga" : "em aberto"}` })),
    },
    {
      check: "FI_CAIXA_DIFERENCA", severity: "critico", money: true, once: true, title: "Dinheiro contado diferente do sistema", action: "Confira com quem fechou o caixa e registre a explicação.",
      items: counted.filter((x) => x.c.countedCents != null && x.c.countedCents !== x.cash).map((x) => ({ key: x.c.id, label: `Caixa de ${fmtDay(x.c.date)}`, detail: `sistema ${brl(x.cash)}, contado ${brl(x.c.countedCents!)} (${x.c.countedCents! < x.cash ? "faltou" : "sobrou"})${x.c.notes ? ` · ${x.c.notes}` : ""}`, cents: Math.abs(x.c.countedCents! - x.cash), href: `/caixa?data=${dateOnly(x.c.date)}` })),
    },
    {
      check: "FI_CAIXA_ALTERADO", severity: "critico", money: true, title: "Recebimento mudou depois do caixa fechado", action: "Veja na Auditoria quem alterou e feche o dia de novo.",
      items: counted.filter((x) => x.now !== x.saved).map((x) => ({ key: x.c.id, label: `Caixa de ${fmtDay(x.c.date)}`, detail: `no fechamento ${brl(x.saved)}, agora ${brl(x.now)}`, cents: Math.abs(x.now - x.saved), stamp: `${x.saved}|${x.now}`, href: `/caixa?data=${dateOnly(x.c.date)}` })),
    },
    {
      check: "FI_SALDO_NEGATIVO", severity: "critico", money: true, title: "Caixa previsto fica negativo", action: "Antecipe recebimentos, renegocie vencimentos ou adie despesas.",
      items: negative ? [{ key: negative.month, label: `${negative.month.slice(5, 7)}/${negative.month.slice(0, 4)}`, detail: `saldo previsto no fim do mês: ${brl(negative.cumulative)}`, cents: -negative.cumulative, href: "/financeiro?aba=fluxo" }] : [],
    },
    {
      check: "FI_PACOTE_COBRANCA", severity: "critico", money: true, title: "Pacote com cobrança diferente do preço", action: "Some das parcelas não bate com o preço do pacote. Lance a parcela que falta ou corrija o valor.",
      items: packages.flatMap((p) => {
        const charged = p.cashEntries.reduce((s, e) => s + e.amountCents, 0);
        return charged === p.priceCents ? [] : [{ key: p.id, label: p.patient.name, detail: `${p.service.name} · preço ${brl(p.priceCents)}, lançado ${brl(charged)}`, cents: Math.abs(p.priceCents - charged), stamp: `${p.priceCents}|${charged}`, href: `/pacientes/${p.patientId}` }];
      }),
    },
    { check: "FI_A_VENCER", severity: "atencao", money: true, title: "Conta a pagar até 3 dias", action: "Separe o valor e aprove o pagamento.", items: open.filter((e) => e.type === "SAIDA" && e.dueDate >= t).map(entry) },
    {
      check: "FI_SEM_PRECO", severity: "atencao", money: true, title: "Atendimento particular realizado com valor zero", action: "Corrija o valor na agenda. Se foi cortesia, confira e escreva o motivo.",
      items: free.map((a) => ({ key: a.id, label: a.patient.name, detail: `${fmtDate(a.startsAt)} · ${a.service.name}`, href: agendaHref(a.startsAt) })),
    },
    {
      check: "FI_ESTORNO", severity: "atencao", money: true, once: true, title: "Estorno ou caixa reaberto", action: "Confirme com quem fez e escreva o motivo.",
      items: sensitive.map((l) => { const v = (l.data as { valor?: number } | null)?.valor; return { key: String(l.id), label: SENSITIVE[l.action], detail: `${fmtDateTime(l.at)} · ${l.user?.name ?? "sistema"}`, cents: typeof v === "number" ? v : undefined, href: "/auditoria" }; }),
    },
    {
      check: "FI_SEM_CPF", severity: "aviso", money: true, title: "Recebimento sem CPF de quem pagou", action: "Complete o CPF: ele é exigido no Receita Saúde e na nota.",
      items: noCpf.map((r) => ({ key: r.id, label: r.payerName || r.patientName, detail: `${day(r.paidAt)} · recibo ${r.receiptNo}`, cents: r.amountCents, href: `/financeiro?aba=receita-saude&mes=${r.paidAt.slice(0, 7)}` })),
    },
  ];
}

/* ============================ Repasses ============================ */

async function repasses({ today }: Ctx): Promise<Group[]> {
  const t = new Date(today);
  const [payouts, pros, pending] = await Promise.all([
    db.professionalPayout.findMany({
      where: { status: { not: "CANCELADO" }, OR: [{ status: { not: "PAGO" } }, { periodEnd: { gte: new Date(addDays(today, -365)) } }] },
      include: { professional: { select: { name: true } }, appointments: { select: { status: true, startsAt: true, endsAt: true, priceCents: true } }, workLogs: { select: { minutes: true } }, cashEntry: { select: { amountCents: true, status: true } } },
      orderBy: { dueDate: "asc" },
    }),
    db.professional.findMany({ where: { active: true, payModel: { not: "NENHUM" } } }),
    pendingPay({ until: today }),
  ]);
  const item = (p: (typeof payouts)[number], detail: string, cents = p.totalCents): Item => ({ key: p.id, label: p.professional.name, detail: `${fmtDay(p.periodStart)} a ${fmtDay(p.periodEnd)} · ${detail}`, cents, stamp: `${p.status}|${p.totalCents}|${detail}`, href: `/financeiro/fechamento/${p.id}` });
  const wrong = payouts.flatMap((p) => {
    if (p.cashEntry && p.cashEntry.amountCents !== p.totalCents) return [item(p, `fechamento ${brl(p.totalCents)}, lançamento no caixa ${brl(p.cashEntry.amountCents)}`, Math.abs(p.totalCents - p.cashEntry.amountCents))];
    if (p.grossCents + p.adjustmentCents !== p.totalCents) return [item(p, `apurado e ajuste não somam o total de ${brl(p.totalCents)}`, Math.abs(p.grossCents + p.adjustmentCents - p.totalCents))];
    // Sem atendimentos nem horas vinculados não há o que recalcular (só ajuste)
    if (!p.appointments.length && !p.workLogs.length) return [];
    // Refaz a conta com a regra congelada no fechamento e os atendimentos como estão hoje
    const again = computePay({ payModel: p.payModel, payRateCents: p.rateCents, payPercent: p.percent, payNoShow: true }, p.appointments, p.workLogs);
    return again.grossCents === p.grossCents ? [] : [item(p, `apurado ${brl(p.grossCents)}, pelos atendimentos de hoje seria ${brl(again.grossCents)}`, Math.abs(again.grossCents - p.grossCents))];
  });
  return [
    { check: "RP_SEM_APROVACAO", severity: "critico", money: true, title: "Repasse pago sem aprovação do proprietário", action: "Veja na Auditoria quem registrou e regularize a aprovação.", items: payouts.filter((p) => p.status === "PAGO" && !p.approvedAt).map((p) => item(p, "pago sem registro de aprovação")) },
    { check: "RP_DIVERGENTE", severity: "critico", money: true, title: "Fechamento não bate com os atendimentos", action: "Um atendimento mudou depois do fechamento. Cancele e refaça, ou acerte a diferença no próximo.", items: wrong },
    { check: "RP_ATRASADO", severity: "critico", money: true, title: "Repasse aprovado e não pago no prazo", action: "Pague e registre a data e a forma.", items: payouts.filter((p) => p.status === "APROVADO" && p.dueDate < t).map((p) => item(p, `venceu em ${fmtDay(p.dueDate)}`)) },
    {
      check: "RP_SEM_REGRA", severity: "critico", title: "Profissional sem valor de repasse", action: "Preencha o valor ou a porcentagem em Configurações. Sem isso o repasse sai zerado.",
      items: pros.filter((p) => (p.payModel === "PERCENTUAL" ? !p.payPercent : !p.payRateCents)).map((p) => ({ key: p.id, label: p.name, detail: p.payModel === "PERCENTUAL" ? "porcentagem em branco" : "valor em branco", href: "/configuracoes?aba=profissionais" })),
    },
    { check: "RP_APROVAR", severity: "atencao", money: true, title: "Fechamento à espera de aprovação", action: "Só o proprietário aprova. Confira os atendimentos antes.", items: payouts.filter((p) => p.status === "PREVISTO" && p.dueDate <= new Date(addDays(today, 7))).map((p) => item(p, `vence em ${fmtDay(p.dueDate)}`)) },
    {
      check: "RP_NAO_FECHADO", severity: "atencao", money: true, title: "Trabalho de mais de 35 dias sem fechamento", action: "Feche o período do profissional.",
      items: pending.filter((p) => p.firstDate && p.firstDate <= addDays(today, -35)).map((p) => ({ key: p.professionalId, label: p.name, detail: `desde ${day(p.firstDate!)} · ${plural(p.appointmentCount, "atendimento", "atendimentos")}`, cents: p.grossCents, stamp: p.firstDate!, href: "/financeiro?aba=profissionais" })),
    },
  ];
}

/* ============================ Convênios ============================ */

async function convenios({ now, today }: Ctx): Promise<Group[]> {
  const from = addDays(today, -365);
  const [rows, concil, batches, insurers] = await Promise.all([
    billableRows({ from, to: today }, db, { today }),
    conciliationRows({ from, to: today }),
    db.insuranceBatch.findMany({ where: { status: "ABERTO", createdAt: { lt: new Date(now.getTime() - 7 * 24 * HOUR) } }, include: { insurance: { select: { name: true } }, claims: { where: { removedAt: null }, select: { billedCents: true } } } }),
    db.insuranceProvider.findMany({ where: { active: true, appointments: { some: { startsAt: { gte: startOf(addDays(today, -60)) }, status: { notIn: ["CANCELADO", "REAGENDADO"] } } } }, include: { contract: { select: { insuranceId: true } }, _count: { select: { prices: { where: { active: true } } } } } }),
  ]);
  const fat = (r: (typeof rows)[number]) => `/financeiro/convenios?aba=faturar&convenio=${r.insuranceId}&de=${r.date}&ate=${r.date}`;
  const open = rows.map((r) => ({ r, open: r.issues.filter((i) => !i.reviewed && i.level !== "aviso"), soon: r.issues.find((i) => i.code === "PRAZO_PROXIMO") }));
  const bill = ({ r, open: issues }: (typeof open)[number], detail = issues.map((i) => i.message).join("; ")): Item => ({ key: r.id, label: `${r.patient} · ${r.insurance}`, detail: `${day(r.date)} · ${r.service} · ${detail}`, cents: r.billedCents, stamp: `${r.billedCents}|${issues.map((i) => i.code).join(",")}`, href: fat(r) });
  const claim = (r: ConciliationRow, cents: number, extra: string): Item => ({ key: r.claimId!, label: `${r.patient} · ${r.insurance}`, detail: `${day(r.date)} · lote ${r.batchNumber} · ${extra}`, cents, stamp: `${r.situation}|${cents}`, href: `/financeiro/convenios/lote/${r.batchId}` });
  const late = groupBy(concil.filter((r) => r.situation === "ATRASADO"), (r) => r.batchId!);
  return [
    { check: "CV_PRAZO", severity: "critico", money: true, title: "Prazo de faturamento acabando", action: "Resolva a pendência e envie o lote antes do prazo do contrato.", items: open.filter((x) => x.soon).map((x) => bill(x, [x.soon!.message, ...x.open.map((i) => i.message)].join("; "))) },
    { check: "CV_BLOQUEADO", severity: "critico", money: true, title: "Atendido por convênio e não pode ser faturado", action: "Corrija o que falta em Financeiro › Convênios. Assim, viraria glosa.", items: open.filter((x) => x.r.light === "vermelho" && !x.soon).map((x) => bill(x)) },
    {
      check: "CV_ATRASADO", severity: "critico", money: true, title: "Lote vencido e não pago pelo convênio", action: "Cobre o convênio com o número do protocolo.",
      items: late.map((g) => { const cents = g.reduce((s, r) => s + r.pendingCents, 0); return { key: g[0].batchId!, label: `${g[0].insurance} · lote ${g[0].batchNumber}`, detail: `previsto para ${day(g[0].dueDate!)} · ${plural(g.length, "atendimento", "atendimentos")}`, cents, href: `/financeiro/convenios/lote/${g[0].batchId}` }; }),
    },
    { check: "CV_GLOSA", severity: "critico", money: true, title: "Glosa sem tratamento", action: "Entre com recurso ou aceite a perda. O recurso tem prazo.", items: concil.filter((r) => r.situation === "GLOSA").map((r) => claim(r, r.openGlosaCents, r.glosaReason ?? "sem motivo informado")) },
    { check: "CV_PARCIAL", severity: "critico", money: true, title: "Convênio pagou menos que o faturado", action: "Compare com o demonstrativo e registre a glosa ou cobre a diferença.", items: concil.filter((r) => r.situation === "PARCIAL").map((r) => claim(r, r.pendingCents, `faturado ${brl(r.billedCents)}, pago ${brl(r.paidCents)}`)) },
    { check: "CV_FATURADO_NAO_REALIZADO", severity: "critico", money: true, title: "Faturado, mas o atendimento não consta como realizado", action: "Corrija a agenda ou avise o convênio: cobrança indevida gera auditoria.", items: concil.filter((r) => r.changed).map((r) => claim(r, r.billedCents, "situação do atendimento mudou depois do lote")) },
    { check: "CV_CONFERIR", severity: "atencao", money: true, title: "Atendimento de convênio esperando conferência", action: "Confira e escreva o motivo em Financeiro › Convênios.", items: open.filter((x) => x.r.light === "amarelo" && !x.soon).map((x) => bill(x)) },
    { check: "CV_PARADO", severity: "atencao", money: true, title: "Pronto para faturar há mais de 30 dias", action: "Monte e envie o lote: é dinheiro já ganho e não cobrado.", items: open.filter((x) => x.r.light === "verde" && !x.soon && x.r.date <= addDays(today, -30)).map((x) => bill(x, "sem pendência")) },
    { check: "CV_LOTE_ABERTO", severity: "atencao", money: true, title: "Lote montado e não enviado há mais de 7 dias", action: "Envie ao convênio e registre o envio.", items: batches.map((b) => ({ key: b.id, label: `${b.insurance.name} · lote ${b.number}`, detail: `montado em ${fmtDate(b.createdAt)}`, cents: b.claims.reduce((s, c) => s + c.billedCents, 0), href: `/financeiro/convenios/lote/${b.id}` })) },
    { check: "CV_A_MAIOR", severity: "atencao", money: true, title: "Convênio pagou a maior", action: "Confirme no demonstrativo: o convênio pode descontar depois.", items: concil.filter((r) => r.situation === "PAGO_A_MAIOR").map((r) => claim(r, r.paidCents - r.billedCents, `faturado ${brl(r.billedCents)}, pago ${brl(r.paidCents)}`)) },
    {
      check: "CV_SEM_REGRAS", severity: "atencao", title: "Convênio sem contrato ou tabela de preços", action: "Preencha em Configurações. Sem isso não dá para conferir antes de faturar.",
      items: insurers.filter((i) => !isParticular(i.name) && (!i.contract || !i._count.prices)).map((i) => ({ key: i.id, label: i.name, detail: [!i.contract && "sem regras do contrato", !i._count.prices && "sem tabela de preços"].filter(Boolean).join(" e "), stamp: `${!!i.contract}|${!!i._count.prices}`, href: "/configuracoes?aba=convenios" })),
    },
  ];
}

/* ============================ Pacotes e autorizações ============================ */

async function pacotes({ now, today }: Ctx): Promise<Group[]> {
  const [next, prices, pkgs, renewals] = await Promise.all([
    db.appointment.findMany({
      where: { status: { in: [...OPEN] }, insuranceId: { not: null }, startsAt: { gte: now, lt: dayRangeSP(addDays(today, 7)).end }, OR: [{ packageId: null }, { package: { origin: "CONVENIO" } }] },
      include: { patient: { select: { name: true, insurances: true } }, insurance: { include: { contract: true } }, package: true },
      orderBy: { startsAt: "asc" },
    }),
    db.insurancePrice.findMany({ where: { active: true, requiresAuthorization: { not: null } }, select: { insuranceId: true, serviceId: true, requiresAuthorization: true } }),
    db.sessionPackage.findMany({ where: { status: "ATIVO" }, include: { patient: { select: { name: true } }, service: { select: { name: true } }, appointments: { select: { status: true, startsAt: true, compensatedBy: { select: { status: true } } } } } }),
    renewalQueue(today),
  ]);
  // Antes de atender: o que faria o convênio negar o pagamento
  const risky = next.filter((a) => !isParticular(a.insurance!.name)).flatMap((a): Item[] => {
    const date = spDateOf(a.startsAt);
    const c = a.insurance!.contract;
    const pkg = a.package?.insuranceId === a.insuranceId ? a.package : null;
    const needsAuth = prices.find((p) => p.insuranceId === a.insuranceId && p.serviceId === a.serviceId)?.requiresAuthorization ?? c?.requiresAuthorization ?? false;
    const cards = a.patient.insurances.filter((i) => i.providerId === a.insuranceId);
    const why = [
      needsAuth && !pkg?.authorization && "sem autorização",
      pkg?.authorization && pkg.status === "CANCELADO" && "autorização cancelada",
      pkg?.authorization && pkg.expiresOn && dateOnly(pkg.expiresOn) < date && `autorização vence antes (${fmtDay(pkg.expiresOn)})`,
      c?.requiresCard && !cards.some((i) => i.cardNumber) && "sem carteirinha",
      c?.requiresCard && cards.some((i) => i.cardNumber) && cards.every((i) => i.validUntil && dateOnly(i.validUntil) < date) && "carteirinha vencida",
    ].filter(Boolean).join(", ");
    return why ? [{ key: a.id, label: a.patient.name, detail: `${fmtDateTime(a.startsAt)} · ${a.insurance!.name} · ${why}`, stamp: why, href: `/pacientes/${a.patientId}` }] : [];
  });
  const over = pkgs.flatMap((p): Item[] => {
    const b = packageBalance(p.sessionsTotal, p.noShowConsumes, p.appointments);
    const extra = b.used + b.scheduled - b.total;
    return extra > 0 ? [{ key: p.id, label: p.patient.name, detail: `${p.service.name} · ${b.total} liberadas, ${b.used} usadas e ${b.scheduled} agendadas`, stamp: String(extra), href: `/pacientes/${p.patientId}` }] : [];
  });
  const after = pkgs.flatMap((p): Item[] => {
    if (!p.expiresOn) return [];
    const out = p.appointments.filter((a) => OPEN.includes(a.status as "AGENDADO") && a.startsAt >= now && spDateOf(a.startsAt) > dateOnly(p.expiresOn!));
    return out.length ? [{ key: p.id, label: p.patient.name, detail: `${p.service.name} · vence em ${fmtDay(p.expiresOn)}, com ${plural(out.length, "sessão marcada", "sessões marcadas")} depois`, stamp: `${dateOnly(p.expiresOn)}|${out.length}`, href: `/pacientes/${p.patientId}` }] : [];
  });
  return [
    { check: "PC_SEM_AUTORIZACAO", severity: "critico", title: "Convênio nos próximos 7 dias sem autorização ou carteirinha válida", action: "Peça a autorização antes do atendimento. Atender assim vira glosa.", items: risky },
    { check: "PC_ESTOURADO", severity: "critico", title: "Mais sessões que o pacote libera", action: "Renove o pacote ou a autorização, ou cobre as sessões a mais.", items: over },
    { check: "PC_DEPOIS_VALIDADE", severity: "atencao", title: "Sessões marcadas depois da validade", action: "Renove antes ou antecipe as sessões.", items: after },
    { check: "PC_RENOVAR", severity: "atencao", title: "Pacote acabando e paciente não avisado", action: "Avise pela tela Renovações para o tratamento não parar.", items: renewals.packages.filter((p) => !p.notifiedAt).map((p) => ({ key: p.packageId, label: p.patientName, detail: `${p.serviceName} · ${p.reason.label}`, stamp: p.reason.code, href: "/renovacoes" })) },
    { check: "PC_CARTEIRINHA", severity: "aviso", title: "Carteirinha vencendo ou vencida", action: "Peça a nova carteirinha e atualize a ficha.", items: renewals.cards.map((c) => ({ key: c.id, label: c.patientName, detail: `${c.providerName} · ${c.label}`, stamp: "", href: `/pacientes/${c.patientId}` })) },
  ];
}

/* ============================ Agenda ============================ */

async function agenda({ now, today }: Ctx): Promise<Group[]> {
  const cfg = getClient().agenda;
  const next = nextOpenDay(today, cfg);
  const horizon = startOf(addDays(today, 60));
  const [forgotten, future, blocks, replies, absences, slots] = await Promise.all([
    db.appointment.findMany({ where: { status: { in: [...OPEN] }, startsAt: { gte: startOf(addDays(today, -180)), lt: startOf(today) } }, include: { patient: { select: { name: true } }, professional: { select: { name: true } } }, orderBy: { startsAt: "asc" } }),
    db.appointment.findMany({
      where: { status: { in: [...OPEN] }, startsAt: { gte: now, lt: horizon } },
      include: { patient: { select: { name: true, active: true } }, professional: { select: { name: true, active: true } }, room: { select: { name: true, active: true } }, service: { select: { name: true, active: true } } },
      orderBy: { startsAt: "asc" },
    }),
    db.scheduleBlock.findMany({ where: { removedAt: null, startsAt: { lt: horizon }, endsAt: { gt: now } } }),
    db.appointment.findMany({ where: { patientReply: "REMARCAR", replyHandledAt: null, status: { in: [...OPEN] }, startsAt: { gte: startOf(today) } }, include: { patient: { select: { name: true } } }, orderBy: { startsAt: "asc" } }),
    db.appointment.findMany({ where: { status: "FALTOU", startsAt: { gte: startOf(addDays(today, -30)) }, OR: [{ compensatedBy: null }, { compensatedBy: { status: { in: ["CANCELADO", "FALTOU"] } } }] }, include: { patient: { select: { name: true } }, professional: { select: { name: true } } }, orderBy: { startsAt: "desc" } }),
    freedSlots(14, now),
  ]);
  type F = (typeof future)[number];
  const item = (a: F, detail: string): Item => ({ key: a.id, label: a.patient.name, detail: `${fmtDateTime(a.startsAt)} · ${detail}`, stamp: a.startsAt.toISOString(), href: agendaHref(a.startsAt) });
  const blocked = future.flatMap((a) => {
    if (a.overbooked) return [];
    const b = blocks.find((x) => ((!x.professionalId && !x.roomId) || x.professionalId === a.professionalId || x.roomId === a.roomId) && x.startsAt < a.endsAt && x.endsAt > a.startsAt);
    return b ? [item(a, `${a.professional.name} · bloqueio: ${b.reason}`)] : [];
  });
  const double = groupBy(future, (a) => a.patientId).flatMap((g) => g.slice(1).flatMap((a, i) => {
    const clash = g.slice(0, i + 1).find((p) => p.endsAt > a.startsAt || (p.serviceId === a.serviceId && spDateOf(p.startsAt) === spDateOf(a.startsAt)));
    return clash ? [item(a, `também marcado às ${fmtTime(clash.startsAt)} com ${clash.professional.name}`)] : [];
  }));
  const off = future.flatMap((a) => {
    const why = [!a.professional.active && `profissional inativo (${a.professional.name})`, !a.room.active && `sala inativa (${a.room.name})`, !a.service.active && `serviço inativo (${a.service.name})`, !a.patient.active && "paciente inativo"].filter(Boolean).join(", ");
    return why ? [item(a, why)] : [];
  });
  return [
    {
      check: "AG_SEM_DESFECHO", severity: "critico", title: "Atendimento passado sem registro", action: "Marque como realizado, falta ou cancelado. Sem isso não entra no faturamento, no repasse nem no saldo do pacote.",
      items: forgotten.map((a) => ({ key: a.id, label: a.patient.name, detail: `${fmtDateTime(a.startsAt)} · ${a.professional.name}`, href: agendaHref(a.startsAt) })),
    },
    { check: "AG_BLOQUEIO", severity: "critico", title: "Paciente marcado em horário bloqueado", action: "Remarque o paciente ou retire o bloqueio.", items: blocked },
    { check: "AG_INATIVO", severity: "critico", title: "Horário marcado com cadastro inativo", action: "Passe para outro profissional, sala ou serviço, ou cancele.", items: off },
    { check: "AG_REMARCAR", severity: "critico", title: "Paciente pediu para remarcar e ninguém respondeu", action: "Ofereça novo horário e marque como resolvido na tela Hoje.", items: replies.map((a) => ({ key: a.id, label: a.patient.name, detail: `horário atual: ${fmtDateTime(a.startsAt)}`, href: agendaHref(a.startsAt) })) },
    { check: "AG_REPETIDO", severity: "atencao", title: "Mesmo paciente marcado duas vezes", action: "Confirme se é proposital. Se não for, cancele um dos horários.", items: double },
    { check: "AG_SEM_CONFIRMAR", severity: "atencao", title: `Sem confirmação para ${day(next)}`, action: "Mande o lembrete em Agenda › Lembretes.", items: future.filter((a) => a.status === "AGENDADO" && spDateOf(a.startsAt) === next).map((a) => ({ ...item(a, a.professional.name), href: "/lembretes" })) },
    { check: "AG_VAGA", severity: "atencao", title: "Horário liberado com paciente na lista de espera", action: "Ofereça a vaga em Oportunidades.", items: slots.filter((s) => s.candidates.length).map((s) => ({ key: s.key, label: `${s.professionalName} · ${day(s.date)}`, detail: `${s.serviceName} · combina com ${s.candidates.map((c) => c.patientName).slice(0, 3).join(", ")}`, stamp: "", href: "/oportunidades#horarios" })) },
    { check: "AG_FALTA", severity: "aviso", title: "Falta sem reposição nos últimos 30 dias", action: "Ofereça um encaixe para repor a sessão.", items: absences.map((a) => ({ key: a.id, label: a.patient.name, detail: `${fmtDate(a.startsAt)} · ${a.professional.name}`, href: `/pacientes/${a.patientId}` })) },
  ];
}

/* ============================ Satisfação ============================ */

export const WAIT_LIMIT_MIN = 15;

async function satisfacao({ now, today }: Ctx): Promise<Group[]> {
  const [growth, op] = await Promise.all([getGrowthSettings(), getOperationSettings()]);
  const [messages, bad, waiting, started, recurrent, evals, gone, surveys, nps] = await Promise.all([
    db.inboundMessage.findMany({ where: { handledAt: null }, include: { patient: { select: { name: true } } }, orderBy: { receivedAt: "asc" } }),
    db.appointment.findMany({ where: { npsScore: { lte: 6 }, npsAt: { gte: startOf(addDays(today, -60)) } }, include: { patient: { select: { name: true } }, professional: { select: { name: true } } }, orderBy: { npsAt: "desc" } }),
    db.appointment.findMany({ where: { status: { in: [...OPEN] }, arrivedAt: { not: null }, startedAt: null, startsAt: { gte: startOf(today), lt: dayRangeSP(today).end } }, include: { patient: { select: { name: true } }, professional: { select: { name: true } } } }),
    db.appointment.findMany({ where: { arrivedAt: { not: null }, startedAt: { not: null }, startsAt: { gte: startOf(addDays(today, -30)) } }, select: { arrivedAt: true, startedAt: true, startsAt: true, professionalId: true, professional: { select: { name: true } } } }),
    db.appointment.groupBy({ by: ["patientId"], where: { status: "FALTOU", patient: { active: true }, startsAt: { gte: startOf(addDays(today, -op.absenceDays)) } }, _count: { _all: true } }),
    evaluationsWithoutTreatment(now),
    inactivePatients(growth.inactiveDays, now),
    surveyQueue(now),
    npsResults(90, now),
  ]);
  const often = recurrent.filter((r) => r._count._all >= op.absenceLimit);
  const names = new Map((await db.patient.findMany({ where: { id: { in: often.map((r) => r.patientId) } }, select: { id: true, name: true } })).map((p) => [p.id, p.name]));
  // Quem chega adiantado não está esperando: a espera conta a partir do horário marcado
  const since = (a: { arrivedAt: Date | null; startsAt: Date }) => (a.arrivedAt! > a.startsAt ? a.arrivedAt! : a.startsAt);
  const msg = (m: (typeof messages)[number]): Item => ({ key: m.id, label: m.patient?.name ?? m.from, detail: `${fmtDateTime(m.receivedAt)} · ${m.text.slice(0, 120)}`, href: "/mensagens" });
  const slow = groupBy(started, (a) => a.professionalId).flatMap((g): Item[] => {
    const late = g.filter((a) => mins(since(a), a.startedAt!) > WAIT_LIMIT_MIN);
    return late.length >= 3 && late.length / g.length >= 0.3
      ? [{ key: g[0].professionalId, label: g[0].professional.name, detail: `${late.length} de ${plural(g.length, "atendimento começou", "atendimentos começaram")} com mais de ${WAIT_LIMIT_MIN} min de espera em 30 dias`, stamp: "", href: "/agenda" }]
      : [];
  });
  const back = (r: (typeof gone)[number], href: string): Item => ({ key: r.patientId, label: r.patientName, detail: `${r.serviceName} com ${r.professionalName}, há ${r.days} dias`, stamp: r.lastDate, href });
  return [
    { check: "ST_URGENTE", severity: "critico", title: "Mensagem urgente sem resposta", action: "Ligue agora para o paciente ou responsável.", items: messages.filter((m) => m.urgent).map(msg) },
    { check: "ST_MENSAGEM", severity: "critico", title: "Paciente esperando resposta há mais de 2 horas", action: "Responda em Agenda › Mensagens automáticas.", items: messages.filter((m) => !m.urgent && now.getTime() - m.receivedAt.getTime() > 2 * HOUR).map(msg) },
    { check: "ST_ESPERANDO", severity: "critico", title: `Paciente na recepção há mais de ${WAIT_LIMIT_MIN} minutos`, action: "Avise o profissional e dê uma previsão ao paciente.", items: waiting.filter((a) => mins(since(a), now) > WAIT_LIMIT_MIN).map((a) => ({ key: a.id, label: a.patient.name, detail: `marcado ${fmtTime(a.startsAt)}, chegou ${fmtTime(a.arrivedAt!)} · ${a.professional.name}`, stamp: "", href: "/" })) },
    { check: "ST_NOTA_BAIXA", severity: "critico", once: true, title: "Nota de 0 a 6 sem retorno ao paciente", action: "Ligue, entenda o motivo e escreva aqui o que foi feito.", items: bad.map((a) => ({ key: a.id, label: `${a.patient.name} · nota ${a.npsScore}`, detail: `${fmtDate(a.npsAt!)} · ${a.professional.name}${a.npsComment ? ` · “${a.npsComment}”` : ""}`, stamp: String(a.npsScore), href: `/pacientes/${a.patientId}` })) },
    { check: "ST_ATRASO", severity: "atencao", title: "Profissional com atrasos frequentes", action: "Reveja a duração dos atendimentos ou deixe intervalo entre eles.", items: slow },
    { check: "ST_NPS", severity: "atencao", title: "Satisfação abaixo do esperado", action: "Leia os comentários em Oportunidades › Satisfação.", items: nps.nps != null && nps.count >= 5 && nps.nps < 50 ? [{ key: "geral", label: `NPS ${nps.nps} em 90 dias`, detail: `${nps.count} respostas · ${plural(nps.detractors, "detrator", "detratores")}`, stamp: String(nps.nps), href: "/oportunidades#satisfacao" }] : [] },
    { check: "ST_FALTAS", severity: "atencao", title: "Paciente faltando com frequência", action: "Converse antes que abandone: talvez outro dia ou horário resolva.", items: often.map((r) => ({ key: r.patientId, label: names.get(r.patientId) ?? "Paciente", detail: `${r._count._all} faltas em ${op.absenceDays} dias`, stamp: String(r._count._all), href: `/pacientes/${r.patientId}` })) },
    { check: "ST_AVALIOU", severity: "atencao", title: "Fez avaliação e não começou o tratamento", action: "Entre em contato pela tela Oportunidades.", items: evals.map((r) => back(r, "/oportunidades#avaliacoes")) },
    { check: "ST_SUMIU", severity: "aviso", title: `Paciente sem vir há mais de ${growth.inactiveDays} dias`, action: "Chame de volta pela tela Oportunidades.", items: gone.map((r) => back(r, "/oportunidades#retorno")) },
    { check: "ST_PESQUISA", severity: "aviso", title: "Pesquisa de satisfação não enviada", action: "Envie em Oportunidades. Sem resposta, reclamação não aparece.", items: surveys.map((s) => ({ key: s.appointmentId, label: s.patientName, detail: `${day(s.date)} · ${s.professionalName}`, href: "/oportunidades#pesquisa" })) },
  ];
}

/* ============================ Prontuário ============================ */

async function prontuario({ now, today }: Ctx): Promise<Group[]> {
  const old = new Date(now.getTime() - 48 * HOUR);
  const [missing, drafts] = await Promise.all([
    db.appointment.findMany({ where: { status: "REALIZADO", clinicalNote: null, startsAt: { gte: startOf(addDays(today, -60)), lt: old } }, select: { startsAt: true, professionalId: true, professional: { select: { name: true } } }, orderBy: { startsAt: "asc" } }),
    // Só a contagem: rascunho é visível apenas para o autor
    db.clinicalNote.findMany({ where: { signedAt: null, createdAt: { lt: old } }, select: { createdAt: true, professionalId: true, professional: { select: { name: true } } }, orderBy: { createdAt: "asc" } }),
  ]);
  const perPro = (rows: { at: Date; professionalId: string; name: string }[], what: (n: number) => string): Item[] =>
    groupBy(rows, (r) => r.professionalId).sort((a, b) => b.length - a.length).map((g) => ({ key: g[0].professionalId, label: g[0].name, detail: `${what(g.length)}, o mais antigo de ${fmtDate(g[0].at)}`, stamp: "", href: "/pacientes" }));
  return [
    { check: "PR_SEM_EVOLUCAO", severity: "atencao", title: "Profissional com atendimento sem evolução há mais de 2 dias", action: "Peça ao profissional: a lista aparece na tela Hoje dele. Convênio pode exigir a evolução.", items: perPro(missing.map((a) => ({ at: a.startsAt, professionalId: a.professionalId, name: a.professional.name })), (n) => plural(n, "atendimento", "atendimentos")) },
    { check: "PR_RASCUNHO", severity: "atencao", title: "Profissional com registro não assinado há mais de 2 dias", action: "Peça para revisar e assinar. Rascunho não vale como prontuário.", items: perPro(drafts.map((n) => ({ at: n.createdAt, professionalId: n.professionalId, name: n.professional.name })), (n) => plural(n, "rascunho", "rascunhos")) },
  ];
}

/* ============================ Cadastro e LGPD ============================ */

async function cadastro({ now, today }: Ctx): Promise<Group[]> {
  const patients = await db.patient.findMany({
    where: { active: true },
    select: {
      id: true, name: true, birthDate: true, consentLgpdAt: true, incomplete: true,
      contacts: { select: { kind: true, value: true } }, guardians: { select: { name: true, phone: true, isLegal: true } },
      appointments: { where: { status: { in: [...OPEN, "REALIZADO"] }, startsAt: { gte: startOf(addDays(today, -90)) } }, select: { startsAt: true, status: true }, orderBy: { startsAt: "asc" } },
    },
    orderBy: { name: "asc" },
  });
  // Só quem está em atendimento: ficha antiga importada não vira pendência
  const current = patients.filter((p) => p.appointments.length);
  const adultSince = `${Number(today.slice(0, 4)) - 18}${today.slice(4)}`;
  const item = (p: (typeof patients)[number], detail: string, href = `/pacientes/${p.id}/editar`): Item => ({ key: p.id, label: p.name, detail, stamp: "", href });
  const phones = (p: (typeof patients)[number]) => p.contacts.filter((c) => c.kind === "WHATSAPP" || c.kind === "TELEFONE").map((c) => c.value);
  // Mesmo nome e (mesmo nascimento ou mesmo telefone)
  const doubles = groupBy(patients, (p) => normalizeName(p.name)).filter((g) => g.length > 1).flatMap((g) => g.slice(1).flatMap((p, i) => {
    const twin = g.slice(0, i + 1).find((o) => (o.birthDate && p.birthDate && o.birthDate.getTime() === p.birthDate.getTime()) || phones(o).some((v) => phones(p).includes(v)));
    return twin ? [{ ...item(p, twin.birthDate ? `outra ficha com o mesmo nome, nascimento ${fmtDay(twin.birthDate)}` : "outra ficha com o mesmo nome e telefone", `/pacientes?q=${encodeURIComponent(p.name)}`), stamp: twin.id }] : [];
  }));
  return [
    { check: "CD_SEM_CONTATO", severity: "critico", title: "Paciente com horário marcado e sem telefone", action: "Peça um telefone: sem ele não há como confirmar nem avisar mudança.", items: current.filter((p) => p.appointments.some((a) => a.startsAt >= now && a.status !== "REALIZADO") && !pickWhatsApp(p.contacts, p.guardians)).map((p) => item(p, "sem telefone na ficha nem do responsável")) },
    { check: "CD_MENOR", severity: "critico", title: "Menor de idade sem responsável na ficha", action: "Cadastre o responsável legal: ele autoriza o tratamento e responde pelo pagamento.", items: current.filter((p) => p.birthDate && dateOnly(p.birthDate) > adultSince && !p.guardians.length).map((p) => item(p, `nascimento ${fmtDay(p.birthDate!)}`)) },
    { check: "CD_DUPLICADO", severity: "atencao", title: "Paciente que parece ter duas fichas", action: "Confira e inative a repetida: histórico e cobrança divididos geram erro.", items: doubles },
    { check: "CD_INCOMPLETO", severity: "atencao", title: "Cadastro incompleto de quem já está em atendimento", action: "Complete a ficha na próxima visita.", items: current.filter((p) => p.incomplete).map((p) => item(p, "cadastro iniciado no agendamento")) },
    { check: "CD_LGPD", severity: "aviso", title: "Sem consentimento da LGPD registrado", action: "Colha a assinatura do termo e marque na ficha.", items: current.filter((p) => !p.consentLgpdAt).map((p) => item(p, `atendido desde ${fmtDate(p.appointments[0].startsAt)}`)) },
  ];
}

/* ============================ Segurança e configuração ============================ */

async function seguranca({ now }: Ctx): Promise<Group[]> {
  const [users, services] = await Promise.all([
    db.user.findMany({ where: { active: true }, include: { professional: { select: { active: true } } }, orderBy: { name: "asc" } }),
    db.service.findMany({ where: { active: true, priceCents: { lte: 0 } }, orderBy: { name: "asc" } }),
  ]);
  const USERS = "/configuracoes?aba=usuarios";
  return [
    { check: "SG_DESLIGADO", severity: "critico", title: "Profissional inativo com acesso liberado", action: "Desative o usuário em Configurações.", items: users.filter((u) => u.professional && !u.professional.active).map((u) => ({ key: u.id, label: u.name, detail: u.email, href: USERS })) },
    { check: "SG_2FA", severity: "atencao", title: "Dono ou administrador sem verificação em duas etapas", action: "Cada pessoa ativa em Minha conta. Esses acessos veem todo o dinheiro da clínica.", items: users.filter((u) => (u.role === "PROPRIETARIO" || u.role === "ADMINISTRADOR") && !u.totpEnabledAt).map((u) => ({ key: u.id, label: u.name, detail: u.email, href: "/conta" })) },
    { check: "SG_SENHA", severity: "atencao", title: "Senha provisória há mais de 7 dias", action: "Peça para entrar e trocar a senha, ou desative o acesso.", items: users.filter((u) => u.mustChangePassword && now.getTime() - u.createdAt.getTime() > 7 * 24 * HOUR).map((u) => ({ key: u.id, label: u.name, detail: `criado em ${fmtDate(u.createdAt)}`, href: USERS })) },
    { check: "SG_SEM_PRECO", severity: "atencao", title: "Serviço ativo com preço zero", action: "Preencha o preço: o atendimento novo é marcado com esse valor.", items: services.map((s) => ({ key: s.id, label: s.name, detail: "preço em branco", href: "/configuracoes?aba=servicos" })) },
  ];
}

export const CHECKS: Record<AgentKey, (ctx: Ctx) => Promise<Group[]>> = { caixa, financeiro, repasses, convenios, pacotes, agenda, satisfacao, prontuario, cadastro, seguranca };
