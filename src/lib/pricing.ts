import type { Prisma, PrismaClient } from "@prisma/client";

/**
 * Valor e duração de um serviço conforme a modalidade.
 * - Particular: preço e duração do próprio serviço.
 * - Convênio: a tabela dele; se o serviço não está na tabela, usa o do serviço e sinaliza.
 */
export type ServiceTerms = {
  priceCents: number;
  durationMin: number;
  source: "PARTICULAR" | "CONVENIO" | "CONVENIO_SEM_TABELA";
  procedureCode: string | null;
  /** Exigência própria do serviço neste convênio (null = segue o contrato) */
  requiresAuthorization: boolean | null;
  maxSessions: number | null;
};

type ServiceBase = { priceCents: number; durationMin: number; tussCode?: string | null };
type PriceRow = {
  priceCents: number;
  durationMin: number | null;
  procedureCode: string | null;
  requiresAuthorization: boolean | null;
  maxSessions: number | null;
  active: boolean;
};

export function resolveTerms(service: ServiceBase, insured: boolean, row?: PriceRow | null): ServiceTerms {
  const base = {
    priceCents: service.priceCents, durationMin: service.durationMin,
    procedureCode: service.tussCode ?? null, requiresAuthorization: null, maxSessions: null,
  };
  if (!insured) return { ...base, source: "PARTICULAR" };
  if (!row?.active) return { ...base, source: "CONVENIO_SEM_TABELA" };
  return {
    priceCents: row.priceCents,
    durationMin: row.durationMin ?? service.durationMin,
    source: "CONVENIO",
    procedureCode: row.procedureCode ?? service.tussCode ?? null,
    requiresAuthorization: row.requiresAuthorization,
    maxSessions: row.maxSessions,
  };
}

/** "Particular" cadastrado como convênio (existe em instalações antigas): não é uma operadora. */
export const isParticular = (name: string) => name.trim().toLowerCase() === "particular";

export class UnknownServiceError extends Error {}

/** Carrega os termos de vários pares serviço + convênio de uma vez. */
export async function loadTerms(
  client: PrismaClient | Prisma.TransactionClient,
  pairs: { serviceId: string; insuranceId?: string | null }[],
): Promise<(p: { serviceId: string; insuranceId?: string | null }) => ServiceTerms> {
  const serviceIds = [...new Set(pairs.map((p) => p.serviceId))];
  const insuranceIds = [...new Set(pairs.flatMap((p) => (p.insuranceId ? [p.insuranceId] : [])))];
  const [services, rows] = await Promise.all([
    client.service.findMany({ where: { id: { in: serviceIds } } }),
    insuranceIds.length
      ? client.insurancePrice.findMany({ where: { serviceId: { in: serviceIds }, insuranceId: { in: insuranceIds } } })
      : Promise.resolve([]),
  ]);
  const byService = new Map(services.map((s) => [s.id, s]));
  const byPair = new Map(rows.map((r) => [`${r.insuranceId}|${r.serviceId}`, r]));
  return (p) => {
    const service = byService.get(p.serviceId);
    if (!service) throw new UnknownServiceError("Serviço não encontrado");
    return resolveTerms(service, !!p.insuranceId, p.insuranceId ? byPair.get(`${p.insuranceId}|${p.serviceId}`) : null);
  };
}
