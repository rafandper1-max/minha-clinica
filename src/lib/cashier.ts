import "server-only";
import { db } from "./db";
import { addDays, dayRangeSP } from "./format";
import { spDateOf } from "./calendar";
import { defaultPayer, isPrivateCharge } from "./cashier-rules";

/** Entradas do caixa num dia: recebimentos do check-out e parcelas de pacote. */
export async function cashierEntries(date: string) {
  return db.cashEntry.findMany({
    where: { type: "ENTRADA", status: "REALIZADO", paidAt: new Date(date), OR: [{ appointmentId: { not: null } }, { packageId: { not: null } }] },
    include: { patient: { select: { id: true, name: true } } },
    orderBy: { updatedAt: "asc" },
  });
}

export type ChargeRow = {
  id: string;
  date: string;
  time: Date;
  status: string;
  patientId: string;
  patientName: string;
  professional: string;
  service: string;
  priceCents: number;
  receivedCents: number;
  payer: { name: string; cpf: string | null };
};

/**
 * O que a recepção tem para receber: atendimentos particulares avulsos do dia e os realizados
 * nos últimos 30 dias que ficaram sem pagamento; parcelas de pacote vencidas de quem veio no dia.
 */
export async function cashierDay(date: string) {
  const { start, end } = dayRangeSP(date);
  const back = dayRangeSP(addDays(date, -30)).start;
  const appts = await db.appointment.findMany({
    where: {
      packageId: null, insuranceId: null, priceCents: { gt: 0 },
      OR: [
        { startsAt: { gte: start, lt: end }, status: { in: ["AGENDADO", "CONFIRMADO", "REALIZADO"] } },
        { startsAt: { gte: back, lt: start }, status: "REALIZADO" },
      ],
    },
    include: {
      patient: { include: { guardians: true } },
      professional: { select: { name: true } },
      service: { select: { name: true } },
      cashEntries: { where: { status: "REALIZADO", type: "ENTRADA" }, select: { amountCents: true } },
    },
    orderBy: { startsAt: "asc" },
  });
  const charges: ChargeRow[] = appts
    .filter(isPrivateCharge)
    .map((a) => ({
      id: a.id, date: spDateOf(a.startsAt), time: a.startsAt, status: a.status,
      patientId: a.patientId, patientName: a.patient.name, professional: a.professional.name, service: a.service.name,
      priceCents: a.priceCents, receivedCents: a.cashEntries.reduce((s, e) => s + e.amountCents, 0),
      payer: defaultPayer(a.patient, a.patient.guardians),
    }))
    .filter((c) => c.date === date || c.receivedCents < c.priceCents);

  const todays = await db.appointment.findMany({
    where: { startsAt: { gte: start, lt: end }, status: { notIn: ["CANCELADO", "REAGENDADO"] } },
    select: { patientId: true },
  });
  const installments = await db.cashEntry.findMany({
    where: { type: "ENTRADA", status: "PREVISTO", packageId: { not: null }, dueDate: { lte: new Date(date) }, patientId: { in: [...new Set(todays.map((t) => t.patientId))] } },
    include: { patient: { include: { guardians: true } } },
    orderBy: { dueDate: "asc" },
  });
  return {
    charges,
    installments: installments.map((i) => ({
      id: i.id, description: i.description, amountCents: i.amountCents, dueDate: i.dueDate,
      patientId: i.patientId!, patientName: i.patient?.name ?? "", payer: i.patient ? defaultPayer(i.patient, i.patient.guardians) : { name: "", cpf: null },
    })),
  };
}
