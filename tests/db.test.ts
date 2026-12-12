/**
 * Testes de integração com o banco: exigem DATABASE_URL apontando para um banco de teste.
 * Rodam com: npm test (pulados se SKIP_DB=1).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { createAppointments, moveAppointment, ScheduleConflictError } from "@/lib/scheduling";

const run = process.env.SKIP_DB === "1" ? describe.skip : describe;

run("agenda no banco", () => {
  const ids: Record<string, string> = {};
  const at = (h: number, m = 0) => new Date(Date.UTC(2031, 0, 6, h + 3, m)); // 06/01/2031, horário de SP

  beforeAll(async () => {
    const tag = `t${Date.now()}`;
    const spec = await db.specialty.create({ data: { name: `Teste ${tag}` } });
    const svc = await db.service.create({ data: { name: `Sessão ${tag}`, durationMin: 45, priceCents: 15000, specialtyId: spec.id } });
    const r1 = await db.room.create({ data: { name: `Sala A ${tag}` } });
    const r2 = await db.room.create({ data: { name: `Sala B ${tag}` } });
    const p1 = await db.professional.create({ data: { name: "Prof 1", council: "CRFA", councilNumber: "1", specialtyId: spec.id } });
    const p2 = await db.professional.create({ data: { name: "Prof 2", council: "CRP", councilNumber: "2", specialtyId: spec.id } });
    const pa = await db.patient.create({ data: { name: `Paciente ${tag}` } });
    Object.assign(ids, { svc: svc.id, r1: r1.id, r2: r2.id, p1: p1.id, p2: p2.id, pa: pa.id, spec: spec.id });
  });

  afterAll(async () => {
    await db.appointment.updateMany({ where: { patientId: ids.pa }, data: { compensatesId: null, rescheduledFromId: null } });
    await db.appointment.deleteMany({ where: { patientId: ids.pa } });
    await db.careAssignment.deleteMany({ where: { patientId: ids.pa } });
    await db.patient.delete({ where: { id: ids.pa } });
    await db.professional.deleteMany({ where: { id: { in: [ids.p1, ids.p2] } } });
    await db.room.deleteMany({ where: { id: { in: [ids.r1, ids.r2] } } });
    await db.service.delete({ where: { id: ids.svc } });
    await db.specialty.delete({ where: { id: ids.spec } });
    await db.$disconnect();
  });

  const item = (room: string, prof: string, startsAt: Date) => ({
    patientId: ids.pa, professionalId: prof, roomId: room, serviceId: ids.svc, startsAt,
  });

  it("agenda e cria o vínculo paciente-profissional", async () => {
    const [a] = await createAppointments([item(ids.r1, ids.p1, at(14))]);
    expect(a.endsAt.getTime() - a.startsAt.getTime()).toBe(45 * 60_000);
    expect(await db.careAssignment.count({ where: { patientId: ids.pa, professionalId: ids.p1 } })).toBe(1);
  });

  it("bloqueia a mesma sala no mesmo horário", async () => {
    await expect(createAppointments([item(ids.r1, ids.p2, at(14, 30))])).rejects.toMatchObject({ which: "sala" });
  });

  it("bloqueia o mesmo profissional em outra sala", async () => {
    await expect(createAppointments([item(ids.r2, ids.p1, at(14, 15))])).rejects.toBeInstanceOf(ScheduleConflictError);
  });

  it("permite encostar no fim do anterior", async () => {
    await expect(createAppointments([item(ids.r1, ids.p1, at(14, 45))])).resolves.toHaveLength(1);
  });

  it("série semanal é tudo ou nada", async () => {
    const week = (d: number) => new Date(at(14).getTime() + d * 7 * 86400_000 - 7 * 86400_000);
    // a 1ª data (semana anterior) está livre, a 2ª (= at(14)) conflita → nada é criado
    const before = await db.appointment.count({ where: { patientId: ids.pa } });
    await expect(createAppointments([item(ids.r1, ids.p1, week(0)), item(ids.r1, ids.p1, week(1))])).rejects.toBeInstanceOf(ScheduleConflictError);
    expect(await db.appointment.count({ where: { patientId: ids.pa } })).toBe(before);
  });

  it("horário cancelado libera a sala", async () => {
    const [a] = await createAppointments([item(ids.r2, ids.p2, at(9))]);
    await db.appointment.update({ where: { id: a.id }, data: { status: "CANCELADO" } });
    await expect(createAppointments([item(ids.r2, ids.p2, at(9))])).resolves.toHaveLength(1);
  });

  it("encaixe compensa a falta e reagendamento marca o original", async () => {
    const [falta] = await createAppointments([item(ids.r2, ids.p2, at(11))]);
    await db.appointment.update({ where: { id: falta.id }, data: { status: "FALTOU" } });
    const [enc] = await createAppointments([{ ...item(ids.r2, ids.p2, at(16)), compensatesId: falta.id }]);
    expect(enc.kind).toBe("ENCAIXE");
    const [orig] = await createAppointments([item(ids.r2, ids.p2, at(18))]);
    await createAppointments([{ ...item(ids.r2, ids.p2, at(19)), rescheduledFromId: orig.id }]);
    expect((await db.appointment.findUnique({ where: { id: orig.id } }))?.status).toBe("REAGENDADO");
  });

  it("remarcar (arrastar) mantém a duração, troca profissional e respeita conflitos", async () => {
    const [a] = await createAppointments([item(ids.r2, ids.p2, at(7))]);
    const r = await moveAppointment(a.id, { startsAt: at(8), professionalId: ids.p1 });
    const moved = await db.appointment.findUniqueOrThrow({ where: { id: a.id } });
    expect(moved.startsAt).toEqual(at(8));
    expect(moved.endsAt.getTime() - moved.startsAt.getTime()).toBe(45 * 60_000);
    expect(moved.professionalId).toBe(ids.p1);
    expect(r.before.professionalId).toBe(ids.p2);
    // p1 já atende às 14:00 → mover para 14:15 conflita e nada muda
    await expect(moveAppointment(a.id, { startsAt: at(14, 15) })).rejects.toBeInstanceOf(ScheduleConflictError);
    expect((await db.appointment.findUniqueOrThrow({ where: { id: a.id } })).startsAt).toEqual(at(8));
  });

  it("não remarca atendimento já realizado", async () => {
    const [a] = await createAppointments([item(ids.r2, ids.p2, at(20))]);
    await db.appointment.update({ where: { id: a.id }, data: { status: "REALIZADO" } });
    await expect(moveAppointment(a.id, { startsAt: at(21) })).rejects.toThrow(/Só é possível/);
  });

  it("trilha de auditoria não pode ser alterada", async () => {
    const log = await db.auditLog.create({ data: { action: "teste", entity: "Teste" } });
    await expect(db.auditLog.update({ where: { id: log.id }, data: { action: "x" } })).rejects.toThrow();
    await expect(db.auditLog.delete({ where: { id: log.id } })).rejects.toThrow();
  });
});

run("importação de planilha", () => {
  const tag = `imp${Date.now()}`;
  const ids: Record<string, string> = {};
  beforeAll(async () => {
    const spec = await db.specialty.create({ data: { name: `Esp ${tag}` } });
    ids.spec = spec.id;
    ids.svc = (await db.service.create({ data: { name: `Terapia ${tag}`, durationMin: 50, priceCents: 20000, specialtyId: spec.id } })).id;
    ids.room = (await db.room.create({ data: { name: `Sala ${tag}` } })).id;
    ids.prof = (await db.professional.create({ data: { name: `Dra ${tag}`, council: "CRP", councilNumber: "9", specialtyId: spec.id } })).id;
  });
  afterAll(async () => {
    const pats = await db.patient.findMany({ where: { legacyCode: { startsWith: tag } } });
    await db.appointment.deleteMany({ where: { patientId: { in: pats.map((p) => p.id) } } });
    await db.careAssignment.deleteMany({ where: { patientId: { in: pats.map((p) => p.id) } } });
    await db.patient.deleteMany({ where: { id: { in: pats.map((p) => p.id) } } });
    await db.professional.delete({ where: { id: ids.prof } });
    await db.room.delete({ where: { id: ids.room } });
    await db.service.delete({ where: { id: ids.svc } });
    await db.specialty.delete({ where: { id: ids.spec } });
  });

  it("modelo → planilha preenchida → análise → gravação, sem duplicar no reenvio", async () => {
    const ExcelJS = (await import("exceljs")).default;
    const { buildTemplate, readUpload } = await import("@/lib/import/workbook");
    const { analyze, commit } = await import("@/lib/import/importer");
    const tpl = await buildTemplate({ clinic: "Teste", professionals: [`Dra ${tag}`], services: [`Terapia ${tag}`], rooms: [], insurances: [] });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(tpl as unknown as ArrayBuffer);
    wb.getWorksheet("Pacientes")!.getRow(3).values = ["Paciente Importado", "", "", "01/01/2015", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", `${tag}-1`];
    wb.getWorksheet("Pacientes")!.getRow(4).values = ["X"]; // nome curto: erro
    const at = wb.getWorksheet("Atendimentos")!;
    at.getRow(3).values = [`${tag}-1`, "Paciente Importado", "", "10/01/2020", "08:00", `Dra ${tag}`, `Terapia ${tag}`, `Sala ${tag}`, "Realizado"];
    at.getRow(4).values = [`${tag}-1`, "Paciente Importado", "", "10/01/2020", "08:30", `Dra ${tag}`, `Terapia ${tag}`, `Sala ${tag}`, "Faltou"]; // conflita com o anterior
    const file = Buffer.from(await wb.xlsx.writeBuffer());

    const plans = await analyze(await readUpload("dados.xlsx", file));
    expect(plans.analysis.patients).toMatchObject({ toCreate: 1, invalid: 1 });
    expect(plans.analysis.issues.filter((i) => i.sheet === "Atendimentos")).toEqual([]);
    expect(plans.analysis.appointments.history).toBe(2);
    const r = await commit(plans);
    expect(r.patientsCreated).toBe(1);
    expect(r.appointmentsCreated).toBe(1);
    expect(r.issues.some((i) => i.errors.some((e) => e.includes("Conflito")))).toBe(true);

    const again = await commit(await analyze(await readUpload("dados.xlsx", file)));
    expect(again.patientsCreated).toBe(0);
    expect(again.appointmentsSkipped).toBe(1);
  });
});
