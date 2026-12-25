"use server";
/**
 * Convênios: conferência antiglosa, lotes de faturamento, recebimentos e glosas.
 * O sistema confere e registra; o envio ao convênio e o dinheiro são sempre informados por uma pessoa.
 */
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { requireUser } from "@/lib/auth";
import { DEADLINE_CODE } from "@/lib/antiglosa";
import {
  BillingError, billableRows, cancelBatch, createBatch, registerReceipt, removeClaim, reverseReceipt, sendBatch, updateGlosa, type ReceiptItem,
} from "@/lib/billing";
import { brl, fmtDay } from "@/lib/format";
import { parseMoney } from "@/lib/money";
import { can } from "@/lib/permissions";

export type BillingState = { ok: boolean; message: string; batchId?: string } | null;

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida");
const optDate = z.string().optional().transform((v) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null));
const optText = z.string().trim().max(500, "Texto muito longo").optional().transform((v) => (v ? v : null));
const cents = z.string().optional().transform((v) => Math.round(parseMoney(v ?? "") * 100)).pipe(z.number({ message: "Valor inválido" }).int().min(0, "Valor inválido").max(100_000_000, "Valor muito alto"));
const fields = (form: FormData) => Object.fromEntries([...form.entries()].map(([k, v]) => [k, typeof v === "string" ? v : ""]));

function refresh() {
  revalidatePath("/financeiro", "layout");
}

/** Erros previstos viram mensagem na tela; os demais seguem para a página de erro. */
async function guard(run: () => Promise<{ message: string; batchId?: string }>): Promise<BillingState> {
  try {
    const r = await run();
    refresh();
    return { ok: true, ...r };
  } catch (e) {
    if (e instanceof BillingError) return { ok: false, message: e.message };
    throw e;
  }
}

/* ============================ Conferência antiglosa ============================ */

const CheckSchema = z.object({
  id: z.string().min(1),
  guideNumber: optText,
  authorizationNumber: optText,
  authorizedOn: optDate,
  authorizedUntil: optDate,
  billed: cents,
  reviewNote: optText,
});

export async function saveBillingCheck(_prev: BillingState, form: FormData): Promise<BillingState> {
  const user = await requireUser("finance:write");
  const parsed = CheckSchema.safeParse(fields(form));
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Dados inválidos" };
  const d = parsed.data;
  const applyAll = form.get("applyAll") === "on";
  const confirm = form.get("confirm") === "on";
  const shown = form.getAll("codes").map(String);
  if (d.authorizedOn && d.authorizedUntil && d.authorizedUntil < d.authorizedOn) return { ok: false, message: "A validade da autorização termina antes de começar." };
  if (confirm && !d.reviewNote) return { ok: false, message: "Escreva o que foi conferido para liberar a pendência." };

  return guard(async () => {
    const [row] = await billableRows({ ids: [d.id] });
    if (!row) throw new BillingError("Este atendimento já está em um lote ou não é mais faturável. Atualize a página.");
    const documents = form.getAll("documents").map(String).filter((x) => row.requiredDocuments.includes(x));
    // Igual ao que está na autorização da ficha = continua valendo a ficha (e as mudanças dela)
    const own = <T,>(v: T, inherited: T) => (v === inherited ? null : v);
    const day = (v: string | null) => (v ? new Date(v) : null);
    const shared = {
      guideNumber: own(d.guideNumber, row.inherited.number),
      authorizationNumber: own(d.authorizationNumber, row.inherited.number),
      authorizedOn: day(own(d.authorizedOn, row.inherited.from)),
      authorizedUntil: day(own(d.authorizedUntil, row.inherited.until)),
      documents,
    };
    const billedCents = d.billed === row.scheduledCents ? null : d.billed;
    await db.billingCheck.upsert({ where: { appointmentId: d.id }, create: { appointmentId: d.id, ...shared, billedCents }, update: { ...shared, billedCents } });

    let others = 0;
    if (applyAll) {
      const same = (await billableRows({ insuranceId: row.insuranceId })).filter((r) => r.patientId === row.patientId && r.service === row.service && r.id !== row.id && r.inherited.number === row.inherited.number);
      // A guia pode ser uma por sessão: só a autorização e os documentos se repetem
      const { guideNumber: _guide, ...repeat } = shared;
      void _guide;
      for (const o of same) await db.billingCheck.upsert({ where: { appointmentId: o.id }, create: { appointmentId: o.id, ...repeat }, update: repeat });
      others = same.length;
    }

    if (confirm) {
      const [now] = await billableRows({ ids: [d.id] });
      // Só libera o que a pessoa viu na tela; pendência nova aparece para nova conferência
      const release = now.issues.filter((i) => shown.includes(i.code) && (i.level === "amarelo" || (i.code === DEADLINE_CODE && can(user.role, "payouts:approve")))).map((i) => i.code);
      await db.billingCheck.update({ where: { appointmentId: d.id }, data: { reviewedCodes: release, reviewNote: d.reviewNote, reviewedByName: user.name, reviewedAt: new Date() } });
    }
    const [after] = await billableRows({ ids: [d.id] });
    await audit(user.id, "conferir_faturamento", "BillingCheck", d.id, {
      guia: d.guideNumber, autorizacao: d.authorizationNumber, documentos: documents.join("; "), valor: d.billed, situacao: after.light, outrosAtendimentos: others,
      ...(confirm ? { motivo: d.reviewNote, conferido: after.issues.filter((i) => i.reviewed && i.level !== "aviso").map((i) => i.code).join("; ") } : {}),
    });
    const open = after.issues.filter((i) => !i.reviewed);
    const extra = others ? ` Autorização e documentos aplicados a mais ${others} atendimento(s).` : "";
    return { message: (open.length ? `Salvo. Ainda falta: ${open.map((i) => i.message).join("; ")}.` : "Salvo: pronto para faturar.") + extra };
  });
}

