/**
 * Pacotes de sessões, recorrência e provisão de pagamento de profissionais, contra o banco de teste.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { createAppointments, findConflicts, PackageError } from "@/lib/scheduling";
import { PACKAGE_APPTS, packageBalance } from "@/lib/packages";
import { cashflow, pendingPay } from "@/lib/finance";
import { recurringDates } from "@/lib/recurrence";
import { spDateTime } from "@/lib/format";

const run = process.env.SKIP_DB === "1" ? describe.skip : describe;

run("pacotes e pagamento de profissionais no banco", () => {
  const ids: Record<string, string> = {};
  const tag = `p${Date.now()}`;

  beforeAll(async () => {
    const spec = await db.specialty.create({ data: { name: `Spec ${tag}` } });
    const svc = await db.service.create({ data: { name: `Sessão ${tag}`, durationMin: 45, priceCents: 15000, specialtyId: spec.id } });
    const other = await db.service.create({ data: { name: `Avaliação ${tag}`, kind: "AVALIACAO", durationMin: 60, priceCents: 30000, specialtyId: spec.id } });
    const room = await db.room.create({ data: { name: `Sala ${tag}` } });
    const room2 = await db.room.create({ data: { name: `Sala2 ${tag}` } });
    const pro = await db.professional.create({
      data: { name: `Prof hora ${tag}`, council: "CRFA", councilNumber: "9", specialtyId: spec.id, payModel: "POR_HORA", payRateCents: 6000 },
    });
    const pa = await db.patient.create({ data: { name: `Paciente ${tag}` } });
    const pkg = await db.sessionPackage.create({
      data: { patientId: pa.id, serviceId: svc.id, sessionsTotal: 4, priceCents: 50000, startsOn: new Date("2031-01-01"), expiresOn: new Date("2031-03-31") },
    });
    Object.assign(ids, { spec: spec.id, svc: svc.id, other: other.id, room: room.id, room2: room2.id, pro: pro.id, pa: pa.id, pkg: pkg.id });
  });

  afterAll(async () => {
    await db.appointment.updateMany({ where: { patientId: ids.pa }, data: { compensatesId: null, rescheduledFromId: null, payoutId: null } });
    await db.appointment.deleteMany({ where: { patientId: ids.pa } });
    await db.workLog.deleteMany({ where: { professionalId: ids.pro } });
    await db.sessionPackage.deleteMany({ where: { patientId: ids.pa } });
    await db.careAssignment.deleteMany({ where: { patientId: ids.pa } });
    await db.patient.delete({ where: { id: ids.pa } });
    await db.professional.delete({ where: { id: ids.pro } });
    await db.room.deleteMany({ where: { id: { in: [ids.room, ids.room2] } } });
    await db.service.deleteMany({ where: { id: { in: [ids.svc, ids.other] } } });
    await db.specialty.delete({ where: { id: ids.spec } });
    await db.$disconnect();
  });

  const items = (dates: string[], time = "08:00", extra: object = {}) =>
    dates.map((d) => ({
      patientId: ids.pa, professionalId: ids.pro, roomId: ids.room, serviceId: ids.svc, startsAt: spDateTime(d, time), packageId: ids.pkg, seriesId: tag, ...extra,
    }));
  const balance = async () => {
    const p = await db.sessionPackage.findUniqueOrThrow({ where: { id: ids.pkg }, include: PACKAGE_APPTS });
    return packageBalance(p.sessionsTotal, p.noShowConsumes, p.appointments);
  };

  it("não deixa agendar mais sessões do que o pacote libera (tudo ou nada)", async () => {
    const dates = recurringDates("2031-01-06", { everyWeeks: 1, weekdays: [], count: 5 });
    await expect(createAppointments(items(dates))).rejects.toBeInstanceOf(PackageError);
    expect(await db.appointment.count({ where: { patientId: ids.pa } })).toBe(0);
  });

  it("agenda a série dentro do saldo e reserva as sessões", async () => {
    const dates = recurringDates("2031-01-06", { everyWeeks: 1, weekdays: [], count: 4 });
    const created = await createAppointments(items(dates));
    expect(created).toHaveLength(4);
    expect(new Set(created.map((c) => c.seriesId))).toEqual(new Set([tag]));
    expect(await balance()).toMatchObject({ used: 0, scheduled: 4, available: 0, remaining: 4 });
  });

  it("recusa serviço diferente e data depois do vencimento", async () => {
    await expect(createAppointments([{ ...items(["2031-01-08"])[0], serviceId: ids.other }])).rejects.toThrow(/serviço/);
    await db.sessionPackage.update({ where: { id: ids.pkg }, data: { sessionsTotal: 6 } });
    await expect(createAppointments(items(["2031-04-02"]))).rejects.toThrow(/vence/);
  });

  it("reagendar mantém a sessão no pacote sem gastar saldo", async () => {
    const first = await db.appointment.findFirstOrThrow({ where: { patientId: ids.pa }, orderBy: { startsAt: "asc" } });
    const [moved] = await createAppointments([{ ...items(["2031-01-07"])[0], packageId: null, rescheduledFromId: first.id }]);
    expect(moved.packageId).toBe(ids.pkg);
    expect(await balance()).toMatchObject({ scheduled: 4, available: 2 });
  });

  it("falta consome; encaixe que repõe herda o pacote e não gasta outra sessão", async () => {
    const a = await db.appointment.findFirstOrThrow({ where: { patientId: ids.pa, status: "AGENDADO" }, orderBy: { startsAt: "asc" } });
    await db.appointment.update({ where: { id: a.id }, data: { status: "FALTOU" } });
    expect(await balance()).toMatchObject({ used: 1, scheduled: 3, available: 2 });
    const [enc] = await createAppointments([{ ...items(["2031-01-09"], "10:00")[0], packageId: null, compensatesId: a.id }]);
    expect(enc.packageId).toBe(ids.pkg);
    expect(await balance()).toMatchObject({ used: 0, scheduled: 4, available: 2 });
  });

  it("acha horários ocupados para pular na série", async () => {
    const busy = await findConflicts(items(["2031-01-13", "2031-01-14"], "08:00", { roomId: ids.room2 }));
    expect([...busy]).toEqual([0]); // dia 13 o profissional já atende às 08:00
  });

  it("provisão: realizado vira valor a pagar por hora, com horas avulsas", async () => {
    const appts = await db.appointment.findMany({ where: { patientId: ids.pa, status: "AGENDADO" }, orderBy: { startsAt: "asc" }, take: 2 });
    await db.appointment.updateMany({ where: { id: { in: appts.map((a) => a.id) } }, data: { status: "REALIZADO" } });
    await db.workLog.create({ data: { professionalId: ids.pro, date: new Date("2031-01-10"), minutes: 30, description: "Reunião" } });
    const [p] = await pendingPay({ until: "2031-01-31", professionalId: ids.pro });
    expect(p.appointmentCount).toBe(2);
    expect(p.minutes).toBe(45 + 45 + 30);
    expect(p.grossCents).toBe(12000); // 2h × R$ 60
    // Saída prevista + entrada prevista entram no fluxo de caixa do mês
    const e1 = await db.cashEntry.create({ data: { type: "SAIDA", category: "Aluguel e condomínio", description: tag, amountCents: 100000, dueDate: new Date("2031-01-10") } });
    const e2 = await db.cashEntry.create({ data: { type: "ENTRADA", category: "Pacotes", description: tag, amountCents: 50000, dueDate: new Date("2031-01-05"), status: "REALIZADO", paidAt: new Date("2031-01-05") } });
    const { rows } = await cashflow("2031-01-01", 1, { includeAgenda: false });
    expect(rows[0].outPlanned).toBeGreaterThanOrEqual(100000);
    expect(rows[0].inDone).toBeGreaterThanOrEqual(50000);
    await db.cashEntry.deleteMany({ where: { id: { in: [e1.id, e2.id] } } });
  });
});
