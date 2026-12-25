import "server-only";
import { db } from "./db";
import { todaySP } from "./format";
import { spDateOf } from "./calendar";
import { packageBalance, type PackageBalance } from "./packages";
import { getOperationSettings } from "./settings";
import { cardExpiry, renewalReason, type RenewalReason } from "./renewals";

export type RenewalItem = {
  packageId: string;
  patientId: string;
  patientName: string;
  serviceName: string;
  professionalName: string | null;
  origin: "PARTICULAR" | "CONVENIO" | "CORTESIA";
  insuranceName: string | null;
  balance: PackageBalance;
  reason: RenewalReason;
  notifiedAt: Date | null;
  notifiedBy: string | null;
};

export type CardItem = { id: string; patientId: string; patientName: string; providerName: string; label: string; urgency: number };

/** Fila de renovação: pacotes/autorizações acabando, esgotados ou vencendo, e carteirinhas vencendo. */
export async function renewalQueue(today = todaySP()): Promise<{ packages: RenewalItem[]; cards: CardItem[] }> {
  const { yellowAt } = await getOperationSettings();
  const pkgs = await db.sessionPackage.findMany({
    where: { status: "ATIVO", origin: { not: "CORTESIA" }, patient: { active: true } },
    include: {
      patient: { select: { id: true, name: true } },
      service: { select: { name: true } },
      professional: { select: { name: true } },
      insurance: { select: { name: true } },
      appointments: { select: { status: true, startsAt: true, compensatedBy: { select: { status: true } } } },
    },
    orderBy: { createdAt: "asc" },
  });
  // Já renovado: existe pacote ativo mais novo do mesmo paciente e serviço
  const newest = new Map<string, Date>();
  for (const p of pkgs) newest.set(`${p.patientId}|${p.serviceId}`, p.createdAt);
  const packages: RenewalItem[] = [];
  for (const p of pkgs) {
    if ((newest.get(`${p.patientId}|${p.serviceId}`) ?? p.createdAt) > p.createdAt) continue;
    const balance = packageBalance(p.sessionsTotal, p.noShowConsumes, p.appointments);
    const used = p.appointments.filter((a) => a.status === "REALIZADO" || a.status === "FALTOU").map((a) => spDateOf(a.startsAt)).sort();
    const reason = renewalReason({ status: p.status, expiresOn: p.expiresOn, lastUseOn: used[used.length - 1] ?? null }, balance, today, yellowAt);
    if (!reason) continue;
    packages.push({
      packageId: p.id, patientId: p.patientId, patientName: p.patient.name, serviceName: p.service.name,
      professionalName: p.professional?.name ?? null, origin: p.origin, insuranceName: p.insurance?.name ?? null,
      balance, reason, notifiedAt: p.renewalNotifiedAt, notifiedBy: p.renewalNotifiedBy,
    });
  }
  packages.sort((a, b) => Number(!!a.notifiedAt) - Number(!!b.notifiedAt) || a.reason.urgency - b.reason.urgency || a.patientName.localeCompare(b.patientName));

  const ins = await db.patientInsurance.findMany({
    where: { validUntil: { not: null }, patient: { active: true } },
    include: { patient: { select: { name: true } }, provider: { select: { name: true } } },
  });
  const cards: CardItem[] = [];
  for (const i of ins) {
    const e = cardExpiry(i.validUntil, today);
    if (e) cards.push({ id: i.id, patientId: i.patientId, patientName: i.patient.name, providerName: i.provider.name, ...e });
  }
  cards.sort((a, b) => a.urgency - b.urgency);
  return { packages, cards };
}
