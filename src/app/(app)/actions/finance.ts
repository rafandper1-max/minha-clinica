"use server";
/**
 * Financeiro: lançamentos (contas a receber/pagar), horas avulsas e fechamentos de pagamento de profissionais.
 * Regra da clínica: nenhum pagamento a profissional é registrado sem a aprovação do proprietário.
 */
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { requireUser } from "@/lib/auth";
import { brl, fmtDay, todaySP } from "@/lib/format";
import { addMonths, parseMoney } from "@/lib/money";
import { PAYOUT_CATEGORY, pendingPay } from "@/lib/finance";
import { fmtHours } from "@/lib/payroll";

export type FinanceState = { ok: boolean; message: string } | null;

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida");
const optDate = z.string().optional().transform((v) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null));
const optText = z.string().trim().optional().transform((v) => (v ? v : null));
const money = (msg: string) => z.string().transform(parseMoney).pipe(z.number({ message: msg }).positive(msg));
const fields = (form: FormData) => Object.fromEntries([...form.entries()].map(([k, v]) => [k, typeof v === "string" ? v : ""]));

function refresh() {
  revalidatePath("/financeiro", "layout");
}

/* ============================ Lançamentos ============================ */

const EntrySchema = z.object({
  type: z.enum(["ENTRADA", "SAIDA"]),
  category: z.string().trim().min(2, "Escolha a categoria"),
  description: z.string().trim().min(2, "Descreva o lançamento"),
  amount: money("Informe o valor"),
  dueDate: date,
  paid: z.string().optional().transform((v) => v === "on"),
  paidAt: optDate,
  method: optText,
  repeat: z.coerce.number().int().min(1).max(36).default(1),
});

export async function saveCashEntry(_prev: FinanceState, form: FormData): Promise<FinanceState> {
  const user = await requireUser("finance:write");
  const parsed = EntrySchema.safeParse(fields(form));
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Dados inválidos" };
  const d = parsed.data;
  if (d.category === PAYOUT_CATEGORY) return { ok: false, message: "Pagamento de profissional é lançado pelo fechamento, na aba Profissionais." };
  const amountCents = Math.round(d.amount * 100);
  const ids: string[] = [];
  for (let i = 0; i < d.repeat; i++) {
    const paidNow = d.paid && i === 0;
    const e = await db.cashEntry.create({
      data: {
        type: d.type, category: d.category, amountCents, method: d.method, createdById: user.id,
        description: d.repeat > 1 ? `${d.description} (${i + 1}/${d.repeat})` : d.description,
        dueDate: new Date(addMonths(d.dueDate, i)),
        status: paidNow ? "REALIZADO" : "PREVISTO",
        paidAt: paidNow ? new Date(d.paidAt ?? d.dueDate) : null,
      },
    });
    ids.push(e.id);
  }
  await audit(user.id, "lancar", "CashEntry", ids[0], { ids, tipo: d.type, categoria: d.category, valor: amountCents, meses: d.repeat });
  refresh();
  return { ok: true, message: d.repeat > 1 ? `${d.repeat} lançamentos mensais criados.` : "Lançamento criado." };
}

export async function settleCashEntry(_prev: FinanceState, form: FormData): Promise<FinanceState> {
  const user = await requireUser("finance:write");
  const id = String(form.get("id") ?? "");
  const paidAt = String(form.get("paidAt") ?? "") || todaySP();
  const method = String(form.get("method") ?? "").trim() || null;
  const e = await db.cashEntry.findUnique({ where: { id } });
  if (!e) return { ok: false, message: "Lançamento não encontrado." };
  if (e.payoutId) return { ok: false, message: "Pagamento de profissional: registre pelo fechamento (precisa da aprovação do proprietário)." };
  if (e.batchId) return { ok: false, message: "Recebimento de convênio: registre pelo lote, em Financeiro › Convênios, para conferir cada atendimento." };
  if (e.status !== "PREVISTO") return { ok: false, message: "Este lançamento não está em aberto." };
  await db.cashEntry.update({ where: { id }, data: { status: "REALIZADO", paidAt: new Date(paidAt), method: method ?? e.method } });
  await audit(user.id, e.type === "ENTRADA" ? "receber" : "pagar", "CashEntry", id, { valor: e.amountCents, data: paidAt });
  refresh();
  return { ok: true, message: e.type === "ENTRADA" ? "Recebimento registrado." : "Pagamento registrado." };
}

