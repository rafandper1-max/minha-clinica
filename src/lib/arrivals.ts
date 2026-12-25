import "server-only";
import { db } from "./db";
import { dayRangeSP, fmtTime, todaySP } from "./format";

export type Waiting = { id: string; patientId: string; patientName: string; time: string; roomName: string; arrivedAt: string };

/** Quem chegou hoje e ainda não foi chamado: sai da lista só quando o atendimento é iniciado (ou encerrado). */
export async function waitingFor(professionalId: string): Promise<Waiting[]> {
  const { start, end } = dayRangeSP(todaySP());
  const rows = await db.appointment.findMany({
    where: { professionalId, startsAt: { gte: start, lt: end }, arrivedAt: { not: null }, startedAt: null, status: { in: ["AGENDADO", "CONFIRMADO"] } },
    include: { patient: { select: { name: true } }, room: { select: { name: true } } },
    orderBy: { startsAt: "asc" },
  });
  return rows.map((a) => ({ id: a.id, patientId: a.patientId, patientName: a.patient.name, time: fmtTime(a.startsAt), roomName: a.room.name, arrivedAt: a.arrivedAt!.toISOString() }));
}
