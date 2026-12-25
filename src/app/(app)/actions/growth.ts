"use server";
/**
 * Oportunidades: lista de espera, contato ativo (retorno, pós-avaliação, aniversário)
 * e envio da pesquisa de satisfação. Tudo é manual: o sistema só organiza as filas e registra.
 */
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { requireUser } from "@/lib/auth";
import { setSetting, getGrowthSettings } from "@/lib/settings";
import { DEFAULT_WAITLIST_RULES, safeReviewUrl, type WaitlistRules } from "@/lib/growth";

const OUTREACH_KINDS = ["retorno", "pos_avaliacao", "aniversario"] as const;

/** Marca que a recepção falou com o paciente: ele some da fila por 30 dias. */
export async function markOutreach(form: FormData) {
  const user = await requireUser("growth:work");
  const id = String(form.get("id") ?? "");
  const kind = String(form.get("kind") ?? "");
  if (!OUTREACH_KINDS.includes(kind as (typeof OUTREACH_KINDS)[number])) return;
  const p = await db.patient.findUnique({ where: { id }, select: { id: true } });
  if (!p) return;
  await db.patient.update({ where: { id }, data: { outreachAt: new Date(), outreachKind: kind, outreachBy: user.name } });
  await audit(user.id, "contato_ativo", "Patient", id, { tipo: kind });
  revalidatePath("/oportunidades");
}

const WaitSchema = z.object({
  patientId: z.string().min(1),
  professionalId: z.string().optional().transform((v) => v || null),
  serviceId: z.string().optional().transform((v) => v || null),
  priority: z.coerce.number().int().min(0).max(2).default(0),
  notes: z.string().trim().max(300).optional().transform((v) => v || null),
});

/** Coloca o paciente na lista de espera (por profissional, dias e turnos). */
export async function addToWaitlist(form: FormData) {
  const user = await requireUser("growth:work");
  const parsed = WaitSchema.safeParse(Object.fromEntries([...form.entries()].filter(([, v]) => typeof v === "string")));
  if (!parsed.success) return;
  const periods = form.getAll("periods").map(String).filter((p) => ["MANHA", "TARDE", "NOITE"].includes(p));
  const weekdays = form.getAll("weekdays").map(Number).filter((d) => Number.isInteger(d) && d >= 1 && d <= 6);
  const p = await db.patient.findUnique({ where: { id: parsed.data.patientId }, select: { id: true } });
  if (!p) return;
  const entry = await db.waitlistEntry.create({ data: { ...parsed.data, periods, weekdays, createdBy: user.name } });
  await audit(user.id, "lista_espera_incluir", "WaitlistEntry", entry.id, { paciente: p.id, turnos: periods, dias: weekdays });
  revalidatePath(`/pacientes/${p.id}`);
  revalidatePath("/oportunidades");
}

/** Muda a situação na lista de espera: oferecido, encaixado, desistiu ou volta a aguardar. */
export async function updateWaitlist(form: FormData) {
  const user = await requireUser("growth:work");
  const id = String(form.get("id") ?? "");
  const action = String(form.get("acao") ?? "");
  const e = await db.waitlistEntry.findUnique({ where: { id } });
  if (!e) return;
  const now = new Date();
  const data =
    action === "oferecido" ? { offeredAt: now }
    : action === "encaixado" ? { status: "ENCAIXADO" as const, resolvedAt: now }
    : action === "desistiu" ? { status: "DESISTIU" as const, resolvedAt: now }
    : action === "reabrir" ? { status: "AGUARDANDO" as const, resolvedAt: null }
    : null;
  if (!data) return;
  await db.waitlistEntry.update({ where: { id }, data });
  await audit(user.id, `lista_espera_${action}`, "WaitlistEntry", id);
  revalidatePath("/oportunidades");
  revalidatePath(`/pacientes/${e.patientId}`);
}

/** Muda a prioridade de quem está na lista de espera. */
export async function setWaitlistPriority(form: FormData) {
  const user = await requireUser("growth:work");
  const id = String(form.get("id") ?? "");
  const priority = Number(form.get("priority"));
  if (![0, 1, 2].includes(priority)) return;
  const e = await db.waitlistEntry.findUnique({ where: { id }, select: { priority: true } });
  if (!e || e.priority === priority) return;
  await db.waitlistEntry.update({ where: { id }, data: { priority } });
  await audit(user.id, "lista_espera_prioridade", "WaitlistEntry", id, { prioridade: { de: e.priority, para: priority } });
  revalidatePath("/oportunidades");
}

/** Pontos de cada critério de prioridade da lista de espera. */
export async function saveWaitlistRules(_prev: { ok: boolean; message: string } | null, form: FormData) {
  const user = await requireUser("setup:write");
  const rules = {} as WaitlistRules;
  for (const k of Object.keys(DEFAULT_WAITLIST_RULES) as (keyof WaitlistRules)[]) {
    const raw = String(form.get(k) ?? "").trim();
    const n = Number(raw);
    if (!raw || !Number.isInteger(n) || n < 0 || n > 100) return { ok: false, message: "Use números inteiros de 0 a 100." };
    rules[k] = n;
  }
  await setSetting("espera.regras", JSON.stringify(rules));
  await audit(user.id, "editar", "Setting", "espera.regras", rules);
  revalidatePath("/oportunidades");
  return { ok: true, message: "Critérios salvos." };
}

/** Marca (ou desmarca) que a pesquisa de satisfação foi enviada para este atendimento. */
export async function markSurveySent(form: FormData) {
  const user = await requireUser("growth:work");
  const id = String(form.get("id") ?? "");
  const on = form.get("on") !== "0";
  const a = await db.appointment.findUnique({ where: { id }, select: { id: true, status: true } });
  if (!a || a.status !== "REALIZADO") return;
  await db.appointment.update({ where: { id }, data: { surveySentAt: on ? new Date() : null } });
  await audit(user.id, on ? "pesquisa_enviada" : "pesquisa_desmarcada", "Appointment", id);
  revalidatePath("/oportunidades");
}

export type GrowthState = { ok: boolean; message: string } | null;

/** Configurações do módulo: dias para inativo, link de avaliação no Google e origens dos pacientes. */
export async function saveGrowthSettings(_prev: GrowthState, form: FormData): Promise<GrowthState> {
  const admin = await requireUser("setup:write");
  const days = Number(form.get("diasInativo"));
  if (!Number.isInteger(days) || days < 15 || days > 730) return { ok: false, message: "Dias para inativo: de 15 a 730." };
  const url = String(form.get("googleUrl") ?? "").trim();
  if (url && !safeReviewUrl(url)) return { ok: false, message: "O link de avaliação precisa começar com https://" };
  const sources = String(form.get("origens") ?? "").trim();
  const before = await getGrowthSettings();
  await setSetting("crescimento.diasInativo", String(days));
  await setSetting("avaliacao.googleUrl", url);
  await setSetting("pacientes.origens", sources);
  await audit(admin.id, "editar", "Setting", "crescimento", {
    diasInativo: { de: before.inactiveDays, para: days },
    googleUrl: { de: before.reviewUrl, para: url || null },
    origens: { de: before.sources.join(" | "), para: sources.split(/\r?\n/).map((s) => s.trim()).filter(Boolean).join(" | ") },
  });
  revalidatePath("/configuracoes");
  revalidatePath("/oportunidades");
  return { ok: true, message: "Configurações salvas." };
}
