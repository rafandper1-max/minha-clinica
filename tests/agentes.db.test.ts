import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { runAgents } from "@/lib/agents/run";
import { CHECKS } from "@/lib/agents/checks";
import { addDays, spDateTime, todaySP } from "@/lib/format";

const run = process.env.SKIP_DB === "1" ? describe.skip : describe;

run("agentes de gestão no banco", () => {
  const tag = `ag${Date.now()}`;
  const today = todaySP();
  const now = new Date();
  const id: Record<string, string> = {};
  const D = (n: number) => new Date(addDays(today, n));
  let hour = 0;

  /** Atendimento num horário só dele, para não esbarrar na trava de conflito. */
  const appt = async (days: number, over: Partial<Prisma.AppointmentUncheckedCreateInput> = {}) => {
    const startsAt = spDateTime(addDays(today, days), `${String(7 + (hour % 14)).padStart(2, "0")}:${hour++ >= 14 ? "30" : "00"}`);
    return db.appointment.create({ data: { patientId: id.p, professionalId: id.pro, roomId: id.room, serviceId: id.svc, startsAt, endsAt: new Date(startsAt.getTime() + 25 * 60_000), priceCents: 10000, status: "REALIZADO", ...over } });
  };
  const cash = (over: Partial<Prisma.CashEntryUncheckedCreateInput>) =>
    db.cashEntry.create({ data: { type: "ENTRADA", category: `Cat ${tag}`, description: tag, amountCents: 10000, dueDate: D(-3), patientId: id.p, ...over } });
  /** Chaves apontadas por uma conferência (o banco pode ter outros dados) */
  const found = async (agent: keyof typeof CHECKS, check: string) => (await CHECKS[agent]({ now, today })).find((g) => g.check === check)!.items;
  const keys = async (agent: keyof typeof CHECKS, check: string) => (await found(agent, check)).map((i) => i.key);

  beforeAll(async () => {
    const spec = await db.specialty.create({ data: { name: `Esp ${tag}` } });
    const room = await db.room.create({ data: { name: `Sala ${tag}` } });
    const svc = await db.service.create({ data: { name: `Sessão ${tag}`, durationMin: 25, priceCents: 10000, specialtyId: spec.id } });
    const pro = await db.professional.create({ data: { name: `Ana ${tag}`, council: "CRFA", councilNumber: "1", specialtyId: spec.id, payModel: "POR_ATENDIMENTO", payRateCents: 5000 } });
    const p = await db.patient.create({ data: { name: `Paciente ${tag}`, birthDate: D(-3000) } });
    const ins = await db.insuranceProvider.create({ data: { name: `Conv ${tag}`, contract: { create: { requiresAuthorization: true, requiresCard: true } } } });
    Object.assign(id, { spec: spec.id, room: room.id, svc: svc.id, pro: pro.id, p: p.id, ins: ins.id });
  });

  afterAll(async () => {
    await db.agentReview.deleteMany({ where: { byName: tag } });
    await db.cashEntry.deleteMany({ where: { OR: [{ patientId: id.p }, { professionalId: id.pro }, { category: `Cat ${tag}` }] } });
    await db.inboundMessage.deleteMany({ where: { patientId: id.p } });
    await db.scheduleBlock.deleteMany({ where: { professionalId: id.pro } });
    await db.appointment.deleteMany({ where: { patientId: id.p } });
    await db.professionalPayout.deleteMany({ where: { professionalId: id.pro } });
    await db.sessionPackage.deleteMany({ where: { patientId: id.p } });
    await db.patient.delete({ where: { id: id.p } });
    await db.insuranceProvider.delete({ where: { id: id.ins } });
    await db.professional.delete({ where: { id: id.pro } });
    await db.room.delete({ where: { id: id.room } });
    await db.service.delete({ where: { id: id.svc } });
    await db.specialty.delete({ where: { id: id.spec } });
    await db.$disconnect();
  });

  it("caixa: não recebido (mesmo depois de 30 dias), recebido a menos, em dobro e de atendimento cancelado", async () => {
    const [none, half, ok, twice, canceled] = [await appt(-60), await appt(-5), await appt(-5), await appt(-5), await appt(-5, { status: "CANCELADO" })];
    const paid = (appointmentId: string, amountCents = 10000) => cash({ appointmentId, amountCents, status: "REALIZADO", paidAt: D(-5), method: "PIX" });
    await paid(half.id, 4000);
    await paid(ok.id);
    const dup = [await paid(twice.id), await paid(twice.id)];
    await paid(canceled.id);
    const open = await found("caixa", "CX_SEM_RECEBER");
    expect(open.find((i) => i.key === none.id)?.cents).toBe(10000);
    expect(open.find((i) => i.key === half.id)?.cents).toBe(6000);
    expect(open.some((i) => i.key === ok.id || i.key === twice.id)).toBe(false);
    expect(await keys("caixa", "CX_DUPLICADO")).toContain(dup.map((e) => e.id).sort().join("+"));
    expect((await found("caixa", "CX_A_MAIOR")).find((i) => i.key === twice.id)?.cents).toBe(10000);
    expect(await keys("caixa", "CX_CANCELADO_PAGO")).toContain(canceled.id);
  });

  it("financeiro: vencidas, conta repetida e pacote sem cobrança; mensalidade normal não é repetida", async () => {
    const out = (n: number, description: string) => cash({ type: "SAIDA", patientId: null, description, dueDate: D(n) });
    const [a, b] = [await out(-2, `Aluguel ${tag}`), await out(1, `aluguel  ${tag}`)];
    const [m1, m2] = [await out(-31, `Luz ${tag}`), await out(-1, `Luz ${tag}`)];
    const late = await cash({});
    expect(await keys("financeiro", "FI_PAGAR_VENCIDA")).toEqual(expect.arrayContaining([a.id, m1.id, m2.id]));
    expect(await keys("financeiro", "FI_A_VENCER")).toContain(b.id);
    expect(await keys("financeiro", "FI_RECEBER_VENCIDA")).toContain(late.id);
    const rep = await keys("financeiro", "FI_DUPLICADA");
    expect(rep).toContain(b.id);
    expect(rep).not.toContain(m2.id);
    const pkg = await db.sessionPackage.create({ data: { patientId: id.p, serviceId: id.svc, sessionsTotal: 1, priceCents: 50000, startsOn: D(-10) } });
    await cash({ packageId: pkg.id, amountCents: 20000, dueDate: D(20) });
    expect((await found("financeiro", "FI_PACOTE_COBRANCA")).find((i) => i.key === pkg.id)?.cents).toBe(30000);
    // Pacote de 1 sessão com 2 marcadas, e fora da validade
    await db.sessionPackage.update({ where: { id: pkg.id }, data: { expiresOn: D(1) } });
    await appt(3, { status: "AGENDADO", packageId: pkg.id });
    await appt(4, { status: "AGENDADO", packageId: pkg.id });
    expect(await keys("pacotes", "PC_ESTOURADO")).toContain(pkg.id);
    expect(await keys("pacotes", "PC_DEPOIS_VALIDADE")).toContain(pkg.id);
  });

  it("repasses: aprovado vencido, pago sem aprovação e fechamento que deixou de bater", async () => {
    const mk = (over: Partial<Prisma.ProfessionalPayoutUncheckedCreateInput>) =>
      db.professionalPayout.create({ data: { professionalId: id.pro, periodStart: D(-20), periodEnd: D(-10), payModel: "POR_ATENDIMENTO", rateCents: 5000, appointmentCount: 1, minutes: 25, grossCents: 5000, totalCents: 5000, dueDate: D(-1), status: "APROVADO", approvedAt: now, ...over } });
    const good = await mk({});
    const a = await appt(-12, { payoutId: good.id });
    expect(await keys("repasses", "RP_ATRASADO")).toContain(good.id);
    expect(await keys("repasses", "RP_DIVERGENTE")).not.toContain(good.id);
    await db.appointment.update({ where: { id: a.id }, data: { status: "CANCELADO" } });
    expect((await found("repasses", "RP_DIVERGENTE")).find((i) => i.key === good.id)?.cents).toBe(5000);
    const bad = await mk({ status: "PAGO", approvedAt: null, periodEnd: D(-9) });
    expect(await keys("repasses", "RP_SEM_APROVACAO")).toEqual(expect.arrayContaining([bad.id]));
    expect(await keys("repasses", "RP_SEM_APROVACAO")).not.toContain(good.id);
  });

  it("agenda e convênio: sem desfecho, em cima de bloqueio e sem autorização antes de atender", async () => {
    const old = await appt(-4, { status: "CONFIRMADO" });
    const next = await appt(5, { status: "AGENDADO", insuranceId: id.ins });
    await db.scheduleBlock.create({ data: { professionalId: id.pro, startsAt: next.startsAt, endsAt: next.endsAt, reason: "Férias", createdByName: tag } });
    expect(await keys("agenda", "AG_SEM_DESFECHO")).toContain(old.id);
    expect(await keys("agenda", "AG_BLOQUEIO")).toContain(next.id);
    expect((await found("pacotes", "PC_SEM_AUTORIZACAO")).find((i) => i.key === next.id)?.detail).toContain("sem autorização, sem carteirinha");
    const done = await appt(-3, { insuranceId: id.ins });
    expect((await found("convenios", "CV_BLOQUEADO")).find((i) => i.key === done.id)?.detail).toContain("Falta a autorização");
    // Atendimento de convênio não é cobrado no caixa
    expect(await keys("caixa", "CX_SEM_RECEBER")).not.toContain(done.id);
  });

  it("satisfação e cadastro: nota baixa, mensagem parada, espera na recepção, menor sem responsável", async () => {
    const bad = await appt(-8, { npsScore: 3, npsAt: now, npsComment: "demorou" });
    const msg = await db.inboundMessage.create({ data: { providerId: tag, from: "5516999990000", patientId: id.p, text: "Alguém?", intent: "OUTRO", receivedAt: new Date(now.getTime() - 3 * 3_600_000) } });
    const recent = await db.inboundMessage.create({ data: { providerId: `${tag}b`, from: "5516999990000", patientId: id.p, text: "Oi", intent: "OUTRO", receivedAt: now } });
    expect(await keys("satisfacao", "ST_NOTA_BAIXA")).toContain(bad.id);
    expect(await keys("satisfacao", "ST_MENSAGEM")).toContain(msg.id);
    expect(await keys("satisfacao", "ST_MENSAGEM")).not.toContain(recent.id);
    const noon = spDateTime(today, "12:00");
    const waiting = await db.appointment.create({ data: { patientId: id.p, professionalId: id.pro, roomId: id.room, serviceId: id.svc, startsAt: noon, endsAt: new Date(noon.getTime() + 25 * 60_000), priceCents: 0, status: "CONFIRMADO", arrivedAt: new Date(noon.getTime() - 40 * 60_000) } });
    const at = async (min: number) => (await CHECKS.satisfacao({ today, now: new Date(noon.getTime() + min * 60_000) })).find((g) => g.check === "ST_ESPERANDO")!.items.map((i) => i.key);
    // Chegou 40 min antes: a espera só conta depois do horário marcado
    expect(await at(10)).not.toContain(waiting.id);
    expect(await at(20)).toContain(waiting.id);
    expect(await keys("cadastro", "CD_MENOR")).toContain(id.p);
    expect(await keys("cadastro", "CD_SEM_CONTATO")).toContain(id.p);
  });

  it("conferido some da lista; se um agente falhar, os outros seguem e a falha aparece", async () => {
    const item = (await found("satisfacao", "ST_NOTA_BAIXA")).find((i) => i.label.includes(tag))!;
    await db.agentReview.create({ data: { key: `ST_NOTA_BAIXA:${item.key}`, stamp: "3", note: "liguei", byName: tag } });
    const [r] = await runAgents("SECRETARIA", now, "satisfacao");
    expect(r.groups.flatMap((g) => (g.check === "ST_NOTA_BAIXA" ? g.items.map((i) => i.key) : []))).not.toContain(item.key);
    expect(r.reviewed.map((i) => i.key)).toContain(item.key);

    const spy = vi.spyOn(CHECKS, "agenda").mockRejectedValue(new Error("banco"));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const all = await runAgents("SECRETARIA", now);
    spy.mockRestore();
    log.mockRestore();
    expect(all.map((x) => [x.agent.key, x.failed])).toEqual([["caixa", false], ["pacotes", false], ["agenda", true], ["satisfacao", false], ["cadastro", false]]);
  });
});
