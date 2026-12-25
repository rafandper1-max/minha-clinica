import "server-only";
import { z } from "zod";
import { getSetting, setSetting } from "../settings";
import { DEFAULT_ASSISTANT, type AssistantSettings } from "./policy";

const KEY = "whatsapp.secretaria";
export const AssistantSchema = z.object({
  mode: z.enum(["desligada", "ligada"]),
  ai: z.boolean(),
  marcar: z.boolean(),
  remarcar: z.boolean(),
  serviceIds: z.array(z.string()).max(200),
  insuranceIds: z.array(z.string()).max(200),
  minLeadHours: z.number().int().min(1).max(168),
  maxDays: z.number().int().min(3).max(60),
});

/** Configuração ilegível conta como desligada: na dúvida, quem responde é a recepção. */
export async function getAssistantSettings(): Promise<AssistantSettings> {
  const raw = await getSetting(KEY);
  if (!raw) return DEFAULT_ASSISTANT;
  try {
    return AssistantSchema.parse(JSON.parse(raw));
  } catch {
    return DEFAULT_ASSISTANT;
  }
}
export const saveAssistantSettings = (s: AssistantSettings) => setSetting(KEY, JSON.stringify(s));
