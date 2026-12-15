/** Caixa, relatório do Receita Saúde e fila de renovação, contra o banco de teste. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { cashierDay, cashierEntries } from "@/lib/cashier";
import { healthReceiptRows, healthReceiptsCsv } from "@/lib/health-receipts";
import { renewalQueue } from "@/lib/renewal-queue";
import { spDateTime } from "@/lib/format";

const run = process.env.SKIP_DB === "1" ? describe.skip : describe;
const DAY = "2031-05-12";

run("onda 1 no banco", () => {
  const ids: Record<string, string> = {};
  const tag = `o${Date.now()}`;

  beforeAll(async () => {
    const spec = await db.specialty.create({ data: { name: `Spec ${tag}` } });
    const svc = await db.service.create({ data: { name: `Consulta ${tag}`, durationMin: 50, priceCents: 20000, specialtyId: spec.id } });
    const room = await db.room.create({ data: { name: `Sala ${tag}` } });
    const pro = await db.professional.create({ data: { name: `Dra ${tag}`, council: "CRP", councilNumber: "06/1", specialtyId: spec.id } });
    const pa = await db.patient.create({ data: { name: `Criança ${tag}`, cpf: null, guardians: { create: { name: `Mãe ${tag}`, cpf: "52998224725", isLegal: true, isFinancial: true } } } });
    const base = { patientId: pa.id, professionalId: pro.id, roomId: room.id, serviceId: svc.id, priceCents: 20000 };
    const a1 = await db.appointment.create({ data: { ...base, startsAt: spDateTime(DAY, "09:00"), endsAt: spDateTime(DAY, "09:50"), status: "REALIZADO" } });
    const a2 = await db.appointment.create({ data: { ...base, startsAt: spDateTime(DAY, "11:00"), endsAt: spDateTime(DAY, "11:50") } });
    const old = await db.appointment.create({ data: { ...base, startsAt: spDateTime("2031-05-02", "09:00"), endsAt: spDateTime("2031-05-02", "09:50"), status: "REALIZADO" } });
    const pkg = await db.sessionPackage.create({ data: { patientId: pa.id, serviceId: svc.id, professionalId: pro.id, sessionsTotal: 3, startsOn: new Date("2031-04-01") } });
    const inst = await db.cashEntry.create({ data: { type: "ENTRADA", category: "Pacotes", description: "parcela", amountCents: 30000, dueDate: new Date("2031-05-01"), patientId: pa.id, packageId: pkg.id } });
    Object.assign(ids, { spec: spec.id, svc: svc.id, room: room.id, pro: pro.id, pa: pa.id, a1: a1.id, a2: a2.id, old: old.id, pkg: pkg.id, inst: inst.id });
  });

  afterAll(async () => {
    await db.cashEntry.deleteMany({ where: { patientId: ids.pa } });
    await db.appointment.deleteMany({ where: { patientId: ids.pa } });
    await db.sessionPackage.deleteMany({ where: { patientId: ids.pa } });
    await db.patient.delete({ where: { id: ids.pa } });
    await db.professional.delete({ where: { id: ids.pro } });
    await db.room.delete({ where: { id: ids.room } });
    await db.service.delete({ where: { id: ids.svc } });
    await db.specialty.delete({ where: { id: ids.spec } });
  });

  it("caixa lista os avulsos do dia, os atrasados sem pagamento e a parcela vencida", async () => {
    const d = await cashierDay(DAY);
    const mine = d.charges.filter((c) => c.patientId === ids.pa);
    expect(mine.map((c) => c.id).sort()).toEqual([ids.a1, ids.a2, ids.old].sort());
    expect(mine[0].payer).toEqual({ name: `Mãe ${tag}`, cpf: "52998224725" });
    expect(d.installments.map((i) => i.id)).toContain(ids.inst);
  });

  it("recebido sai do em aberto e entra no relatório do Receita Saúde", async () => {
    await db.cashEntry.create({
      data: { type: "ENTRADA", category: "Atendimentos", status: "REALIZADO", description: "consulta", amountCents: 20000, dueDate: new Date("2031-05-02"), paidAt: new Date(DAY), method: "PIX", payerName: `Mãe ${tag}`, payerCpf: "52998224725", appointmentId: ids.old, patientId: ids.pa, professionalId: ids.pro },
    });
    await db.cashEntry.update({ where: { id: ids.inst }, data: { status: "REALIZADO", paidAt: new Date(DAY), method: "Dinheiro" } });
    const d = await cashierDay(DAY);
    expect(d.charges.some((c) => c.id === ids.old)).toBe(false);
    expect(d.installments.some((i) => i.id === ids.inst)).toBe(false);
    const e = (await cashierEntries(DAY)).filter((x) => x.patientId === ids.pa);
    expect(e.length).toBe(2);
    const rows = (await healthReceiptRows("2031-05")).filter((r) => r.patientName === `Criança ${tag}`);
    expect(rows.length).toBe(2);
    expect(rows.every((r) => r.professional === `Dra ${tag}`)).toBe(true);
    const parcela = rows.find((r) => r.amountCents === 30000)!;
    expect(parcela.payerName).toBe(`Mãe ${tag}`); // sem pagador informado, usa o responsável financeiro
    expect(healthReceiptsCsv(rows)).toContain("529.982.247-25".replace(/\D/g, ""));
  });

  it("pacote com 1 sessão restante entra na fila de renovação", async () => {
    const base = { patientId: ids.pa, professionalId: ids.pro, roomId: ids.room, serviceId: ids.svc, priceCents: 0, packageId: ids.pkg, status: "REALIZADO" as const };
    await db.appointment.create({ data: { ...base, startsAt: spDateTime("2031-04-07", "09:00"), endsAt: spDateTime("2031-04-07", "09:50") } });
    await db.appointment.create({ data: { ...base, startsAt: spDateTime("2031-04-14", "09:00"), endsAt: spDateTime("2031-04-14", "09:50") } });
    const q = await renewalQueue(DAY);
    const item = q.packages.find((p) => p.packageId === ids.pkg);
    expect(item?.reason.code).toBe("ACABANDO");
    expect(item?.balance.remaining).toBe(1);
  });
});
