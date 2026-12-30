import type { Role } from "@prisma/client";
import { can } from "../permissions";
import { brl } from "../format";

/**
 * Agentes de gestão: cada um confere uma área da clínica e aponta o que está errado ou parado.
 * São regras fixas sobre os dados do sistema: não usam IA, não custam nada e nenhum paciente sai daqui.
 * Nenhum agente altera dado, paga ou envia mensagem. Eles apontam; quem resolve é uma pessoa.
 */
export type AgentKey = "caixa" | "financeiro" | "repasses" | "convenios" | "pacotes" | "agenda" | "satisfacao" | "prontuario" | "cadastro" | "seguranca";

export type Severity = "critico" | "atencao" | "aviso";
export const SEVERITIES: Severity[] = ["critico", "atencao", "aviso"];
export const SEVERITY_LABEL: Record<Severity, string> = { critico: "Resolver já", atencao: "Atenção", aviso: "Para melhorar" };

export type AgentDef = { key: AgentKey; name: string; mission: string; sees: (role: Role) => boolean };

export const AGENTS: AgentDef[] = [
  { key: "caixa", name: "Agente de Caixa", mission: "Nenhum atendimento particular sai sem recebimento registrado", sees: (r) => can(r, "cashier:receive") },
  { key: "financeiro", name: "Auditor Financeiro", mission: "Contas, pacotes e caixa fecham, sem atraso nem duplicidade", sees: (r) => can(r, "finance:read") },
  { key: "repasses", name: "Auditor de Repasses", mission: "Profissional recebe o valor certo, na data e com aprovação", sees: (r) => can(r, "finance:read") },
  { key: "convenios", name: "Auditor de Convênios", mission: "Tudo que foi atendido é faturado no prazo e pago por inteiro", sees: (r) => can(r, "finance:read") },
  { key: "pacotes", name: "Agente de Pacotes e Autorizações", mission: "Ninguém é atendido sem saldo, autorização ou carteirinha válida", sees: (r) => can(r, "packages:write") },
  { key: "agenda", name: "Agente de Agenda", mission: "Sem conflito, sem horário esquecido e sem paciente à espera de resposta", sees: (r) => can(r, "schedule:write") },
  { key: "satisfacao", name: "Agente de Satisfação", mission: "Reclamação, espera e abandono recebem resposta", sees: (r) => can(r, "growth:work") },
  // Só diz quantos registros faltam, sem conteúdo clínico; ainda assim segue a regra do prontuário (administrador não vê)
  { key: "prontuario", name: "Agente de Prontuário", mission: "Todo atendimento tem evolução registrada e assinada", sees: (r) => r === "PROPRIETARIO" },
  { key: "cadastro", name: "Agente de Cadastro e LGPD", mission: "Ficha completa, sem duplicidade e com consentimento", sees: (r) => can(r, "patients:write") },
  { key: "seguranca", name: "Agente de Segurança e Configuração", mission: "Acessos protegidos e preços cadastrados", sees: (r) => can(r, "users:manage") },
];

export const agentsFor = (role: Role) => AGENTS.filter((a) => a.sees(role));

export type Item = {
  /** Identifica o registro dentro da conferência */
  key: string;
  label: string;
  detail: string;
  /** Dinheiro em jogo */
  cents?: number;
  href: string;
  /** O dado que gerou o apontamento: se mudar, a conferência anterior deixa de valer */
  stamp?: string;
};

export type Group = {
  check: string;
  severity: Severity;
  title: string;
  /** O que fazer para resolver */
  action: string;
  items: Item[];
  /** Fato que não muda (nota baixa, estorno): depois de tratado não volta */
  once?: boolean;
  /** Envolve dinheiro: só quem vê o financeiro pode tirar da lista */
  money?: boolean;
};

export type Review = { key: string; stamp: string; note: string; byName: string; reviewedAt: Date; until: Date | null };
export type ReviewedItem = Item & { check: string; title: string; note: string; byName: string; reviewedAt: Date; until: Date | null };

export const reviewKey = (check: string, item: { key: string }) => `${check}:${item.key}`;
export const stampOf = (item: Item) => item.stamp ?? String(item.cents ?? "");

/** Prazo em que o item conferido volta para a lista, se o problema continuar. */
export function reviewUntil(g: Pick<Group, "severity" | "once">, now: Date): Date | null {
  if (g.once) return null;
  const days = g.severity === "critico" ? 7 : 30;
  return new Date(now.getTime() + days * 24 * 3600 * 1000);
}

export const canReview = (role: Role, g: Pick<Group, "money">) => role !== "AUDITORIA" && (!g.money || can(role, "finance:write"));

/** Separa o que está aberto do que uma pessoa já conferiu. Conferência vencida ou de um dado que mudou não vale. */
export function applyReviews(groups: Group[], reviews: Review[], now: Date): { open: Group[]; reviewed: ReviewedItem[] } {
  const byKey = new Map(reviews.map((r) => [r.key, r]));
  const reviewed: ReviewedItem[] = [];
  const open: Group[] = [];
  for (const g of groups) {
    const items = g.items.filter((i) => {
      const r = byKey.get(reviewKey(g.check, i));
      if (!r || r.stamp !== stampOf(i) || (r.until && r.until <= now)) return true;
      reviewed.push({ ...i, check: g.check, title: g.title, note: r.note, byName: r.byName, reviewedAt: r.reviewedAt, until: r.until });
      return false;
    });
    if (items.length) open.push({ ...g, items });
  }
  open.sort((a, b) => SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity) || centsOf(b) - centsOf(a) || b.items.length - a.items.length);
  return { open, reviewed };
}

export const centsOf = (g: Pick<Group, "items">) => g.items.reduce((s, i) => s + (i.cents ?? 0), 0);

export type AgentReport = {
  agent: Omit<AgentDef, "sees">;
  groups: Group[];
  reviewed: ReviewedItem[];
  /** O agente não conseguiu conferir: nunca mostrar como "tudo certo" */
  failed: boolean;
};

export function countBySeverity(reports: Pick<AgentReport, "groups">[]): Record<Severity, number> {
  const out = { critico: 0, atencao: 0, aviso: 0 };
  for (const g of reports.flatMap((r) => r.groups)) out[g.severity] += g.items.length;
  return out;
}

/** Resumo para o dono mandar no WhatsApp. Só totais: nenhum nome de paciente. */
export function summaryText(clinic: string, day: string, reports: AgentReport[]): string {
  const lines = [`*${clinic} · agentes de gestão · ${day}*`];
  for (const r of reports) {
    if (r.failed) { lines.push(`⚠️ ${r.agent.name}: não conseguiu conferir`); continue; }
    const top = r.groups.filter((g) => g.severity !== "aviso");
    if (!top.length) continue;
    lines.push("", `*${r.agent.name}*`, ...top.map((g) => `${g.severity === "critico" ? "🔴" : "🟡"} ${g.title}: ${g.items.length}${centsOf(g) ? ` (${brl(centsOf(g))})` : ""}`));
  }
  if (lines.length === 1) lines.push("Nenhuma pendência crítica ou de atenção.");
  return lines.join("\n");
}
