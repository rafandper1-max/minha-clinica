import type { Role } from "@prisma/client";
import { can, canSchedule } from "./permissions";
import { agentsFor } from "./agents/catalog";

/**
 * Menu do sistema, agrupado por assunto. Cada item do topo pode ter abas (sub-páginas):
 * - Agenda: agenda, lembretes, faltas, renovações e oportunidades (o trabalho da recepção em volta da agenda);
 * - Financeiro: caixa da recepção + fluxo, contas, pagamento de profissionais e Receita Saúde.
 * Cada aba só aparece para quem tem a permissão dela; um grupo sem nenhuma aba some do menu.
 */
export type NavTab = { key: string; href: string; label: string; hint?: string };
export type NavItem = { key: string; href: string; label: string; tabs?: NavTab[]; match: string[] };

type Who = { role: Role; professionalActive?: boolean };

export function agendaTabs(role: Role): NavTab[] {
  return [
    ...(can(role, "schedule:read") ? [{ key: "agenda", href: "/agenda", label: "Agenda" }] : []),
    ...(canSchedule(role) ? [{ key: "bloqueios", href: "/bloqueios", label: "Bloqueios e horários" }] : []),
    ...(can(role, "schedule:write") ? [{ key: "lembretes", href: "/lembretes", label: "Lembretes" }] : []),
    ...(can(role, "schedule:write") ? [{ key: "mensagens", href: "/mensagens", label: "Mensagens automáticas" }] : []),
    ...(can(role, "absences:financial") || can(role, "schedule:write") ? [{ key: "faltas", href: "/faltas", label: "Faltas" }] : []),
    ...(can(role, "packages:write") ? [{ key: "renovacoes", href: "/renovacoes", label: "Renovações" }] : []),
    ...(can(role, "growth:work") ? [{ key: "oportunidades", href: "/oportunidades", label: "Oportunidades" }] : []),
  ];
}

/** Abas do Financeiro. As de dinheiro da clínica (fluxo, contas, profissionais, Receita Saúde) exigem finance:read. */
export function financeTabs(role: Role): NavTab[] {
  return [
    ...(can(role, "cashier:receive") ? [{ key: "caixa", href: "/caixa", label: "Caixa do dia" }] : []),
    ...(can(role, "finance:read")
      ? [
          { key: "fluxo", href: "/financeiro?aba=fluxo", label: "Fluxo de caixa" },
          { key: "lancamentos", href: "/financeiro?aba=lancamentos", label: "Contas a pagar e receber" },
          { key: "convenios", href: "/financeiro/convenios", label: "Convênios" },
          { key: "profissionais", href: "/financeiro?aba=profissionais", label: "Pagamento de profissionais" },
          { key: "receita-saude", href: "/financeiro?aba=receita-saude", label: "Receita Saúde e notas" },
        ]
      : []),
  ];
}

export function navItems(who: Who): NavItem[] {
  const { role } = who;
  const agenda = agendaTabs(role);
  const finance = financeTabs(role);
  return [
    { key: "hoje", href: "/", label: "Hoje", match: ["/"] },
    ...(can(role, "dashboard:read") ? [{ key: "painel", href: "/painel", label: "Painel", match: ["/painel"] }] : []),
    ...(agentsFor(role).length ? [{ key: "agentes", href: "/agentes", label: "Agentes", match: ["/agentes"] }] : []),
    ...(agenda.length ? [{ key: "agenda", href: agenda[0].href, label: "Agenda", tabs: agenda, match: agenda.map((t) => t.href) }] : []),
    ...(who.professionalActive ? [{ key: "meus-pacientes", href: "/meus-pacientes", label: "Meus pacientes", match: ["/meus-pacientes"] }] : []),
    { key: "pacientes", href: "/pacientes", label: "Pacientes", match: ["/pacientes", "/importar"] },
    ...(finance.length
      ? [{
          key: "financeiro",
          href: finance[0].href,
          // Quem só recebe no balcão (secretária) vê "Caixa"; quem vê o dinheiro da clínica vê "Financeiro"
          label: finance.length === 1 ? "Caixa" : "Financeiro",
          tabs: finance,
          match: ["/caixa", "/financeiro"],
        }]
      : []),
    ...(can(role, "setup:write") ? [{ key: "configuracoes", href: "/configuracoes", label: "Configurações", match: ["/configuracoes"] }] : []),
    ...(can(role, "audit:read") ? [{ key: "auditoria", href: "/auditoria", label: "Auditoria", match: ["/auditoria"] }] : []),
  ];
}

/** Qual item do topo está ativo para o caminho atual. */
export function activeItem(items: NavItem[], path: string): string | undefined {
  const base = (h: string) => h.split("?")[0];
  const hit = items.find((i) => i.match.some((m) => (m === "/" ? path === "/" : path === base(m) || path.startsWith(`${base(m)}/`))));
  return hit?.key;
}
