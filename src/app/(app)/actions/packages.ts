"use server";
/**
 * Pacotes e autorizações de sessões do paciente: quantas sessões foram liberadas, validade e valor.
 * Pacote particular com valor gera as parcelas a receber no financeiro (contas a receber previstas).
 */
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { audit, changes } from "@/lib/audit";
import { patientScope, requireUser } from "@/lib/auth";
import { addDays, brl } from "@/lib/format";
import { PACKAGE_APPTS, packageBalance } from "@/lib/packages";
import { addMonths, parseMoney, splitInstallments } from "@/lib/money";

export type PackageState = { ok: boolean; message: string } | null;

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida");
const optDate = z.string().optional().transform((v) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null));
const optText = z.string().trim().optional().transform((v) => (v ? v : null));

const OpenSchema = z.object({
  patientId: z.string().min(1),
  planId: optText,
  serviceId: z.string().min(1, "Escolha o serviço do pacote"),
  professionalId: optText,
  origin: z.enum(["PARTICULAR", "CONVENIO", "CORTESIA"]),
  insuranceId: optText,
  authorization: optText,
  sessionsTotal: z.coerce.number().int().min(1, "Informe quantas sessões foram liberadas").max(500),
  price: z.string().optional().transform((v) => parseMoney(v ?? "0")).pipe(z.number({ message: "Valor inválido" }).nonnegative("Valor inválido")),
  startsOn: date,
  expiresOn: optDate,
  noShowConsumes: z.string().optional().transform((v) => v === "on" || v === "1"),
  installments: z.coerce.number().int().min(1).max(24).default(1),
  firstDue: optDate,
  method: optText,
  notes: optText,
});

const fields = (form: FormData) => Object.fromEntries([...form.entries()].map(([k, v]) => [k, typeof v === "string" ? v : ""]));

function revalidate(patientId: string) {
  revalidatePath(`/pacientes/${patientId}`);
  revalidatePath("/agenda");
  revalidatePath("/financeiro");
}

export async function openPackage(_prev: PackageState, form: FormData): Promise<PackageState> {
  const user = await requireUser("packages:write");
  const parsed = OpenSchema.safeParse(fields(form));
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Dados inválidos" };
  const d = parsed.data;
  const patient = await db.patient.findFirst({ where: { id: d.patientId, ...patientScope(user) } });
  if (!patient) return { ok: false, message: "Paciente não encontrado." };
  if (d.origin === "CONVENIO" && !d.insuranceId) return { ok: false, message: "Escolha o convênio que autorizou as sessões." };
  const plan = d.planId ? await db.packagePlan.findUnique({ where: { id: d.planId } }) : null;
  const expiresOn = d.expiresOn ?? (plan?.validityDays ? addDays(d.startsOn, plan.validityDays) : null);
  if (expiresOn && expiresOn < d.startsOn) return { ok: false, message: "A validade não pode ser antes do início." };
  const priceCents = d.origin === "CORTESIA" ? 0 : Math.round(d.price * 100);

  const pkg = await db.$transaction(async (tx) => {
    const p = await tx.sessionPackage.create({
      data: {
        patientId: d.patientId, serviceId: d.serviceId, planId: plan?.id ?? null, professionalId: d.professionalId,
        origin: d.origin, insuranceId: d.origin === "CONVENIO" ? d.insuranceId : null, authorization: d.authorization,
        sessionsTotal: d.sessionsTotal, priceCents, startsOn: new Date(d.startsOn), expiresOn: expiresOn ? new Date(expiresOn) : null,
        noShowConsumes: d.noShowConsumes, notes: d.notes, createdById: user.id,
      },
      include: { service: true },
    });
    // Particular com valor: parcelas a receber no fluxo de caixa
    if (d.origin === "PARTICULAR" && priceCents > 0) {
      const parts = splitInstallments(priceCents, d.installments);
      const first = d.firstDue ?? d.startsOn;
      for (let i = 0; i < parts.length; i++) {
        await tx.cashEntry.create({
          data: {
            type: "ENTRADA", category: "Pacotes",
            description: `Pacote ${p.service.name} (${d.sessionsTotal} sessões) · ${patient.name}${parts.length > 1 ? ` · parcela ${i + 1}/${parts.length}` : ""}`,
            amountCents: parts[i], dueDate: new Date(addMonths(first, i)), method: d.method,
            patientId: patient.id, packageId: p.id, createdById: user.id,
          },
        });
      }
    }
    return p;
  });
  await audit(user.id, "abrir_pacote", "SessionPackage", pkg.id, {
    paciente: patient.id, servico: d.serviceId, sessoes: d.sessionsTotal, valor: priceCents, origem: d.origin, parcelas: d.installments,
  });
  revalidate(patient.id);
  const money = priceCents > 0 && d.origin === "PARTICULAR" ? ` ${brl(priceCents)} lançado(s) em contas a receber${d.installments > 1 ? ` em ${d.installments} parcelas` : ""}.` : "";
  return { ok: true, message: `Pacote aberto com ${d.sessionsTotal} sessões.${money}` };
}