/** Passa a faturar pelo valor da tabela os atendimentos que foram agendados com outro valor. */
export async function applyTablePrice(ids: string[]): Promise<BillingState> {
  const user = await requireUser("finance:write");
  return guard(async () => {
    const rows = (await billableRows({ ids })).filter((r) => r.contractedCents != null && r.contractedCents !== r.billedCents);
    for (const r of rows) {
      const billedCents = r.contractedCents === r.scheduledCents ? null : r.contractedCents;
      await db.billingCheck.upsert({ where: { appointmentId: r.id }, create: { appointmentId: r.id, billedCents }, update: { billedCents } });
      await audit(user.id, "valor_da_tabela", "BillingCheck", r.id, { valor: { de: r.billedCents, para: r.contractedCents } });
    }
    return { message: `${rows.length} atendimento(s) agora com o valor da tabela.` };
  });
}

/* ============================ Lotes ============================ */

export async function mountBatch(insuranceId: string, appointmentIds: string[]): Promise<BillingState> {
  const user = await requireUser("finance:write");
  return guard(async () => {
    const b = await createBatch({ insuranceId, appointmentIds, by: user.name });
    await audit(user.id, "montar_lote", "InsuranceBatch", b.id, { lote: b.number, convenio: b.insurance.name, atendimentos: b.claims.length, valor: b.claims.reduce((s, c) => s + c.billedCents, 0) });
    return { message: `Lote ${b.number} montado com ${b.claims.length} atendimento(s).`, batchId: b.id };
  });
}

const SendSchema = z.object({ batchId: z.string().min(1), sentAt: date, dueDate: optDate, protocol: optText });

export async function markBatchSent(_prev: BillingState, form: FormData): Promise<BillingState> {
  const user = await requireUser("finance:write");
  const parsed = SendSchema.safeParse(fields(form));
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Dados inválidos" };
  return guard(async () => {
    const r = await sendBatch({ ...parsed.data, userId: user.id });
    await audit(user.id, "enviar_lote", "InsuranceBatch", parsed.data.batchId, { lote: r.number, valor: r.totalCents, protocolo: parsed.data.protocol, enviado: parsed.data.sentAt, previsao: r.dueDate });
    return { message: `Envio registrado. ${brl(r.totalCents)} a receber até ${fmtDay(new Date(r.dueDate))}.` };
  });
}

