import "server-only";
import { db } from "@/lib/db";
import type { WhatsAppMode } from "@/lib/whatsapp";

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
