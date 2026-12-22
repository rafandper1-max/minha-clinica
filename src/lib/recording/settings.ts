import "server-only";
import { z } from "zod";
import { getSetting, setSetting } from "../settings";
import { DEFAULT_RECORDING, type RecordingSettings } from "./policy";

const KEY = "gravacao.ia";
export const RecordingSchema = z.object({
  mode: z.enum(["desligado", "teste", "ligado"]),
  fono: z.boolean(),
  psico: z.boolean(),
  monthlyMinutes: z.number().int().min(1).max(100000),
  termApproved: z.boolean(),
  term: z.string().trim().min(200).max(20000),
  termVersion: z.number().int().min(1),
});

/** Configuração ilegível conta como desligada: na dúvida, nada é gravado. */
export async function getRecordingSettings(): Promise<RecordingSettings> {
  const raw = await getSetting(KEY);
  if (!raw) return DEFAULT_RECORDING;
  try {
    return RecordingSchema.parse(JSON.parse(raw));
  } catch {
    return DEFAULT_RECORDING;
  }
}
export const saveRecordingSettings = (s: RecordingSettings) => setSetting(KEY, JSON.stringify(s));

/** Variáveis do servidor que faltam para ligar. Os nomes não começam com AWS_ porque a Vercel reserva esse prefixo. */
export function missingRecordingConfig(): string[] {
  return ["TRANSCRICAO_AWS_KEY_ID", "TRANSCRICAO_AWS_SECRET", "ANTHROPIC_API_KEY"].filter((k) => !process.env[k]?.trim());
}
