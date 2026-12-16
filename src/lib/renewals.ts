import type { PackageStatus } from "@prisma/client";
import type { PackageBalance } from "./packages";

export type RenewalReason = { code: "ACABANDO" | "ESGOTADO" | "VENCENDO" | "VENCIDO"; label: string; urgency: number };

const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);

/**
 * Por que este pacote/autorização precisa de renovação (ou null se ainda não precisa).
 * - Acabando: restam até `lowAt` sessões (contando as já agendadas).
 * - Esgotado: acabou nos últimos 45 dias.
 * - Vencendo: validade em até 15 dias e ainda há saldo.
 * - Vencido: venceu nos últimos 30 dias com saldo sobrando.
 * urgency: quanto menor, mais urgente (ordena a fila).
 */
export function renewalReason(
  p: { status: PackageStatus; expiresOn: Date | null; lastUseOn?: string | null },
  b: PackageBalance,
  today: string,
  lowAt = 2,
): RenewalReason | null {
  if (p.status !== "ATIVO") return null;
  const exp = p.expiresOn ? p.expiresOn.toISOString().slice(0, 10) : null;
  const toExp = exp ? daysBetween(today, exp) : null;
  if (b.remaining === 0 && b.scheduled === 0) {
    const since = p.lastUseOn ? daysBetween(p.lastUseOn, today) : 0;
    return since <= 45 ? { code: "ESGOTADO", label: "Sessões esgotadas", urgency: 0 } : null;
  }
  if (toExp !== null && toExp < 0) {
    return toExp >= -30 ? { code: "VENCIDO", label: `Venceu há ${-toExp} dia(s) com ${b.remaining} sessão(ões) sobrando`, urgency: 1 } : null;
  }
  const free = b.total - b.used - b.scheduled; // ainda não agendadas
  if (b.remaining <= lowAt) {
    return { code: "ACABANDO", label: b.remaining === 1 ? "Resta 1 sessão" : `Restam ${b.remaining} sessões`, urgency: 2 + b.remaining };
  }
  if (toExp !== null && toExp <= 15) {
    return { code: "VENCENDO", label: toExp === 0 ? "Vence hoje" : `Vence em ${toExp} dia(s) · ${free} sessão(ões) sem agendar`, urgency: 3 + toExp / 100 };
  }
  return null;
}

/** Carteirinha do convênio vencendo (até 30 dias) ou vencida há pouco (até 30 dias). */
export function cardExpiry(validUntil: Date | null, today: string): { label: string; urgency: number } | null {
  if (!validUntil) return null;
  const d = daysBetween(today, validUntil.toISOString().slice(0, 10));
  if (d > 30 || d < -30) return null;
  return d < 0 ? { label: `Carteirinha venceu há ${-d} dia(s)`, urgency: 1 } : { label: d === 0 ? "Carteirinha vence hoje" : `Carteirinha vence em ${d} dia(s)`, urgency: 4 + d / 100 };
}