const EditSchema = z.object({
  id: z.string().min(1),
  sessionsTotal: z.coerce.number().int().min(1).max(500),
  expiresOn: optDate,
  authorization: optText,
  noShowConsumes: z.string().optional().transform((v) => v === "on" || v === "1"),
  notes: optText,
});

/** Ajusta sessões liberadas (ex.: convênio autorizou mais), validade e observações. */
export async function editPackage(_prev: PackageState, form: FormData): Promise<PackageState> {
  const user = await requireUser("packages:write");
  const parsed = EditSchema.safeParse(fields(form));
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Dados inválidos" };
  const d = parsed.data;
  const before = await db.sessionPackage.findUnique({ where: { id: d.id }, include: PACKAGE_APPTS });
  if (!before || !(await db.patient.findFirst({ where: { id: before.patientId, ...patientScope(user) } }))) {
    return { ok: false, message: "Pacote não encontrado." };
  }
  const b = packageBalance(d.sessionsTotal, d.noShowConsumes, before.appointments);
  if (b.used + b.scheduled > d.sessionsTotal) {
    return { ok: false, message: `Já há ${b.used} sessão(ões) usada(s) e ${b.scheduled} agendada(s). O total não pode ser menor que ${b.used + b.scheduled}.` };
  }
  const data = {
    sessionsTotal: d.sessionsTotal, expiresOn: d.expiresOn ? new Date(d.expiresOn) : null,
    authorization: d.authorization, noShowConsumes: d.noShowConsumes, notes: d.notes,
  };
  await db.sessionPackage.update({ where: { id: d.id }, data });
  await audit(user.id, "editar", "SessionPackage", d.id, changes(before, data, ["sessionsTotal", "expiresOn", "authorization", "noShowConsumes", "notes"]));
  revalidate(before.patientId);
  return { ok: true, message: "Pacote atualizado." };
}

/** Cancela o pacote. Parcelas ainda não recebidas são canceladas; as recebidas ficam (devolução é lançada à parte). */
export async function cancelPackage(id: string): Promise<PackageState> {
  const user = await requireUser("packages:write");
  const pkg = await db.sessionPackage.findUnique({ where: { id }, include: PACKAGE_APPTS });
  if (!pkg || !(await db.patient.findFirst({ where: { id: pkg.patientId, ...patientScope(user) } }))) {
    return { ok: false, message: "Pacote não encontrado." };
  }
  if (pkg.status === "CANCELADO") return { ok: false, message: "Este pacote já está cancelado." };
  const b = packageBalance(pkg.sessionsTotal, pkg.noShowConsumes, pkg.appointments);
  if (b.scheduled > 0) return { ok: false, message: `O pacote tem ${b.scheduled} sessão(ões) agendada(s). Cancele ou remarque antes.` };
  const r = await db.$transaction(async (tx) => {
    await tx.sessionPackage.update({ where: { id }, data: { status: "CANCELADO" } });
    return tx.cashEntry.updateMany({ where: { packageId: id, status: "PREVISTO" }, data: { status: "CANCELADO" } });
  });
  await audit(user.id, "cancelar_pacote", "SessionPackage", id, { parcelasCanceladas: r.count, usadas: b.used });
  revalidate(pkg.patientId);
  return { ok: true, message: `Pacote cancelado.${r.count ? ` ${r.count} parcela(s) a receber cancelada(s).` : ""}` };
}

/** Fila de renovação: marca (ou desmarca) que o paciente já foi avisado de que o pacote está acabando. */
export async function markRenewalNotified(form: FormData) {
  const user = await requireUser("packages:write");
  const id = String(form.get("id"));
  const on = form.get("on") === "1";
  const pkg = await db.sessionPackage.findUnique({ where: { id } });
  if (!pkg) return;
  await db.sessionPackage.update({ where: { id }, data: on ? { renewalNotifiedAt: new Date(), renewalNotifiedBy: user.name } : { renewalNotifiedAt: null, renewalNotifiedBy: null } });
  await audit(user.id, on ? "renovacao_avisada" : "renovacao_desmarcada", "SessionPackage", id);
  revalidatePath("/renovacoes");
  revalidatePath("/");
}
