import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { conflictsFor, createAppointments, moveAppointment } from "@/lib/scheduling";
import { confirmAppointment, registerLateAbsences, registerStep } from "@/lib/attendance";
import { findFreeSlots } from "@/lib/free-slots";
import { waitingFor } from "@/lib/arrivals";
import { createBasicPatient, findDuplicatePatients } from "@/lib/patient-registration";
import { todaySP } from "@/lib/format";

const run = process.env.SKIP_DB === "1" ? describe.skip : describe;

run("operação diária no banco", () => {
  const tag = `op${Date.now()}`;
  const id: Record<string, string> = {};
  const patients: string[] = [];
  const at = (h: number, m = 0, day = 6) => new Date(Date.UTC(2032, 0, day, h + 3, m)); // 06/01/2032 é terça
  const item = (o: object = {}) => ({ patientId: id.pa, professionalId: id.p1, roomId: id.r1, serviceId: id.svc, startsAt: at(9), ...o });

  beforeAll(async () => {
    const spec = await db.specialty.create({ data: { name: `Esp ${tag}` } });
    const r1 = await db.room.create({ data: { name: `Sala 1 ${tag}` } });
    const r2 = await db.room.create({ data: { name: `Sala 2 ${tag}` } });
    const svc = await db.service.create({ data: { name: `Sessão ${tag}`, durationMin: 45, priceCents: 15000, specialtyId: spec.id, roomIds: [r1.id, r2.id] } });
    const p1 = await db.professional.create({ data: { name: `Ana ${tag}`, council: "CRFA", councilNumber: "1", specialtyId: spec.id } });
    const p2 = await db.professional.create({ data: { name: `Bia ${tag}`, council: "CRFA", councilNumber: "2", specialtyId: spec.id } });
    const ins = await db.insuranceProvider.create({ data: { name: `Conv ${tag}`, prices: { create: [{ serviceId: svc.id, priceCents: 8000, durationMin: 30 }] } } });
    const mk = async (n: string) => {
      const p = await db.patient.create({ data: { name: `${n} ${tag}` } });
      patients.push(p.id);
      return p.id;
    };
    Object.assign(id, { spec: spec.id, r1: r1.id, r2: r2.id, svc: svc.id, p1: p1.id, p2: p2.id, ins: ins.id, pa: await mk("Paciente A"), pb: await mk("Paciente B") });
  });

  afterAll(async () => {
    await db.appointment.deleteMany({ where: { patientId: { in: patients } } });
    await db.careAssignment.deleteMany({ where: { patientId: { in: patients } } });
    await db.patient.deleteMany({ where: { id: { in: patients } } });
    await db.scheduleBlock.deleteMany({ where: { createdByName: tag } });
    await db.insuranceProvider.delete({ where: { id: id.ins } });
    await db.professional.deleteMany({ where: { id: { in: [id.p1, id.p2] } } });
    await db.room.deleteMany({ where: { id: { in: [id.r1, id.r2] } } });
    await db.service.delete({ where: { id: id.svc } });
    await db.specialty.delete({ where: { id: id.spec } });
    await db.$disconnect();
  });

  it("convênio usa o preço e a duração da tabela dele", async () => {
    const [a] = await createAppointments([item({ startsAt: at(8), insuranceId: id.ins })]);
    expect(a.priceCents).toBe(8000);
    expect(a.endsAt.getTime() - a.startsAt.getTime()).toBe(30 * 60_000);
    const [b] = await createAppointments([item({ startsAt: at(8, 30) })]); // particular, encosta no anterior
    expect([b.priceCents, b.endsAt.getTime() - b.startsAt.getTime()]).toEqual([15000, 45 * 60_000]);
  });

  it("paciente não fica em dois lugares ao mesmo tempo", async () => {
    await expect(createAppointments([item({ startsAt: at(8, 30), professionalId: id.p2, roomId: id.r2 })])).rejects.toMatchObject({ which: "paciente" });
  });

  it("bloqueio impede agendar; encaixe autorizado passa e fica marcado; horário comum não entra por cima do encaixe", async () => {
    await db.scheduleBlock.create({ data: { professionalId: id.p1, startsAt: at(12), endsAt: at(13), reason: "Almoço", createdByName: tag } });
    await expect(createAppointments([item({ startsAt: at(12) })])).rejects.toMatchObject({ which: "bloqueio" });
    const [e] = await createAppointments([item({ startsAt: at(12), overbook: { authorizedBy: "Dona", reason: "urgência" } })]);
    expect(e).toMatchObject({ kind: "ENCAIXE", overbooked: true, overbookedBy: "Dona", overbookReason: "urgência" });
    // outro profissional na mesma sala do encaixe: a sala está ocupada
    await expect(createAppointments([item({ startsAt: at(12), patientId: id.pb, professionalId: id.p2 })])).rejects.toMatchObject({ which: "sala" });
    // dois encaixes no mesmo horário também são possíveis com autorização
    await expect(createAppointments([item({ startsAt: at(12), patientId: id.pb, overbook: { authorizedBy: "Dona" } })])).resolves.toHaveLength(1);
  });

  it("o banco recusa encaixe sobreposto sem quem autorizou", async () => {
    await expect(db.appointment.create({ data: { ...item({ startsAt: at(12) }), endsAt: at(12, 45), priceCents: 0, overbooked: true } as never })).rejects.toThrow();
  });

  it("bloqueio removido libera e bloqueio da clínica toda vale para todos", async () => {
    const b = await db.scheduleBlock.create({ data: { startsAt: at(0, 0, 7), endsAt: at(0, 0, 8), reason: "Feriado", createdByName: tag } });
    const slot = { professionalId: id.p2, roomId: id.r2, startsAt: at(10, 0, 7), endsAt: at(10, 45, 7) };
    expect((await conflictsFor(db, slot)).map((c) => c.which)).toEqual(["bloqueio"]);
    await db.scheduleBlock.update({ where: { id: b.id }, data: { removedAt: new Date() } });
    expect(await conflictsFor(db, slot)).toEqual([]);
  });

  it("dois agendamentos simultâneos no mesmo horário: só um entra", async () => {
    const r = await Promise.allSettled([
      createAppointments([item({ startsAt: at(17) })]),
      createAppointments([item({ startsAt: at(17, 15), patientId: id.pb })]),
    ]);
    expect(r.map((x) => x.status).sort()).toEqual(["fulfilled", "rejected"]);
  });

  it("sugestões são agendáveis de verdade e respeitam a jornada", async () => {
    await db.workingHour.create({ data: { professionalId: id.p1, weekday: 2, startMin: 8 * 60, endMin: 14 * 60 } });
    const now = at(7);
    const slots = await findFreeSlots({ serviceId: id.svc, professionalId: id.p1, patientId: id.pa, from: "2032-01-06", days: 10, limit: 20 }, now);
    expect(slots.length).toBeGreaterThan(0);
    expect(slots.every((s) => ["2032-01-06", "2032-01-13"].includes(s.date) && s.minutes + s.durationMin <= 14 * 60)).toBe(true);
    for (const s of slots) {
      const startsAt = new Date(Date.parse(`${s.date}T00:00:00-03:00`) + s.minutes * 60_000);
      expect(await conflictsFor(db, { ...s, patientId: id.pa, startsAt, endsAt: new Date(startsAt.getTime() + s.durationMin * 60_000) })).toEqual([]);
    }
  });

  it("confirmação guarda data, usuário e origem; a primeira vale; remarcar limpa", async () => {
    const [a] = await createAppointments([item({ startsAt: at(15), professionalId: id.p2, roomId: id.r2 })]);
    const when = new Date("2032-01-04T12:00:00Z");
    expect(await confirmAppointment(a.id, { origin: "WHATSAPP_AUTOMATICO" }, when)).toBe(true);
    expect(await confirmAppointment(a.id, { origin: "SECRETARIA" })).toBe(false);
    expect(await db.appointment.findUnique({ where: { id: a.id } })).toMatchObject({ status: "CONFIRMADO", confirmedAt: when, confirmationOrigin: "WHATSAPP_AUTOMATICO" });
    await db.appointment.update({ where: { id: a.id }, data: { reminderSentAt: when } });
    await moveAppointment(a.id, { startsAt: at(15), roomId: id.r1 }); // só mudou a sala
    expect((await db.appointment.findUnique({ where: { id: a.id } }))?.confirmedAt).toEqual(when);
    await moveAppointment(a.id, { startsAt: at(16) });
    expect(await db.appointment.findUnique({ where: { id: a.id } })).toMatchObject({ status: "AGENDADO", confirmedAt: null, confirmationOrigin: null, reminderSentAt: null });
  });

  it("quem chegou fica no aviso até o atendimento começar", async () => {
    const today = todaySP();
    const startsAt = new Date(`${today}T00:05:00-03:00`);
    const a = await db.appointment.create({ data: { patientId: id.pa, professionalId: id.p2, roomId: id.r2, serviceId: id.svc, startsAt, endsAt: new Date(startsAt.getTime() + 60_000), priceCents: 0 } });
    expect(await waitingFor(id.p2)).toEqual([]);
    await registerStep(a.id, "chegou", { origin: "SECRETARIA" });
    expect(await waitingFor(id.p2)).toMatchObject([{ id: a.id, time: "00:05" }]);
    expect(await waitingFor(id.p1)).toEqual([]);
    await registerStep(a.id, "iniciar", { origin: "PROFISSIONAL" });
    expect(await waitingFor(id.p2)).toEqual([]);
    await registerStep(a.id, "finalizar", { origin: "PROFISSIONAL" });
    expect(await registerStep(a.id, "cancelar", { origin: "SECRETARIA" })).toBe(false);
  });

  it("falta automática só para quem não teve chegada, e só quando ligada", async () => {
    const [a] = await createAppointments([item({ startsAt: at(9, 0, 13), professionalId: id.p2 })]);
    const [b] = await createAppointments([item({ startsAt: at(10, 0, 13), professionalId: id.p2 })]);
    await registerStep(b.id, "chegou", { origin: "SECRETARIA" });
    expect(await registerLateAbsences(0, at(15, 0, 13))).toBe(0);
    await registerLateAbsences(2, at(11, 0, 13)); // terminou há menos de 2h: ainda não conta
    expect((await db.appointment.findUnique({ where: { id: a.id } }))?.status).toBe("AGENDADO");
    expect(await registerLateAbsences(2, at(15, 0, 13))).toBeGreaterThanOrEqual(1);
    expect((await db.appointment.findUnique({ where: { id: a.id } }))?.status).toBe("FALTOU");
    expect((await db.appointment.findUnique({ where: { id: b.id } }))?.status).toBe("CONFIRMADO");
  });

  it("cadastro no agendamento não duplica por telefone, nome ou CPF", async () => {
    const digits = String(Date.now()).slice(-8);
    const first = await createBasicPatient({ name: `José  Ávila ${tag}`, phone: `(16) 9${digits}`, cpf: "529.982.247-25", birthDate: "2018-05-01" }, { source: "teste" });
    if (!first.ok) throw new Error(first.message);
    patients.push(first.id);
    expect(await db.patient.findUnique({ where: { id: first.id } })).toMatchObject({ incomplete: true, name: `José Ávila ${tag}` });
    expect(await createBasicPatient({ name: `jose avila ${tag}` }, { source: "teste" })).toMatchObject({ ok: false, duplicates: [{ id: first.id, reason: "nome" }] });
    expect(await findDuplicatePatients({ name: `José Ávila ${tag}`, birthDate: "1980-01-01" })).toEqual([]); // homônimo
    const sibling = { name: `Irmã ${tag}`, phone: `16 9${digits}` };
    expect(await createBasicPatient(sibling, { source: "teste" })).toMatchObject({ ok: false, duplicates: [{ reason: "telefone" }] });
    const second = await createBasicPatient(sibling, { source: "teste", confirmedNew: true });
    if (!second.ok) throw new Error(second.message);
    patients.push(second.id);
    expect(await createBasicPatient({ name: `Outro ${tag}`, cpf: "52998224725" }, { source: "teste", confirmedNew: true })).toMatchObject({ ok: false, duplicates: [{ reason: "cpf" }] });
  });
});
