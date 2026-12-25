import "server-only";
import { z } from "zod";
import { getSetting, setSetting } from "../settings";
import { DEFAULT_AUTO, type AutoSettings } from "./policy";

const KEY = "whatsapp.automatico";
export const AutoSchema = z.object({
  mode: z.enum(["desligado", "teste", "ligado"]),
  h48: z.boolean(),
  h24: z.boolean(),
  dia: z.boolean(),
  chegada: z.boolean(),
  startMin: z.number().int().min(0).max(1439),
  endMin: z.number().int().min(1).max(1440),
}).refine((s) => s.endMin - s.startMin >= 60, "A janela de envio precisa ter pelo menos 1 hora.");

/** Configuração ilegível conta como desligada: na dúvida, nada é enviado. */
export async function getAutoSettings(): Promise<AutoSettings> {
  const raw = await getSetting(KEY);
  if (!raw) return DEFAULT_AUTO;
  try {
    return AutoSchema.parse(JSON.parse(raw));
  } catch {
    return DEFAULT_AUTO;
  }
}

export const saveAutoSettings = (s: AutoSettings) => setSetting(KEY, JSON.stringify(s));
