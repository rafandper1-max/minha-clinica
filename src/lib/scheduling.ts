import { Prisma, type AppointmentKind } from "@prisma/client";
import { db } from "./db";
import { addDays, fmtDay } from "./format";
import { PACKAGE_APPTS, packageBalance } from "./packages";

export class ScheduleConflictError extends Error {
  constructor(public readonly which: "sala" | "profissional", public readonly when: Date) {
    super(`Conflito de agenda: ${which} já ocupado(a) neste horário`);
  }
}

/** Pacote sem saldo, vencido, cancelado ou de outro paciente/serviço. Nada é agendado. */
export class PackageError extends Error {}

/** Datas de uma série semanal: mesma hora, a cada 7 dias. */
export function weeklyDates(firstDate: string, occurrences: number): string[] {
  return Array.from({ length: Math.max(1, occurrences) }, (_, i) => addDays(firstDate, 7 * i));
}

/** Traduz a violação das restrições de sobreposição do banco (SQLSTATE 23P01). */
export function conflictFromError(err: unknown, when: Date): ScheduleConflictError | null {
  const text = err instanceof Error ? err.message : String(err);
  const code =
    err instanceof Prisma.PrismaClientKnownRequestError
      ? ((err.meta as { code?: string } | undefined)?.code ?? err.code)
      : undefined;
  if (text.includes("Appointment_noRoomOverlap")) return new ScheduleConflictError("sala", when);
  if (text.includes("Appointment_noProfessionalOverlap")) return new ScheduleConflictError("profissional", when);
  if (code === "23P01") return new ScheduleConflictError("sala", when);
  return null;
}

export type NewAppointment = {
  patientId: string;
  professionalId: string;
  roomId: string;
  serviceId: string;
  insuranceId?: string | null;
  startsAt: Date;
  kind?: AppointmentKind;
  compensatesId?: string | null;
  rescheduledFromId?: string | null;
  notes?: string | null;
  /** Desconta do pacote/autorização do paciente */
  packageId?: string | null;
  /** Agendamento recorrente: mesmo id para todas as sessões da série */
  seriesId?: string | null;
};

const BUSY = { notIn: ["CANCELADO", "REAGENDADO"] as ("CANCELADO" | "REAGENDADO")[] };

/**
 * Quais dos horários pedidos já estão ocupados (sala ou profissional)?
 * Usado para pular datas ocupadas num agendamento recorrente.
 */
export async function findConflicts(items: NewAppointment[]): Promise<Set<number>> {
  const serviceIds = [...new Set(items.map((i) => i.serviceId))];
  const services = new Map((await db.service.findMany({ where: { id: { in: serviceIds } } })).map((s) => [s.id, s]));
  const busy = new Set<number>();
  await Promise.all(
    items.map(async (it, idx) => {
      const dur = services.get(it.serviceId)?.durationMin ?? 0;
      const endsAt = new Date(it.startsAt.getTime() + dur * 60_000);
      const clash = await db.appointment.findFirst({
        where: {
          status: BUSY,
          startsAt: { lt: endsAt },
          endsAt: { gt: it.startsAt },
          OR: [{ roomId: it.roomId }, { professionalId: it.professionalId }],
          ...(it.rescheduledFromId ? { id: { not: it.rescheduledFromId } } : {}),
        },
        select: { id: true },
      });
      if (clash) busy.add(idx);
    }),
  );
  return busy;
}

/** Confere, dentro da transação, se os pacotes envolvidos comportam as sessões agendadas. */
async function checkPackages(tx: Prisma.TransactionClient, items: (NewAppointment & { packageId: string })[]) {
  const byPackage = new Map<string, (NewAppointment & { packageId: string })[]>();
  for (const it of items) byPackage.set(it.packageId, [...(byPackage.get(it.packageId) ?? []), it]);
  for (const [packageId, its] of byPackage) {
    // Trava o pacote: dois agendamentos simultâneos não estouram o saldo
    await tx.$queryRaw`SELECT id FROM "SessionPackage" WHERE id = ${packageId} FOR UPDATE`;
    const pkg = await tx.sessionPackage.findUnique({ where: { id: packageId }, include: PACKAGE_APPTS });
    if (!pkg) throw new PackageError("Pacote não encontrado.");
    if (pkg.status !== "ATIVO") throw new PackageError("Este pacote foi cancelado.");
    for (const it of its) {
      if (it.patientId !== pkg.patientId) throw new PackageError("O pacote escolhido é de outro paciente.");
      if (it.serviceId !== pkg.serviceId) throw new PackageError("O serviço do agendamento é diferente do serviço do pacote.");
      if (pkg.expiresOn && it.startsAt.getTime() >= pkg.expiresOn.getTime() + 86_400_000 + 3 * 3_600_000) {
        throw new PackageError(`O pacote vence em ${fmtDay(pkg.expiresOn)}; há sessão marcada depois disso.`);
      }
    }
    const b = packageBalance(pkg.sessionsTotal, pkg.noShowConsumes, pkg.appointments);
    if (b.used + b.scheduled > b.total) {
      const free = Math.max(0, b.total - (b.used + b.scheduled - its.length));
      throw new PackageError(
        `O pacote tem ${free} sessão(ões) livre(s) e você tentou agendar ${its.length}. Ajuste a quantidade ou abra um novo pacote.`,
      );
    }
  }
}

