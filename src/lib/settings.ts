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

export type OperationSettings = {
  /** Pacote amarelo quando o saldo chega a este número; vermelho quando chega a este outro */
  yellowAt: number;
  redAt: number;
  /** Paciente com faltas recorrentes: a partir de quantas faltas, em quantos dias */
  absenceLimit: number;
  absenceDays: number;
  /** Registrar falta sozinho N horas depois do fim, se ninguém registrou a chegada (0 = só manual) */
  autoAbsenceHours: number;
};

export const DEFAULT_OPERATION: OperationSettings = { yellowAt: 2, redAt: 0, absenceLimit: 3, absenceDays: 90, autoAbsenceHours: 0 };

export const OPERATION_KEYS: Record<keyof OperationSettings, { key: string; min: number; max: number }> = {
  yellowAt: { key: "pacotes.alertaAmarelo", min: 1, max: 50 },
  redAt: { key: "pacotes.alertaVermelho", min: 0, max: 49 },
  absenceLimit: { key: "faltas.limite", min: 1, max: 20 },
  absenceDays: { key: "faltas.periodoDias", min: 7, max: 730 },
  autoAbsenceHours: { key: "faltas.automaticaHoras", min: 0, max: 72 },
};

/** Limites da operação diária (Configurações → Agenda e alertas). Valor ausente ou inválido usa o padrão. */
export async function getOperationSettings(): Promise<OperationSettings> {
  const rows = await db.setting.findMany({ where: { key: { in: Object.values(OPERATION_KEYS).map((k) => k.key) } } });
  const out = { ...DEFAULT_OPERATION };
  for (const [name, def] of Object.entries(OPERATION_KEYS) as [keyof OperationSettings, (typeof OPERATION_KEYS)["redAt"]][]) {
    const raw = rows.find((r) => r.key === def.key)?.value;
    const n = Number(raw);
    if (raw != null && raw !== "" && Number.isInteger(n) && n >= def.min && n <= def.max) out[name] = n;
  }
  return out;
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
