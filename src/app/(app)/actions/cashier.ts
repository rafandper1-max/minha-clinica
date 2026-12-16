"use server";
/**
 * Caixa da recepção: registra o que o paciente pagou no check-out, emite o recibo e fecha o caixa do dia.
 * O sistema só REGISTRA recebimentos; não cobra nem paga nada sozinho.
 */
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { appointmentScope, requireUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { brl, todaySP } from "@/lib/format";
import { parseMoney } from "@/lib/money";
import { cleanCpf, isValidCpf } from "@/lib/cpf";
import { spDateOf } from "@/lib/calendar";
import { PAY_METHODS, totalsByMethod } from "@/lib/cashier-rules";
import { cashierEntries } from "@/lib/cashier";

export type CashierState = { ok: boolean; message: string; receiptId?: string } | null;

const fields = (form: FormData) => Object.fromEntries([...form.entries()].map(([k, v]) => [k, typeof v === "string" ? v : ""]));

const Payer = {
  method: z.enum(PAY_METHODS, { message: "Escolha a forma de pagamento" }),
  payerName: z.string().trim().min(2, "Informe quem pagou"),
  payerCpf: z
    .string()
    .trim()
    .optional()
    .transform((v) => (v ? cleanCpf(v) : null))
    .refine((v) => v === null || isValidCpf(v), "CPF de quem pagou é inválido"),
};

function refresh() {
  revalidatePath("/caixa");
  revalidatePath("/");
  revalidatePath("/financeiro", "layout");
  revalidatePath("/painel");
}

async function isClosed(date: string) {
  return !!(await db.cashClosing.findUnique({ where: { date: new Date(date) } }));
}

const ReceiveSchema = z.object({ appointmentId: z.string().min(1), amount: z.string().transform(parseMoney).pipe(z.number({ message: "Valor inválido" }).positive("Informe o valor recebido")), ...Payer });

/** Recebe um atendimento particular avulso no check-out. */
export async function receiveAppointment(_prev: CashierState, form: FormData): Promise<CashierState> {
  const user = await requireUser("cashier:receive");
  const p = ReceiveSchema.safeParse(fields(form));
  if (!p.success) return { ok: false, message: p.error.issues[0]?.message ?? "Dados inválidos" };
  const d = p.data;
  const today = todaySP();
  if (await isClosed(today)) return { ok: false, message: "O caixa de hoje já foi fechado. Peça ao financeiro para reabrir." };
  const appt = await db.appointment.findFirst({ where: { id: d.appointmentId, ...appointmentScope(user) }, include: { patient: true, service: true } });
  if (!appt) return { ok: false, message: "Atendimento não encontrado" };
  const [, m, dd] = spDateOf(appt.startsAt).split("-");
  const e = await db.cashEntry.create({
    data: {
      type: "ENTRADA", category: "Atendimentos", status: "REALIZADO",
      description: `${appt.service.name} · ${appt.patient.name} · ${dd}/${m}`,
      amountCents: Math.round(d.amount * 100), dueDate: new Date(spDateOf(appt.startsAt)), paidAt: new Date(today),
      method: d.method, payerName: d.payerName, payerCpf: d.payerCpf,
      appointmentId: appt.id, patientId: appt.patientId, professionalId: appt.professionalId, createdById: user.id,
    },
  });
  await audit(user.id, "receber_atendimento", "CashEntry", e.id, { atendimento: appt.id, valor: e.amountCents, forma: d.method, recibo: e.receiptNo });
  refresh();
  redirect(`/caixa?recebido=${e.id}`);
}

const InstallmentSchema = z.object({ entryId: z.string().min(1), ...Payer });

/** Recebe uma parcela de pacote prevista no financeiro. */
export async function receiveInstallment(_prev: CashierState, form: FormData): Promise<CashierState> {
  const user = await requireUser("cashier:receive");
  const p = InstallmentSchema.safeParse(fields(form));
  if (!p.success) return { ok: false, message: p.error.issues[0]?.message ?? "Dados inválidos" };
  const d = p.data;
  const today = todaySP();
  if (await isClosed(today)) return { ok: false, message: "O caixa de hoje já foi fechado. Peça ao financeiro para reabrir." };
  const e = await db.cashEntry.findUnique({ where: { id: d.entryId } });
  if (!e || e.type !== "ENTRADA" || e.status !== "PREVISTO" || !e.packageId) return { ok: false, message: "Parcela não encontrada ou já recebida" };
  const u = await db.cashEntry.update({
    where: { id: e.id },
    data: { status: "REALIZADO", paidAt: new Date(today), method: d.method, payerName: d.payerName, payerCpf: d.payerCpf },
  });
  await audit(user.id, "receber_parcela", "CashEntry", e.id, { valor: e.amountCents, forma: d.method, recibo: u.receiptNo });
  refresh();
  redirect(`/caixa?recebido=${u.id}`);
}

/** Estorna um recebimento do caixa (erro de digitação, desistência). Só enquanto o caixa do dia está aberto. */
export async function reverseReceipt(form: FormData) {
  const user = await requireUser("cashier:receive");
  const id = String(form.get("id"));
  const e = await db.cashEntry.findUnique({ where: { id } });
  if (!e || e.status !== "REALIZADO" || !e.paidAt) return;
  const day = e.paidAt.toISOString().slice(0, 10);
  if (await isClosed(day)) return;
  if (day !== todaySP() && !can(user.role, "finance:write")) return;
  if (e.appointmentId) {
    await db.cashEntry.update({ where: { id }, data: { status: "CANCELADO" } });
  } else if (e.packageId) {
    await db.cashEntry.update({ where: { id }, data: { status: "PREVISTO", paidAt: null, payerName: null, payerCpf: null } });
  } else return;
  await audit(user.id, "estornar_recebimento", "CashEntry", id, { valor: e.amountCents, forma: e.method, recibo: e.receiptNo });
  refresh();
}

/** Fecha o caixa do dia: guarda os totais por forma e o dinheiro contado. Não movimenta dinheiro. */
export async function closeCashier(_prev: CashierState, form: FormData): Promise<CashierState> {
  const user = await requireUser("cashier:receive");
  const date = String(form.get("date") ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > todaySP()) return { ok: false, message: "Data inválida" };
  if (await isClosed(date)) return { ok: false, message: "Este caixa já está fechado." };
  const counted = String(form.get("counted") ?? "").trim();
  const countedCents = counted ? Math.round(parseMoney(counted) * 100) : null;
  if (countedCents !== null && (Number.isNaN(countedCents) || countedCents < 0)) return { ok: false, message: "Valor contado inválido" };
  const entries = await cashierEntries(date);
  const totals = totalsByMethod(entries);
  const notes = String(form.get("notes") ?? "").trim() || null;
  const c = await db.cashClosing.create({ data: { date: new Date(date), totals, countedCents, notes, closedById: user.id } });
  const cash = totals["Dinheiro"] ?? 0;
  await audit(user.id, "fechar_caixa", "CashClosing", c.id, { data: date, totais: totals, contado: countedCents });
  refresh();
  const diff = countedCents === null ? "" : countedCents === cash ? " Dinheiro conferido sem diferença." : ` Diferença no dinheiro: ${brl(countedCents - cash)}.`;
  return { ok: true, message: `Caixa fechado com ${entries.length} recebimento(s).${diff}` };
}

/** Reabre um caixa fechado (só quem lança no financeiro). */
export async function reopenCashier(form: FormData) {
  const user = await requireUser("finance:write");
  const date = String(form.get("date") ?? "");
  const c = await db.cashClosing.findUnique({ where: { date: new Date(date) } });
  if (!c) return;
  await db.cashClosing.delete({ where: { id: c.id } });
  await audit(user.id, "reabrir_caixa", "CashClosing", c.id, { data: date, totais: c.totals as object, contado: c.countedCents });
  refresh();
}