/**
 * Cria um ou mais atendimentos numa única transação.
 * Se qualquer um conflitar (sala ou profissional), nenhum é criado.
 * Também cria o vínculo paciente ↔ profissional, usado nas permissões.
 */
export async function createAppointments(items: NewAppointment[]) {
  if (items.length === 0) return [];
  const serviceIds = [...new Set(items.map((i) => i.serviceId))];
  const services = await db.service.findMany({ where: { id: { in: serviceIds } } });
  const byId = new Map(services.map((s) => [s.id, s]));

  let current: Date = items[0].startsAt;
  try {
    return await db.$transaction(async (tx) => {
      const created = [];
      const withPackage: (NewAppointment & { packageId: string })[] = [];
      for (const item of items) {
        const service = byId.get(item.serviceId);
        if (!service) throw new Error("Serviço não encontrado");
        current = item.startsAt;
        const endsAt = new Date(item.startsAt.getTime() + service.durationMin * 60_000);
        let packageId = item.packageId ?? null;
        if (item.rescheduledFromId) {
          const orig = await tx.appointment.update({ where: { id: item.rescheduledFromId }, data: { status: "REAGENDADO" } });
          // Reagendar mantém a sessão no mesmo pacote
          if (!packageId && orig.serviceId === item.serviceId) packageId = orig.packageId;
        }
        if (!packageId && item.compensatesId) {
          // Encaixe que repõe falta: a sessão continua no pacote da falta
          const missed = await tx.appointment.findUnique({ where: { id: item.compensatesId }, select: { packageId: true, serviceId: true } });
          if (missed?.serviceId === item.serviceId) packageId = missed.packageId;
        }
        if (packageId) withPackage.push({ ...item, packageId });
        created.push(
          await tx.appointment.create({
            data: {
              patientId: item.patientId,
              professionalId: item.professionalId,
              roomId: item.roomId,
              serviceId: item.serviceId,
              insuranceId: item.insuranceId ?? null,
              startsAt: item.startsAt,
              endsAt,
              kind: item.kind ?? (item.compensatesId ? "ENCAIXE" : "REGULAR"),
              priceCents: service.priceCents,
              compensatesId: item.compensatesId ?? null,
              rescheduledFromId: item.rescheduledFromId ?? null,
              notes: item.notes ?? null,
              packageId,
              seriesId: item.seriesId ?? null,
            },
          }),
        );
        await tx.careAssignment.upsert({
          where: { patientId_professionalId: { patientId: item.patientId, professionalId: item.professionalId } },
          create: { patientId: item.patientId, professionalId: item.professionalId },
          update: {},
        });
      }
      if (withPackage.length) await checkPackages(tx, withPackage);
      return created;
    });
  } catch (err) {
    throw conflictFromError(err, current) ?? err;
  }
}

export type MoveTarget = { startsAt: Date; professionalId?: string; roomId?: string };

/**
 * Remarca um atendimento (arrastar na agenda ou formulário "Remarcar"): muda horário,
 * profissional e/ou sala mantendo a duração. Só vale para atendimentos ainda não iniciados.
 * Devolve o antes e o depois, para a auditoria.
 */
export async function moveAppointment(id: string, target: MoveTarget) {
  const appt = await db.appointment.findUnique({ where: { id } });
  if (!appt) throw new Error("Atendimento não encontrado");
  if (!["AGENDADO", "CONFIRMADO"].includes(appt.status) || appt.arrivedAt) {
    throw new Error("Só é possível remarcar atendimentos agendados ou confirmados que ainda não começaram.");
  }
  const duration = appt.endsAt.getTime() - appt.startsAt.getTime();
  const professionalId = target.professionalId ?? appt.professionalId;
  const roomId = target.roomId ?? appt.roomId;
  try {
    const updated = await db.$transaction(async (tx) => {
      const u = await tx.appointment.update({
        where: { id },
        data: { startsAt: target.startsAt, endsAt: new Date(target.startsAt.getTime() + duration), professionalId, roomId },
      });
      if (professionalId !== appt.professionalId) {
        await tx.careAssignment.upsert({
          where: { patientId_professionalId: { patientId: appt.patientId, professionalId } },
          create: { patientId: appt.patientId, professionalId },
          update: {},
        });
      }
      return u;
    });
    const pick = (a: typeof appt) => ({ startsAt: a.startsAt.toISOString(), professionalId: a.professionalId, roomId: a.roomId });
    return { before: pick(appt), after: pick(updated), patientId: appt.patientId };
  } catch (err) {
    throw conflictFromError(err, target.startsAt) ?? err;
  }
}
