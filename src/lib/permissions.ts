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
  | "data:import"; // importar planilhas de pacientes, histórico e agenda

const MATRIX: Record<Role, Capability[]> = {
  PROPRIETARIO: [
    "patients:read", "patients:write", "patients:read-all", "schedule:read", "schedule:write",
    "attendance:update", "setup:write", "users:manage", "absences:financial", "audit:read", "data:import",
  ],
  ADMINISTRADOR: [
    "patients:read", "patients:write", "patients:read-all", "schedule:read", "schedule:write",
    "attendance:update", "setup:write", "users:manage", "absences:financial", "audit:read", "data:import",
  ],
  SECRETARIA: [
    "patients:read", "patients:write", "patients:read-all", "schedule:read", "schedule:write", "attendance:update",
  ],
  PSICOLOGO: ["patients:read", "schedule:read", "attendance:update"],
  FONOAUDIOLOGO: ["patients:read", "schedule:read", "attendance:update"],
  FINANCEIRO: ["patients:read", "patients:read-all", "schedule:read", "absences:financial"],
  AUDITORIA: ["patients:read", "patients:read-all", "schedule:read", "absences:financial", "audit:read"],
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
