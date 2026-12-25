import "server-only";
import { db } from "@/lib/db";
import type { WhatsAppMode } from "@/lib/whatsapp";
import { DEFAULT_INACTIVE_DAYS, parseSources, parseWaitlistRules, safeReviewUrl, type WaitlistRules } from "@/lib/growth";

/** Preferências da clínica guardadas no banco (editáveis em Configurações). */
export async function getSetting(key: string): Promise<string | null> {
  const s = await db.setting.findUnique({ where: { key } });
  return s?.value ?? null;
}

export async function setSetting(key: string, value: string): Promise<void> {
  await db.setting.upsert({ where: { key }, create: { key, value }, update: { value } });
}

export async function getWhatsAppMode(): Promise<WhatsAppMode> {
  return (await getSetting("whatsapp.modo")) === "web" ? "web" : "app";
}

/** Pontos de cada critério de prioridade da lista de espera. */
export async function getWaitlistRules(): Promise<WaitlistRules> {
  return parseWaitlistRules(await getSetting("espera.regras"));
}

export type GrowthSettings = { inactiveDays: number; reviewUrl: string | null; sources: string[] };

/** Preferências do módulo Oportunidades: dias para considerar inativo, link de avaliação no Google e origens. */
export async function getGrowthSettings(): Promise<GrowthSettings> {
  const rows = await db.setting.findMany({ where: { key: { in: ["crescimento.diasInativo", "avaliacao.googleUrl", "pacientes.origens"] } } });
  const get = (k: string) => rows.find((r) => r.key === k)?.value ?? null;
  const days = Number(get("crescimento.diasInativo"));
  return {
    inactiveDays: Number.isInteger(days) && days >= 15 && days <= 730 ? days : DEFAULT_INACTIVE_DAYS,
    reviewUrl: safeReviewUrl(get("avaliacao.googleUrl")),
    sources: parseSources(get("pacientes.origens")),
  };
}