export async function cancelCashEntry(id: string): Promise<FinanceState> {
  const user = await requireUser("finance:write");
  const e = await db.cashEntry.findUnique({ where: { id } });
  if (!e) return { ok: false, message: "Lançamento não encontrado." };
  if (e.payoutId) return { ok: false, message: "Este lançamento vem de um fechamento de profissional: cancele o fechamento." };
  if (e.batchId) return { ok: false, message: "Este lançamento vem de um lote de convênio: estorne ou cancele pelo lote." };
  if (e.status === "CANCELADO") return { ok: false, message: "Já está cancelado." };
  await db.cashEntry.update({ where: { id }, data: { status: "CANCELADO" } });
  await audit(user.id, "cancelar", "CashEntry", id, { status: { de: e.status, para: "CANCELADO" }, valor: e.amountCents });
  refresh();
  return { ok: true, message: "Lançamento cancelado." };
}

/* ============================ Horas avulsas ============================ */

const WorkSchema = z.object({
  professionalId: z.string().min(1, "Escolha o profissional"),
  date,
  hours: z.string().regex(/^\d{1,2}(:\d{2})?$/, "Informe as horas como 2 ou 1:30"),
  description: z.string().trim().min(3, "Descreva (ex.: reunião de equipe)"),
});

export async function addWorkLog(_prev: FinanceState, form: FormData): Promise<FinanceState> {
  const user = await requireUser("finance:write");
  const parsed = WorkSchema.safeParse(fields(form));
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Dados inválidos" };
  const d = parsed.data;
  const [h, m = "0"] = d.hours.split(":");
  const minutes = Number(h) * 60 + Number(m);
  if (minutes <= 0 || minutes > 24 * 60) return { ok: false, message: "Horas inválidas." };
  const pro = await db.professional.findUnique({ where: { id: d.professionalId } });
  if (!pro) return { ok: false, message: "Profissional não encontrado." };
  if (pro.payModel !== "POR_HORA") return { ok: false, message: `${pro.name} não recebe por hora; horas avulsas não entram no pagamento.` };
  const w = await db.workLog.create({ data: { professionalId: d.professionalId, date: new Date(d.date), minutes, description: d.description, createdById: user.id } });
  await audit(user.id, "lancar_horas", "WorkLog", w.id, { profissional: pro.id, minutos: minutes, data: d.date });
  refresh();
  return { ok: true, message: `${fmtHours(minutes)} lançada(s) para ${pro.name}.` };
}

export async function removeWorkLog(id: string): Promise<FinanceState> {
  const user = await requireUser("finance:write");
  const w = await db.workLog.findUnique({ where: { id } });
  if (!w) return { ok: false, message: "Lançamento de horas não encontrado." };
  if (w.payoutId) return { ok: false, message: "Estas horas já estão num fechamento. Cancele o fechamento antes." };
  await db.workLog.delete({ where: { id } });
  await audit(user.id, "remover_horas", "WorkLog", id, { minutos: w.minutes, data: w.date.toISOString().slice(0, 10) });
  refresh();
  return { ok: true, message: "Horas removidas." };
}

/* ============================ Fechamentos (pagamento de profissionais) ============================ */

const PayoutSchema = z.object({
  professionalId: z.string().min(1),
  periodStart: date,
  periodEnd: date,
  dueDate: date,
  // Ajuste opcional: positivo (bônus, reembolso) ou negativo (adiantamento, desconto)
  adjustment: z.string().optional().transform((v) => {
    const t = (v ?? "").trim();
    return t.startsWith("-") ? -parseMoney(t.slice(1)) : parseMoney(t);
  }).pipe(z.number({ message: "Ajuste inválido" })),
  notes: optText,
});

