import type { Role } from "@prisma/client";

export type Capability =
  | "patients:read"
  | "patients:write"
  | "patients:read-all" // ver todos os pacientes, não só os vinculados
  | "schedule:read"
  | "schedule:write"
  | "schedule:write-own" // agendar, remarcar e bloquear só na própria agenda (profissionais)
  | "schedule:overbook" // autorizar encaixe por cima de outro horário ou de um bloqueio
  | "attendance:update" // check-in, início, fim, falta
  | "setup:write" // salas, serviços, profissionais, convênios
  | "users:manage"
  | "absences:financial" // impacto financeiro das faltas
  | "audit:read"
  | "data:import" // importar planilhas de pacientes, histórico e agenda
  | "packages:write" // abrir e cancelar pacotes/autorizações de sessões do paciente
  | "finance:read" // fluxo de caixa, lançamentos, pagamentos de profissionais
  | "finance:write" // lançar, gerar fechamentos e registrar pagamentos
  | "payouts:approve" // aprovar pagamento de profissional (só o proprietário)
  | "cashier:receive" // caixa da recepção: receber no check-out, emitir recibo, fechar o caixa do dia
  | "dashboard:read" // painel do dono: faturamento, ocupação, pendências
  | "growth:work"; // oportunidades: lista de espera, retorno de pacientes, aniversários, pesquisa de satisfação

const MATRIX: Record<Role, Capability[]> = {
  PROPRIETARIO: [
    "patients:read", "patients:write", "patients:read-all", "schedule:read", "schedule:write",
    "attendance:update", "setup:write", "users:manage", "absences:financial", "audit:read", "data:import",
    "packages:write", "finance:read", "finance:write", "payouts:approve", "cashier:receive", "dashboard:read",
    "growth:work", "schedule:overbook",
  ],
  ADMINISTRADOR: [
    "patients:read", "patients:write", "patients:read-all", "schedule:read", "schedule:write",
    "attendance:update", "setup:write", "users:manage", "absences:financial", "audit:read", "data:import",
    "packages:write", "finance:read", "finance:write", "cashier:receive", "dashboard:read",
    "growth:work", "schedule:overbook",
  ],
  SECRETARIA: [
    "patients:read", "patients:write", "patients:read-all", "schedule:read", "schedule:write", "attendance:update",
    "packages:write", "cashier:receive", "growth:work",
  ],
  PSICOLOGO: ["patients:read", "schedule:read", "schedule:write-own", "schedule:overbook", "attendance:update"],
  FONOAUDIOLOGO: ["patients:read", "schedule:read", "schedule:write-own", "schedule:overbook", "attendance:update"],
  // Informações sensíveis (painel do dono, fluxo de caixa, contas, pagamento de profissionais, Receita Saúde e
  // impacto financeiro das faltas) ficam só com PROPRIETARIO e ADMINISTRADOR (decisão do cliente, 2026-12-21).
  // Sócio com acesso geral (inclusive prontuários e aprovação de pagamentos) = outro usuário com perfil PROPRIETARIO.
  // O perfil Financeiro opera o caixa da recepção e os pacotes; para devolver o financeiro completo a ele,
  // acrescente "absences:financial", "finance:read", "finance:write" e "dashboard:read" aqui.
  FINANCEIRO: ["patients:read", "patients:read-all", "schedule:read", "packages:write", "cashier:receive"],
  AUDITORIA: ["patients:read", "patients:read-all", "schedule:read", "audit:read"],
};

export function can(role: Role, capability: Capability): boolean {
  return MATRIX[role].includes(capability);
}

/** Pode marcar, remarcar e bloquear na agenda (toda, ou só a própria, no caso dos profissionais). */
export function canSchedule(role: Role): boolean {
  return can(role, "schedule:write") || can(role, "schedule:write-own");
}

export const ROLE_LABEL: Record<Role, string> = {
  PROPRIETARIO: "Proprietário",
  ADMINISTRADOR: "Administrador",
  SECRETARIA: "Secretária",
  PSICOLOGO: "Psicólogo",
  FONOAUDIOLOGO: "Fonoaudiólogo",
  FINANCEIRO: "Financeiro",
  AUDITORIA: "Auditoria",
};
