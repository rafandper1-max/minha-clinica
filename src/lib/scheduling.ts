import { Prisma, type AppointmentKind } from "@prisma/client";
import { db } from "./db";
import { addDays } from "./format";

export class ScheduleConflictError extends Error {
  constructor(public readonly which: "sala" | "profissional", public readonly when: Date) {
    super(`Conflito de agenda: ${which} já ocupado(a) neste horário`);
  }
}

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
};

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
      for (const item of items) {
        const service = byId.get(item.serviceId);
        if (!service) throw new Error("Serviço não encontrado");
        current = item.startsAt;
        const endsAt = new Date(item.startsAt.getTime() + service.durationMin * 60_000);
        if (item.rescheduledFromId) {
          await tx.appointment.update({ where: { id: item.rescheduledFromId }, data: { status: "REAGENDADO" } });
        }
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
            },
          }),
        );
        await tx.careAssignment.upsert({
          where: { patientId_professionalId: { patientId: item.patientId, professionalId: item.professionalId } },
          create: { patientId: item.patientId, professionalId: item.professionalId },
          update: {},
        });
      }
      return created;
    });
  } catch (err) {
    throw conflictFromError(err, current) ?? err;
  }
}
