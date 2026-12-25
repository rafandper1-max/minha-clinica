/** Oportunidades contra o banco: horários liberados × lista de espera, pós-avaliação, retorno, pesquisa e origem. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { evaluationsWithoutTreatment, freedSlots, inactivePatients, npsResults, sourceReport, surveyQueue } from "@/lib/growth-queue";
import { readSurveyToken, surveyToken, readConfirmToken } from "@/lib/confirm-link";

const run = process.env.SKIP_DB === "1" ? describe.skip : describe;
const DAY = 24 * 3600 * 1000;

run("oportunidades no banco", () => {
  const ids: Record<string, string> = {};
  const tag = `g${Date.now()}`;
  const now = new Date();
  const at = (days: number, hourUtc = 13) => {
    const d = new Date(now.getTime() + days * DAY);
    d.setUTCHours(hourUtc, 0, 0, 0);
    return d;
  };

  beforeAll(async () => {
    const spec = await db.specialty.create({ data: { name: `Spec ${tag}` } });
    const evalSvc = await db.service.create({ data: { name: `Avaliação ${tag}`, kind: "AVALIACAO", durationMin: 60, priceCents: 25000, specialtyId: spec.id } });
    const svc = await db.service.create({ data: { name: `Sessão ${tag}`, durationMin: 50, priceCents: 18000, specialtyId: spec.id } });
    const room = await db.room.create({ data: { name: `Sala ${tag}` } });
    const pro = await db.professional.create({ data: { name: `Dra ${tag}`, council: "CRFA", councilNumber: "2-1", specialtyId: spec.id } });
    const mk = (name: string, source?: string) => db.patient.create({ data: { name: `${name} ${tag}`, source, contacts: { create: { kind: "WHATSAPP", value: "5516900000999" } } } });
    const [avaliou, sumido, ativo, espera, cancelou] = await Promise.all([mk("Avaliou", `Google ${tag}`), mk("Sumido"), mk("Ativo", `Google ${tag}`), mk("Espera"), mk("Cancelou")]);
    const base = { professionalId: pro.id, roomId: room.id, priceCents: 18000 };
    const ev = await db.appointment.create({ data: { ...base, patientId: avaliou.id, serviceId: evalSvc.id, startsAt: at(-5), endsAt: new Date(at(-5).getTime() + 3600e3), status: "REALIZADO" } });
    await db.appointment.create({ data: { ...base, patientId: sumido.id, serviceId: svc.id, startsAt: at(-200), endsAt: new Date(at(-200).getTime() + 3000e3), status: "REALIZADO" } });
    await db.appointment.create({ data: { ...base, patientId: ativo.id, serviceId: svc.id, startsAt: at(-201), endsAt: new Date(at(-201).getTime() + 3000e3), status: "REALIZADO" } });
    await db.appointment.create({ data: { ...base, patientId: ativo.id, serviceId: svc.id, startsAt: at(5, 12), endsAt: new Date(at(5, 12).getTime() + 3000e3) } });
    // Horário liberado: cancelado daqui a 3 dias às 10h de Brasília (13h UTC), sem ninguém no lugar
    const freed = at(3);
    await db.appointment.create({ data: { ...base, patientId: cancelou.id, serviceId: svc.id, startsAt: freed, endsAt: new Date(freed.getTime() + 3000e3), status: "CANCELADO" } });
    const wd = new Date(freed.getTime() - 3 * 3600e3).getUTCDay();
    await db.waitlistEntry.create({ data: { patientId: espera.id, professionalId: pro.id, periods: ["MANHA"], weekdays: wd === 0 ? [] : [wd] } });
    await db.waitlistEntry.create({ data: { patientId: sumido.id, professionalId: pro.id, periods: ["NOITE"], weekdays: [] } });
    Object.assign(ids, { spec: spec.id, evalSvc: evalSvc.id, svc: svc.id, room: room.id, pro: pro.id, avaliou: avaliou.id, sumido: sumido.id, ativo: ativo.id, espera: espera.id, cancelou: cancelou.id, ev: ev.id });
  });

  afterAll(async () => {
    if (!ids.pro) return;
    const pats = [ids.avaliou, ids.sumido, ids.ativo, ids.espera, ids.cancelou];
    await db.waitlistEntry.deleteMany({ where: { patientId: { in: pats } } });
    await db.appointment.deleteMany({ where: { patientId: { in: pats } } });
    await db.contact.deleteMany({ where: { patientId: { in: pats } } });
    await db.patient.deleteMany({ where: { id: { in: pats } } });
    await db.professional.delete({ where: { id: ids.pro } });
    await db.room.delete({ where: { id: ids.room } });
    await db.service.deleteMany({ where: { id: { in: [ids.svc, ids.evalSvc] } } });
    await db.specialty.delete({ where: { id: ids.spec } });
  });

  it("horário cancelado e livre aparece com quem da lista de espera encaixa", async () => {
    const slot = (await freedSlots(14)).find((s) => s.professionalId === ids.pro);
    expect(slot).toBeTruthy();
    expect(slot!.candidates.map((c) => c.patientId)).toEqual([ids.espera]);
  });

  it("horário cancelado mas já ocupado por outro atendimento não aparece", async () => {
    const s = (await freedSlots(14)).find((x) => x.professionalId === ids.pro)!;
    const startsAt = new Date(`${s.date}T00:00:00-03:00`);
    startsAt.setTime(startsAt.getTime() + s.minutes * 60e3);
    const busy = await db.appointment.create({ data: { patientId: ids.espera, professionalId: ids.pro, roomId: ids.room, serviceId: ids.svc, priceCents: 0, startsAt, endsAt: new Date(startsAt.getTime() + 3000e3) } });
    expect((await freedSlots(14)).some((x) => x.professionalId === ids.pro)).toBe(false);
    await db.appointment.delete({ where: { id: busy.id } });
  });

  it("horário cancelado mas bloqueado na agenda não é oferecido", async () => {
    const s = (await freedSlots(14)).find((x) => x.professionalId === ids.pro)!;
    const startsAt = new Date(`${s.date}T00:00:00-03:00`);
    startsAt.setTime(startsAt.getTime() + s.minutes * 60e3);
    const block = await db.scheduleBlock.create({ data: { professionalId: ids.pro, startsAt, endsAt: new Date(startsAt.getTime() + 3600e3), reason: "Reunião", createdByName: "Teste" } });
    expect((await freedSlots(14)).some((x) => x.professionalId === ids.pro)).toBe(false);
    await db.scheduleBlock.update({ where: { id: block.id }, data: { removedAt: new Date() } });
    expect((await freedSlots(14)).some((x) => x.professionalId === ids.pro)).toBe(true);
    await db.scheduleBlock.delete({ where: { id: block.id } });
  });

  it("avaliação sem tratamento entra; ao marcar contato some por 30 dias", async () => {
    expect((await evaluationsWithoutTreatment()).map((e) => e.patientId)).toContain(ids.avaliou);
    await db.patient.update({ where: { id: ids.avaliou }, data: { outreachAt: new Date() } });
    expect((await evaluationsWithoutTreatment()).map((e) => e.patientId)).not.toContain(ids.avaliou);
    await db.patient.update({ where: { id: ids.avaliou }, data: { outreachAt: null } });
  });

  it("retorno: quem sumiu entra; quem tem horário marcado não", async () => {
    const list = (await inactivePatients(60)).map((p) => p.patientId);
    expect(list).toContain(ids.sumido);
    expect(list).not.toContain(ids.ativo);
    expect(list).not.toContain(ids.avaliou);
  });

  it("pesquisa: fila, link assinado e resultado", async () => {
    expect((await surveyQueue()).map((s) => s.appointmentId)).toContain(ids.ev);
    const token = surveyToken(ids.ev);
    expect(readSurveyToken(token)).toBe(ids.ev);
    expect(readConfirmToken(token)).toBeNull();
    expect(readSurveyToken(`${ids.ev}.AAAAAAAAAAAAAAAA`)).toBeNull();
    await db.appointment.update({ where: { id: ids.ev }, data: { surveySentAt: new Date(), npsScore: 10, npsAt: new Date(), npsComment: `ótimo ${tag}` } });
    expect((await surveyQueue()).map((s) => s.appointmentId)).not.toContain(ids.ev);
    const r = await npsResults(90);
    expect(r.comments.some((c) => c.comment === `ótimo ${tag}`)).toBe(true);
    expect(r.byProfessional.find((p) => p.name === `Dra ${tag}`)?.summary.nps).toBe(100);
  });

  it("origem: conta pacientes novos e quantos foram atendidos", async () => {
    const row = (await sourceReport(365)).find((r) => r.source === `Google ${tag}`);
    expect(row).toMatchObject({ patients: 2, attended: 2 });
  });
});
