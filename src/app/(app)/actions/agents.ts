"use server";
/** Agentes de gestão: tirar da lista o que uma pessoa já conferiu (com motivo) e trazer de volta. */
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { requireUser } from "@/lib/auth";
import { fmtDate } from "@/lib/format";
import { agentsFor, canReview, reviewKey, reviewUntil, stampOf } from "@/lib/agents/catalog";
import { clearSummaries, runAgents } from "@/lib/agents/run";

export type AgentState = { ok: boolean; message: string } | null;

const Schema = z.object({
  agent: z.string().min(1),
  check: z.string().min(1),
  item: z.string().min(1),
  note: z.string().trim().min(5, "Escreva o que foi conferido ou feito (ao menos 5 letras).").max(500),
});

function refresh() {
  clearSummaries();
  revalidatePath("/agentes");
  revalidatePath("/");
  revalidatePath("/painel");
}

export async function reviewAgentItem(_prev: AgentState, form: FormData): Promise<AgentState> {
  const user = await requireUser();
  const p = Schema.safeParse(Object.fromEntries(form));
  if (!p.success) return { ok: false, message: p.error.issues[0]?.message ?? "Dados inválidos" };
  const agent = agentsFor(user.role).find((a) => a.key === p.data.agent);
  if (!agent) return { ok: false, message: "Seu perfil não acompanha este agente." };
  // Confere de novo no servidor: vale o que está errado agora, não o que a tela mandou
  const now = new Date();
  const [report] = await runAgents(user.role, now, agent.key);
  const group = report.groups.find((g) => g.check === p.data.check);
  const item = group?.items.find((i) => i.key === p.data.item);
  if (!group || !item) return { ok: false, message: "Este item já foi resolvido ou mudou. Atualize a página." };
  if (!canReview(user.role, group)) return { ok: false, message: "Item de dinheiro: só o proprietário ou o administrador tira da lista." };
  const data = { stamp: stampOf(item), note: p.data.note, byName: user.name, reviewedAt: now, until: reviewUntil(group, now) };
  const key = reviewKey(group.check, item);
  await db.agentReview.upsert({ where: { key }, create: { key, ...data }, update: data });
  await audit(user.id, "agente_conferido", "AgentReview", key, { conferencia: group.title, motivo: p.data.note, valor: item.cents ?? null });
  refresh();
  return { ok: true, message: data.until ? `Conferido. Volta em ${fmtDate(data.until)} se continuar igual.` : "Conferido." };
}

export async function reopenAgentItem(form: FormData) {
  const user = await requireUser();
  const key = String(form.get("key") ?? "");
  const reports = await runAgents(user.role);
  // Só quem vê o item pode trazê-lo de volta
  if (!reports.some((r) => r.reviewed.some((i) => reviewKey(i.check, i) === key))) return;
  await db.agentReview.deleteMany({ where: { key } });
  await audit(user.id, "agente_reaberto", "AgentReview", key);
  refresh();
}
