"use server";
/** Secretária virtual: configuração e simulador. */
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { audit, changes } from "@/lib/audit";
import { requireUser } from "@/lib/auth";
import { normalizePhone } from "@/lib/contacts";
import { getAutoSettings } from "@/lib/messaging/settings";
import { IDLE, type State } from "@/lib/assistant/engine";
import type { AssistantSettings } from "@/lib/assistant/policy";
import { missingAssistantAi, simulate } from "@/lib/assistant/service";
import { AssistantSchema, getAssistantSettings, saveAssistantSettings } from "@/lib/assistant/settings";

export type AssistantResult = { ok: boolean; message: string } | null;

export async function saveAssistant(_prev: AssistantResult, form: FormData): Promise<AssistantResult> {
  const user = await requireUser("setup:write");
  const parsed = AssistantSchema.safeParse({
    mode: form.get("mode"), ai: form.has("ai"), marcar: form.has("marcar"), remarcar: form.has("remarcar"),
    serviceIds: form.getAll("serviceIds").map(String), insuranceIds: form.getAll("insuranceIds").map(String),
    minLeadHours: Number(form.get("minLeadHours")), maxDays: Number(form.get("maxDays")),
  });
  if (!parsed.success) return { ok: false, message: "Confira a antecedência (1 a 168 horas) e até quantos dias procurar (3 a 60)." };
  const s: AssistantSettings = parsed.data;
  if (s.marcar && !s.serviceIds.length) return { ok: false, message: "Escolha pelo menos um serviço que ela pode marcar." };
  if (s.ai && missingAssistantAi()) return { ok: false, message: "Falta a ANTHROPIC_API_KEY no servidor. Desmarque o uso da IA: a secretária virtual funciona sem ela." };
  if (s.mode === "ligada" && (await getAutoSettings()).mode !== "ligado") {
    return { ok: false, message: "Ligue antes as mensagens automáticas, em Mensagens WhatsApp: ela responde pelo mesmo número." };
  }
  const before = await getAssistantSettings();
  await saveAssistantSettings(s);
  await audit(user.id, "editar", "Setting", "whatsapp.secretaria", changes(before, s, ["mode", "ai", "marcar", "remarcar", "serviceIds", "insuranceIds", "minLeadHours", "maxDays"]));
  revalidatePath("/configuracoes");
  revalidatePath("/mensagens");
  return { ok: true, message: s.mode === "ligada" ? "Salvo. A secretária virtual está ligada." : "Salvo. A secretária virtual está desligada; teste no simulador abaixo." };
}

export type SimulatorTurn = { state: State; replies: string[]; note: string | null };

const SimSchema = z.object({ text: z.string().trim().min(1).max(1000), phone: z.string().max(30), state: z.custom<State>((v) => typeof v === "object" && v !== null) });

/** Consulta a agenda real e não grava nada. O ponto da conversa fica no navegador, porque aqui ele não autoriza ação nenhuma. */
export async function simulateAssistant(input: { text: string; phone: string; state: State | null }): Promise<SimulatorTurn> {
  await requireUser("setup:write");
  const { text, phone, state } = SimSchema.parse({ ...input, state: input.state ?? IDLE });
  const turn = await simulate(text, normalizePhone(phone) || "5500000000000", state, await getAssistantSettings());
  const did = { marcou: "Aqui ela marcaria o horário na agenda.", remarcou: "Aqui ela mudaria o horário na agenda.", confirmou: "Aqui ela confirmaria a presença.", espera: "Aqui ela incluiria na lista de espera." };
  return {
    state: turn.state, replies: turn.replies,
    note: turn.handoff ? `Vai para a recepção${turn.handoff.urgent ? " com destaque de urgência" : ""}: ${turn.handoff.reason}` : turn.action ? did[turn.action] : null,
  };
}