export async function dropClaim(claimId: string): Promise<BillingState> {
  const user = await requireUser("finance:write");
  return guard(async () => {
    const c = await removeClaim(claimId);
    await audit(user.id, "retirar_do_lote", "InsuranceClaim", claimId, { lote: c.batch.number, atendimento: c.appointmentId });
    return { message: "Atendimento retirado do lote. Ele voltou para A faturar." };
  });
}

export async function undoBatch(batchId: string): Promise<BillingState> {
  const user = await requireUser("finance:write");
  return guard(async () => {
    const b = await cancelBatch(batchId, user.id);
    await audit(user.id, "cancelar_lote", "InsuranceBatch", batchId, { lote: b.number, status: { de: b.status, para: "CANCELADO" } });
    return { message: "Lote cancelado. Os atendimentos voltaram para A faturar." };
  });
}

/* ============================ Recebimentos e glosas ============================ */

const ReceiptSchema = z.object({ batchId: z.string().min(1), receivedAt: date, method: optText, reference: optText });

export async function saveReceipt(_prev: BillingState, form: FormData): Promise<BillingState> {
  const user = await requireUser("finance:write");
  const raw = fields(form);
  const parsed = ReceiptSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Dados inválidos" };
  const items: ReceiptItem[] = [];
  for (const claimId of form.getAll("claimId").map(String)) {
    const paid = cents.safeParse(raw[`paid_${claimId}`]);
    const glosa = cents.safeParse(raw[`glosa_${claimId}`]);
    if (!paid.success || !glosa.success) return { ok: false, message: "Há um valor inválido na lista." };
    if (paid.data || glosa.data) items.push({ claimId, paidCents: paid.data, glosaCents: glosa.data, glosaReason: raw[`reason_${claimId}`] || null });
  }
  return guard(async () => {
    const r = await registerReceipt({ ...parsed.data, items, userId: user.id, by: user.name });
    await audit(user.id, "receber_convenio", "InsuranceBatch", parsed.data.batchId, { lote: r.number, valor: r.totalCents, glosa: r.glosaCents, data: parsed.data.receivedAt, atendimentos: items.length });
    return { message: `${brl(r.totalCents)} recebido(s)${r.glosaCents ? ` e ${brl(r.glosaCents)} de glosa` : ""}.` };
  });
}

export async function undoReceipt(receiptId: string): Promise<BillingState> {
  const user = await requireUser("finance:write");
  return guard(async () => {
    const r = await reverseReceipt(receiptId, user.name, user.id);
    await audit(user.id, "estornar_convenio", "InsuranceBatch", r.batchId, { valor: r.totalCents, recebimento: r.id });
    return { message: "Recebimento estornado. O valor saiu do caixa e voltou a ficar em aberto; confira as glosas." };
  });
}

const GlosaSchema = z.object({ claimId: z.string().min(1), amount: cents, reason: optText, status: z.enum(["IDENTIFICADA", "EM_RECURSO", "ACEITA"]), note: optText });

export async function saveGlosa(_prev: BillingState, form: FormData): Promise<BillingState> {
  const user = await requireUser("finance:write");
  const parsed = GlosaSchema.safeParse(fields(form));
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Dados inválidos" };
  const d = parsed.data;
  return guard(async () => {
    const c = await updateGlosa({ claimId: d.claimId, openCents: d.amount, reason: d.reason, status: d.status, note: d.note, userId: user.id });
    await audit(user.id, "tratar_glosa", "InsuranceClaim", d.claimId, { lote: c.batch.number, valor: d.amount, motivo: d.reason, status: { de: c.glosaStatus, para: d.amount ? d.status : null }, observacao: d.note });
    return { message: d.amount ? "Glosa atualizada." : "Glosa retirada." };
  });
}
