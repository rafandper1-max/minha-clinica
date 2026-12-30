import "server-only";
import type { Role } from "@prisma/client";
import { db } from "../db";
import { todaySP } from "../format";
import { AGENTS, agentsFor, applyReviews, countBySeverity, type AgentKey, type AgentReport, type Group, type Severity } from "./catalog";
import { CHECKS } from "./checks";

async function groupsOf(key: AgentKey, now: Date): Promise<Group[] | null> {
  try {
    const found = await CHECKS[key]({ now, today: todaySP(now) });
    return found.filter((g) => g.items.length);
  } catch (e) {
    console.error(`[agentes] ${key} não conseguiu conferir`, e);
    return null;
  }
}

/** Roda agora os agentes que o perfil pode ver. Se um falhar, os outros continuam e a falha aparece na tela. */
export async function runAgents(role: Role, now = new Date(), only?: AgentKey): Promise<AgentReport[]> {
  const agents = agentsFor(role).filter((a) => !only || a.key === only);
  const reviews = await db.agentReview.findMany();
  const out: AgentReport[] = [];
  // Dois por vez: não ocupa todas as conexões do banco enquanto a recepção trabalha
  for (let i = 0; i < agents.length; i += 2) {
    out.push(...(await Promise.all(agents.slice(i, i + 2).map(async ({ key, name, mission }): Promise<AgentReport> => {
      const groups = await groupsOf(key, now);
      const { open, reviewed } = applyReviews(groups ?? [], reviews, now);
      return { agent: { key, name, mission }, groups: open, reviewed, failed: groups === null };
    }))));
  }
  return out;
}

export type AgentsSummary = { counts: Record<Severity, number>; failed: number; top: { title: string; count: number; agent: AgentKey }[]; at: Date };

const TTL_MS = 5 * 60_000;
const cache = new Map<Role, AgentsSummary>();

export function summarizeReports(reports: AgentReport[], at: Date): AgentsSummary {
  const top = reports.flatMap((r) => r.groups.filter((g) => g.severity === "critico").map((g) => ({ title: g.title, count: g.items.length, agent: r.agent.key })));
  return { counts: countBySeverity(reports), failed: reports.filter((r) => r.failed).length, top: top.slice(0, 4), at };
}

/** Resumo para as telas Hoje e Painel, guardado por 5 minutos para não pesar. */
export async function agentsSummary(role: Role, now = new Date()): Promise<AgentsSummary | null> {
  if (!agentsFor(role).length) return null;
  const hit = cache.get(role);
  if (hit && now.getTime() - hit.at.getTime() < TTL_MS) return hit;
  return rememberSummary(role, await runAgents(role, now), now);
}

export function rememberSummary(role: Role, reports: AgentReport[], at: Date): AgentsSummary {
  const s = summarizeReports(reports, at);
  cache.set(role, s);
  return s;
}

export const clearSummaries = () => cache.clear();
export const agentName = (key: AgentKey) => AGENTS.find((a) => a.key === key)!.name;
