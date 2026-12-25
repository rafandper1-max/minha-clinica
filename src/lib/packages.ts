import type { AppointmentStatus, PackageStatus, Prisma } from "@prisma/client";
import { todaySP } from "./format";

/** Situação mínima de um atendimento para o cálculo do saldo. */
export type PackageAppt = { status: AppointmentStatus; compensatedBy?: { status: AppointmentStatus } | null };

export type PackageBalance = {
  total: number;
  used: number; // realizadas + faltas que consomem
  scheduled: number; // agendadas ou confirmadas (reservadas)
  available: number; // ainda podem ser agendadas
  remaining: number; // total − usadas (saldo do paciente)
};

const ACTIVE: AppointmentStatus[] = ["AGENDADO", "CONFIRMADO", "REALIZADO"];

/**
 * Saldo de um pacote/autorização.
 * - Realizada consome uma sessão.
 * - Falta consome se o pacote assim definir, a não ser que tenha sido reposta por um encaixe
 *   (aí quem consome é o encaixe).
 * - Agendada/confirmada reserva uma sessão. Cancelada e reagendada não contam.
 */
export function packageBalance(total: number, noShowConsumes: boolean, appts: PackageAppt[]): PackageBalance {
  let used = 0;
  let scheduled = 0;
  for (const a of appts) {
    if (a.status === "REALIZADO") used++;
    else if (a.status === "AGENDADO" || a.status === "CONFIRMADO") scheduled++;
    else if (a.status === "FALTOU" && noShowConsumes) {
      const replaced = a.compensatedBy && ACTIVE.includes(a.compensatedBy.status);
      if (!replaced) used++;
    }
  }
  return { total, used, scheduled, available: Math.max(0, total - used - scheduled), remaining: Math.max(0, total - used) };
}

export type PackageLight = "verde" | "amarelo" | "vermelho";

/** Sinal do saldo: verde = suficiente, amarelo = perto do fim, vermelho = sem saldo (ou vencido). Limites em Configurações. */
export function packageLight(
  b: PackageBalance,
  limits: { yellowAt: number; redAt: number },
  expired = false,
): PackageLight {
  if (expired || b.remaining <= limits.redAt) return "vermelho";
  return b.remaining <= limits.yellowAt ? "amarelo" : "verde";
}

export const LIGHT_LABEL: Record<PackageLight, string> = {
  verde: "saldo suficiente",
  amarelo: "perto do fim",
  vermelho: "sem saldo",
};

export type PackageSituation = "ativo" | "esgotado" | "vencido" | "cancelado";

export function packageSituation(
  p: { status: PackageStatus; expiresOn: Date | null },
  b: PackageBalance,
  today = todaySP(),
): PackageSituation {
  if (p.status === "CANCELADO") return "cancelado";
  if (b.remaining === 0 && b.scheduled === 0) return "esgotado";
  if (p.expiresOn && p.expiresOn.toISOString().slice(0, 10) < today) return "vencido";
  return "ativo";
}

export const SITUATION_LABEL: Record<PackageSituation, string> = {
  ativo: "Ativo",
  esgotado: "Esgotado",
  vencido: "Vencido",
  cancelado: "Cancelado",
};

/** Include padrão para calcular saldo a partir do banco. */
export const PACKAGE_APPTS = {
  appointments: { select: { status: true, compensatedBy: { select: { status: true } } } },
} satisfies Prisma.SessionPackageInclude;

export const ORIGIN_LABEL = { PARTICULAR: "Particular", CONVENIO: "Convênio", CORTESIA: "Cortesia" } as const;