/** Fecha o período: congela o valor, vincula os atendimentos e lança a saída prevista no fluxo de caixa. */
export async function createPayout(_prev: FinanceState, form: FormData): Promise<FinanceState> {
  const user = await requireUser("finance:write");
  const parsed = PayoutSchema.safeParse(fields(form));
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Dados inválidos" };
  const d = parsed.data;
  if (d.periodEnd < d.periodStart) return { ok: false, message: "O fim do período é antes do início." };
  const pro = await db.professional.findUnique({ where: { id: d.professionalId } });
  if (!pro) return { ok: false, message: "Profissional não encontrado." };
  if (pro.payModel === "NENHUM") return { ok: false, message: `${pro.name} está sem forma de remuneração. Configure em Configurações › Profissionais.` };
  const [calc] = await pendingPay({ from: d.periodStart, until: d.periodEnd, professionalId: pro.id });
  const adjustmentCents = Math.round(d.adjustment * 100);
  if (!calc && adjustmentCents === 0) return { ok: false, message: "Nada a pagar neste período (nenhum atendimento realizado ainda não fechado)." };
  const gross = calc?.grossCents ?? 0;
  const total = gross + adjustmentCents;
  if (total <= 0) return { ok: false, message: "O total do fechamento precisa ser maior que zero." };

  const payout = await db.$transaction(async (tx) => {
    const p = await tx.professionalPayout.create({
      data: {
        professionalId: pro.id, periodStart: new Date(d.periodStart), periodEnd: new Date(d.periodEnd),
        payModel: pro.payModel, rateCents: pro.payRateCents, percent: pro.payPercent,
        appointmentCount: calc?.appointmentCount ?? 0, minutes: calc?.minutes ?? 0, grossCents: gross,
        adjustmentCents, totalCents: total, dueDate: new Date(d.dueDate), notes: d.notes, createdById: user.id,
      },
    });
    // Só vincula o que ainda está livre: dois fechamentos ao mesmo tempo não pagam a mesma sessão
    const linked = await tx.appointment.updateMany({ where: { id: { in: calc?.apptIds ?? [] }, payoutId: null }, data: { payoutId: p.id } });
    if (linked.count !== (calc?.apptIds.length ?? 0)) throw new Error("Atendimentos mudaram durante o fechamento. Tente de novo.");
    await tx.workLog.updateMany({ where: { id: { in: calc?.workIds ?? [] }, payoutId: null }, data: { payoutId: p.id } });
    await tx.cashEntry.create({
      data: {
        type: "SAIDA", category: PAYOUT_CATEGORY, amountCents: total, dueDate: new Date(d.dueDate),
        description: `${pro.name} · ${fmtDay(new Date(d.periodStart))} a ${fmtDay(new Date(d.periodEnd))}`,
        professionalId: pro.id, payoutId: p.id, createdById: user.id,
      },
    });
    return p;
  });
  await audit(user.id, "gerar_fechamento", "ProfessionalPayout", payout.id, {
    profissional: pro.id, periodo: `${d.periodStart}..${d.periodEnd}`, atendimentos: payout.appointmentCount, minutos: payout.minutes, total,
  });
  refresh();
  return { ok: true, message: `Fechamento de ${pro.name}: ${brl(total)} previsto para ${fmtDay(new Date(d.dueDate))}. Aguarda aprovação do proprietário.` };
}

export async function approvePayout(id: string): Promise<FinanceState> {
  const user = await requireUser("payouts:approve");
  const p = await db.professionalPayout.findUnique({ where: { id } });
  if (!p) return { ok: false, message: "Fechamento não encontrado." };
  if (p.status !== "PREVISTO") return { ok: false, message: "Só fechamentos aguardando aprovação podem ser aprovados." };
  await db.professionalPayout.update({ where: { id }, data: { status: "APROVADO", approvedById: user.id, approvedAt: new Date() } });
  await audit(user.id, "aprovar_fechamento", "ProfessionalPayout", id, { total: p.totalCents });
  refresh();
  return { ok: true, message: `Pagamento de ${brl(p.totalCents)} aprovado. O financeiro já pode pagar.` };
}

export async function payPayout(_prev: FinanceState, form: FormData): Promise<FinanceState> {
  const user = await requireUser("finance:write");
  const id = String(form.get("id") ?? "");
  const paidAt = String(form.get("paidAt") ?? "") || todaySP();
  const method = String(form.get("method") ?? "").trim() || null;
  const p = await db.professionalPayout.findUnique({ where: { id } });
  if (!p) return { ok: false, message: "Fechamento não encontrado." };
  if (p.status !== "APROVADO") return { ok: false, message: "Este pagamento ainda não foi aprovado pelo proprietário." };
  await db.$transaction([
    db.professionalPayout.update({ where: { id }, data: { status: "PAGO", paidById: user.id, paidAt: new Date(paidAt) } }),
    db.cashEntry.update({ where: { payoutId: id }, data: { status: "REALIZADO", paidAt: new Date(paidAt), method } }),
  ]);
  await audit(user.id, "pagar_fechamento", "ProfessionalPayout", id, { total: p.totalCents, data: paidAt, forma: method });
  refresh();
  return { ok: true, message: `Pagamento de ${brl(p.totalCents)} registrado.` };
}

export async function cancelPayout(id: string): Promise<FinanceState> {
  const user = await requireUser("finance:write");
  const p = await db.professionalPayout.findUnique({ where: { id } });
  if (!p) return { ok: false, message: "Fechamento não encontrado." };
  if (p.status === "PAGO") return { ok: false, message: "Fechamento já pago não pode ser cancelado." };
  if (p.status === "CANCELADO") return { ok: false, message: "Já está cancelado." };
  await db.$transaction([
    db.appointment.updateMany({ where: { payoutId: id }, data: { payoutId: null } }),
    db.workLog.updateMany({ where: { payoutId: id }, data: { payoutId: null } }),
    db.cashEntry.updateMany({ where: { payoutId: id }, data: { status: "CANCELADO" } }),
    db.professionalPayout.update({ where: { id }, data: { status: "CANCELADO" } }),
  ]);
  await audit(user.id, "cancelar_fechamento", "ProfessionalPayout", id, { total: p.totalCents });
  refresh();
  return { ok: true, message: "Fechamento cancelado. Os atendimentos voltaram para a apuração." };
}
