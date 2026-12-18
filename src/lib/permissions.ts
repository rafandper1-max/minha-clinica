import type { Role } from "@prisma/client";

export type Capability =
  | "patients:read"
  | "patients:write"
  | "patients:read-all" // ver todos os pacientes, não só os vinculados
  | "schedule:read"
  | "schedule:write"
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
    "growth:work",
  ],
  ADMINISTRADOR: [
    "patients:read", "patients:write", "patients:read-all", "schedule:read", "schedule:write",
    "attendance:update", "setup:write", "users:manage", "absences:financial", "audit:read", "data:import",
    "packages:write", "finance:read", "finance:write", "cashier:receive", "dashboard:read",
    "growth:work",
  ],
  SECRETARIA: [
    "patients:read", "patients:write", "patients:read-all", "schedule:read", "schedule:write", "attendance:update",
    "packages:write", "cashier:receive", "growth:work",
  ],
  PSICOLOGO: ["patients:read", "schedule:read", "attendance:update"],
  FONOAUDIOLOGO: ["patients:read", "schedule:read", "attendance:update"],
  FINANCEIRO: ["patients:read", "patients:read-all", "schedule:read", "absences:financial", "packages:write", "finance:read", "finance:write", "cashier:receive", "dashboard:read"],
  AUDITORIA: ["patients:read", "patients:read-all", "schedule:read", "absences:financial", "audit:read", "finance:read", "dashboard:read"],
};

export function can(role: Role, capability: Capability): boolean {
  return MATRIX[role].includes(capability);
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
