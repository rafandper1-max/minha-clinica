import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { billableRows, cancelBatch, conciliationRows, createBatch, registerReceipt, removeClaim, reverseReceipt, sendBatch, summarize, updateGlosa } from "@/lib/billing";
import { batchCsv, conciliationCsv } from "@/lib/billing-csv";
import { addDays, spDateTime, todaySP } from "@/lib/format";

const run = process.env.SKIP_DB === "1" ? describe.skip : describe;

run("faturamento de convênios no banco", () => {
  const tag = `cv${Date.now()}`;
  const id: Record<string, string> = {};
  const today = todaySP();
  const first = addDays(today, -10);
  const appts: string[] = [];
  const filter = () => ({ insuranceId: id.ins, from: addDays(today, -30), to: today });
  const row = async (a: string) => (await billableRows({ ids: [a] }, db, { includeClaimed: true }))[0];
  const forecast = () => db.cashEntry.findMany({ where: { batchId: id.batch, receipt: null } });
  const u = { userId: "teste", by: "Teste" };

  beforeAll(async () => {
    const spec = await db.specialty.create({ data: { name: `Esp ${tag}` } });
    const room = await db.room.create({ data: { name: `Sala ${tag}` } });
    const svc = await db.service.create({ data: { name: `Sessão ${tag}`, durationMin: 45, priceCents: 15000, tussCode: "50000470", specialtyId: spec.id } });
    const pro = await db.professional.create({ data: { name: `Ana ${tag}`, council: "CRFA", councilNumber: "1", specialtyId: spec.id } });
    const ins = await db.insuranceProvider.create({
      data: {
        name: `Conv ${tag}`, prices: { create: [{ serviceId: svc.id, priceCents: 10000 }] },
        contract: { create: { requiresGuide: true, requiresAuthorization: true, requiredDocuments: ["Pedido médico"], billingDeadlineDays: 60, paymentTermDays: 20 } },
      },
    });
    const p = await db.patient.create({ data: { name: `Paciente ${tag}`, insurances: { create: [{ providerId: ins.id, cardNumber: "0012" }] } } });
    const pkg = await db.sessionPackage.create({
      data: { patientId: p.id, serviceId: svc.id, origin: "CONVENIO", insuranceId: ins.id, authorization: "AUT9", sessionsTotal: 3, startsOn: new Date(first), expiresOn: new Date(today) },
    });
    Object.assign(id, { spec: spec.id, room: room.id, svc: svc.id, pro: pro.id, ins: ins.id, p: p.id, pkg: pkg.id });
    for (let i = 0; i < 4; i++) {
      const startsAt = spDateTime(addDays(first, i), "09:00");
      const a = await db.appointment.create({
        data: { patientId: p.id, professionalId: pro.id, roomId: room.id, serviceId: svc.id, insuranceId: ins.id, packageId: pkg.id, startsAt, endsAt: new Date(startsAt.getTime() + 45 * 60_000), status: "REALIZADO", priceCents: 10000, billingCheck: { create: { documents: i === 1 ? [] : ["Pedido médico"] } } },
      });
      appts.push(a.id);
    }
  });

  afterAll(async () => {
    const batches = (await db.insuranceBatch.findMany({ where: { insuranceId: id.ins } })).map((b) => b.id);
    await db.insuranceReceipt.deleteMany({ where: { batchId: { in: batches } } });
    await db.cashEntry.deleteMany({ where: { batchId: { in: batches } } });
    await db.insuranceClaim.deleteMany({ where: { batchId: { in: batches } } });
    await db.insuranceBatch.deleteMany({ where: { id: { in: batches } } });
    await db.appointment.deleteMany({ where: { patientId: id.p } });
    await db.sessionPackage.deleteMany({ where: { patientId: id.p } });
    await db.patient.delete({ where: { id: id.p } });
    await db.insuranceProvider.delete({ where: { id: id.ins } });
    await db.professional.delete({ where: { id: id.pro } });
    await db.room.delete({ where: { id: id.room } });
    await db.service.delete({ where: { id: id.svc } });
    await db.specialty.delete({ where: { id: id.spec } });
    await db.$disconnect();
  });

  it("usa guia e autorização da ficha; aponta documento faltando e sessão além do autorizado", async () => {
    const rows = await billableRows(filter());
    expect(rows.map((r) => r.light)).toEqual(["verde", "vermelho", "verde", "vermelho"]);
    expect(rows[0]).toMatchObject({ guideNumber: "AUT9", authorizationNumber: "AUT9", billedCents: 10000 });
    expect(rows[1].issues.map((i) => i.code)).toEqual(["DOCUMENTOS"]);
    expect(rows[3].issues.map((i) => i.code)).toEqual(["SESSOES_EXCEDIDAS"]);
  });

  it("lote recusa vermelho e atendimento repetido, mesmo em cliques simultâneos", async () => {
    await expect(createBatch({ insuranceId: id.ins, appointmentIds: [appts[0], appts[1]], by: "Teste" })).rejects.toThrow("pendência");
    const r = await Promise.allSettled([0, 1].map(() => createBatch({ insuranceId: id.ins, appointmentIds: [appts[0], appts[2]], by: "Teste" })));
    expect(r.map((x) => x.status).sort()).toEqual(["fulfilled", "rejected"]);
    id.batch = (r.find((x) => x.status === "fulfilled") as PromiseFulfilledResult<{ id: string }>).value.id;
    expect((await billableRows(filter())).map((x) => x.id)).toEqual([appts[1], appts[3]]);
  });

  it("envio confere de novo e lança o valor a receber", async () => {
    await db.billingCheck.update({ where: { appointmentId: appts[2] }, data: { documents: [] } });
    await expect(sendBatch({ batchId: id.batch, sentAt: today, userId: "teste" })).rejects.toThrow("pendência");
    await db.billingCheck.update({ where: { appointmentId: appts[2] }, data: { documents: ["Pedido médico"] } });
    await sendBatch({ batchId: id.batch, sentAt: today, protocol: "P1", userId: "teste" });
    expect(await forecast()).toMatchObject([{ amountCents: 20000, status: "PREVISTO", category: "Convênios", dueDate: new Date(addDays(today, 20)) }]);
    await expect(sendBatch({ batchId: id.batch, sentAt: today, userId: "teste" })).rejects.toThrow("já foi enviado");
  });

  it("recebimento parcial com glosa, recurso, recuperação e estorno fecham com o caixa", async () => {
    const claims = await db.insuranceClaim.findMany({ where: { batchId: id.batch }, orderBy: { appointment: { startsAt: "asc" } } });
    const base = { batchId: id.batch, receivedAt: today, ...u };
    await expect(registerReceipt({ ...base, items: [{ claimId: claims[0].id, paidCents: 6000, glosaCents: 5000, glosaReason: "Outro motivo" }] })).rejects.toThrow("Glosa maior");
    await registerReceipt({ ...base, items: [{ claimId: claims[0].id, paidCents: 10000, glosaCents: 0 }, { claimId: claims[1].id, paidCents: 6000, glosaCents: 4000, glosaReason: "Documentação incompleta" }] });
    expect(await forecast()).toMatchObject([{ amountCents: 4000, status: "PREVISTO" }]);
    let rows = await conciliationRows(filter());
    expect(rows.map((r) => r.situation)).toEqual(["PAGO", "NAO_FATURADO", "GLOSA", "NAO_FATURADO"]);
    expect(summarize(rows)).toMatchObject([{ count: 4, unbilledCents: 20000, billedCents: 20000, paidCents: 16000, pendingCents: 4000, openGlosaCents: 4000 }]);

    // Aceitar a glosa tira o valor do que há a receber; voltar para recurso devolve
    const g = { claimId: claims[1].id, openCents: 4000, reason: "Documentação incompleta", note: null, userId: "teste" };
    await updateGlosa({ ...g, status: "ACEITA" });
    expect(await forecast()).toMatchObject([{ status: "CANCELADO" }]);
    await updateGlosa({ ...g, status: "EM_RECURSO" });
    expect(await forecast()).toMatchObject([{ amountCents: 4000, status: "PREVISTO" }]);

    // Convênio paga parte do recurso
    await registerReceipt({ ...base, items: [{ claimId: claims[1].id, paidCents: 3000, glosaCents: 0 }] });
    rows = await conciliationRows(filter());
    expect(rows[2]).toMatchObject({ paidCents: 9000, recoveredCents: 3000, openGlosaCents: 1000, situation: "EM_RECURSO" });
    const cash = await db.cashEntry.aggregate({ where: { batchId: id.batch, status: "REALIZADO" }, _sum: { amountCents: true } });
    expect(cash._sum.amountCents).toBe(19000);

    await expect(cancelBatch(id.batch, "teste")).rejects.toThrow("recebimento");
    for (const r of await db.insuranceReceipt.findMany({ where: { batchId: id.batch } })) await reverseReceipt(r.id, "Teste", "teste");
    expect(await db.cashEntry.count({ where: { batchId: id.batch, status: "REALIZADO" } })).toBe(0);
    expect(await forecast()).toMatchObject([{ amountCents: 20000, status: "PREVISTO" }]);
  });

  it("planilhas mantêm zeros da carteirinha", async () => {
    expect((await batchCsv(id.batch))!.csv).toContain('"=""0012"""');
    expect(conciliationCsv(await conciliationRows(filter())).split("\r\n")).toHaveLength(6);
  });

  it("cancelar o lote devolve os atendimentos e zera a previsão; lote aberto aceita retirar item", async () => {
    await cancelBatch(id.batch, "teste");
    expect(await forecast()).toMatchObject([{ status: "CANCELADO" }]);
    expect(await billableRows(filter())).toHaveLength(4);
    const b = await createBatch({ insuranceId: id.ins, appointmentIds: [appts[0], appts[2]], by: "Teste" });
    await removeClaim(b.claims[0].id);
    expect(await billableRows(filter())).toHaveLength(3);
    expect((await row(b.claims[1].appointmentId)).light).toBe("verde");
  });
});
