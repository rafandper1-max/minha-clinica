import { Prisma, type AppointmentKind, type PrismaClient } from "@prisma/client";
import { db } from "./db";
import { addDays, fmtDateTime, fmtDay, fmtTime } from "./format";
import { loadTerms, UnknownServiceError } from "./pricing";
import { PACKAGE_APPTS, packageBalance } from "./packages";

export type ConflictKind = "sala" | "profissional" | "paciente" | "bloqueio";

export class ScheduleConflictError extends Error {
  constructor(public readonly which: ConflictKind, public readonly when: Date, public readonly detail?: string) {
    super(detail ?? `Conflito de agenda: ${which} já ocupado(a) neste horário`);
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
  /** Encaixe autorizado: pode ficar por cima de outro horário ou de um bloqueio */
  overbook?: { authorizedBy: string; reason?: string | null } | null;
};

const BUSY = { notIn: ["CANCELADO", "REAGENDADO"] as ("CANCELADO" | "REAGENDADO")[] };

type Client = PrismaClient | Prisma.TransactionClient;

export type SlotRequest = { professionalId: string; roomId: string; patientId?: string | null; startsAt: Date; endsAt: Date };
export type Conflict = { which: ConflictKind; text: string };

/** Uma mudança de agenda por vez: a conferência e a gravação não se cruzam com outra pessoa agendando. */
export async function lockSchedule(tx: Prisma.TransactionClient) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(720261222)`;
}

/** Tudo o que impede este horário: sala, profissional ou paciente ocupados e bloqueios de agenda. */
export async function conflictsFor(client: Client, s: SlotRequest, ignoreId?: string | null): Promise<Conflict[]> {
  const during = { startsAt: { lt: s.endsAt }, endsAt: { gt: s.startsAt } };
  const [appts, blocks] = await Promise.all([
    client.appointment.findMany({
      where: {
        ...during, status: BUSY,
        ...(ignoreId ? { id: { not: ignoreId } } : {}),
        OR: [{ roomId: s.roomId }, { professionalId: s.professionalId }, ...(s.patientId ? [{ patientId: s.patientId }] : [])],
      },
      include: { room: { select: { name: true } }, professional: { select: { name: true } } },
      orderBy: { startsAt: "asc" },
    }),
    client.scheduleBlock.findMany({
      where: { ...during, removedAt: null, OR: [{ roomId: s.roomId }, { professionalId: s.professionalId }, { roomId: null, professionalId: null }] },
      include: { room: { select: { name: true } }, professional: { select: { name: true } } },
      orderBy: { startsAt: "asc" },
    }),
  ]);
  const out: Conflict[] = [];
  const range = (a: { startsAt: Date; endsAt: Date }) => `${fmtTime(a.startsAt)} às ${fmtTime(a.endsAt)}`;
  for (const a of appts) if (a.roomId === s.roomId) out.push({ which: "sala", text: `${a.room.name} ocupada das ${range(a)} (${a.professional.name})` });
  for (const a of appts) if (a.professionalId === s.professionalId) out.push({ which: "profissional", text: `${a.professional.name} já atende das ${range(a)}` });
  for (const a of appts) if (s.patientId && a.patientId === s.patientId) out.push({ which: "paciente", text: `o paciente já tem atendimento das ${range(a)}` });
  for (const b of blocks) {
    const who = b.professional?.name ?? b.room?.name ?? "Clínica";
    out.push({ which: "bloqueio", text: `${who}: agenda bloqueada de ${fmtDateTime(b.startsAt)} a ${fmtDateTime(b.endsAt)} (${b.reason})` });
  }
  return out;
}

/**
 * Quais dos horários pedidos já estão ocupados (sala, profissional, paciente ou bloqueio)?
 * Usado para pular datas ocupadas num agendamento recorrente.
 */
export async function findConflicts(items: NewAppointment[]): Promise<Set<number>> {
  const terms = await loadTerms(db, items);
  const busy = new Set<number>();
  await Promise.all(
    items.map(async (it, idx) => {
      const endsAt = new Date(it.startsAt.getTime() + terms(it).durationMin * 60_000);
      if ((await conflictsFor(db, { ...it, endsAt }, it.rescheduledFromId)).length) busy.add(idx);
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
 * Se qualquer um conflitar (sala, profissional, paciente ou bloqueio), nenhum é criado, a não ser que o item
 * traga um encaixe autorizado (overbook). Preço e duração vêm da tabela do convênio ou do particular.
 * Também cria o vínculo paciente ↔ profissional, usado nas permissões.
 */
export async function createAppointments(items: NewAppointment[]) {
  if (items.length === 0) return [];
  const termsOf = await loadTerms(db, items);

  let current: Date = items[0].startsAt;
  try {
    return await db.$transaction(async (tx) => {
      await lockSchedule(tx);
      const created = [];
      const withPackage: (NewAppointment & { packageId: string })[] = [];
      for (const item of items) {
        const terms = termsOf(item);
        current = item.startsAt;
        const endsAt = new Date(item.startsAt.getTime() + terms.durationMin * 60_000);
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
        const conflicts = await conflictsFor(tx, { ...item, endsAt });
        if (conflicts.length && !item.overbook) throw new ScheduleConflictError(conflicts[0].which, item.startsAt, conflicts[0].text);
        const overbooked = conflicts.length > 0;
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
              kind: item.kind ?? (item.compensatesId || item.overbook ? "ENCAIXE" : "REGULAR"),
              overbooked,
              overbookedBy: item.overbook?.authorizedBy ?? null,
              overbookReason: item.overbook?.reason ?? null,
              priceCents: terms.priceCents,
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
    if (err instanceof ScheduleConflictError || err instanceof UnknownServiceError) throw err;
    throw conflictFromError(err, current) ?? err;
  }
}

export type MoveTarget = { startsAt: Date; professionalId?: string; roomId?: string };

/**
 * Remarca um atendimento (arrastar na agenda ou formulário "Remarcar"): muda horário,
 * profissional e/ou sala mantendo a duração. Só vale para atendimentos ainda não iniciados.
 * Mudou o horário: a confirmação, a resposta e o lembrete eram do horário antigo e são limpos.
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
    const endsAt = new Date(target.startsAt.getTime() + duration);
    const newTime = target.startsAt.getTime() !== appt.startsAt.getTime();
    const updated = await db.$transaction(async (tx) => {
      await lockSchedule(tx);
      const [clash] = await conflictsFor(tx, { professionalId, roomId, patientId: appt.patientId, startsAt: target.startsAt, endsAt }, id);
      if (clash) throw new ScheduleConflictError(clash.which, target.startsAt, clash.text);
      const u = await tx.appointment.update({
        where: { id },
        data: {
          startsAt: target.startsAt, endsAt, professionalId, roomId,
          overbooked: false, // o novo horário está livre
          ...(newTime
            ? {
                status: "AGENDADO", confirmedAt: null, confirmedById: null, confirmationOrigin: null,
                patientReply: null, patientReplyAt: null, replyHandledAt: null, reminderSentAt: null, reminderSentBy: null,
              }
            : {}),
        },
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
    if (err instanceof ScheduleConflictError) throw err;
    throw conflictFromError(err, target.startsAt) ?? err;
  }
}
