/**
 * Convênios FICTÍCIOS: autorizações, conferência antiglosa, lotes, recebimentos e glosas, só sobre os pacientes
 * "DEMO-…" e os convênios "(fictício)". Usado por demo:criar e, sozinho, por demo:convenios.
 */
import type { PrismaClient } from "@prisma/client";
import { addDays, todaySP } from "../src/lib/format";

const TAG = " (fictício)";
const MARCA = "demo-convenios";
const DOC = "Pedido médico";

/** Apaga só lotes de convênios fictícios e as autorizações que este arquivo criou. */
export async function limparConvenios(db: PrismaClient) {
  const batches = (await db.insuranceBatch.findMany({ where: { insurance: { name: { endsWith: TAG } } }, select: { id: true } })).map((b) => b.id);
  const inBatch = { batchId: { in: batches } };
  await db.$transaction([
    db.insuranceReceipt.deleteMany({ where: inBatch }),
    db.cashEntry.deleteMany({ where: inBatch }),
    db.insuranceClaim.deleteMany({ where: inBatch }),
    db.insuranceBatch.deleteMany({ where: { id: { in: batches } } }),
    db.billingCheck.deleteMany({ where: { appointment: { patient: { legacyCode: { startsWith: "DEMO-" } } } } }),
    db.appointment.updateMany({ where: { package: { createdById: MARCA } }, data: { packageId: null } }),
    db.sessionPackage.deleteMany({ where: { createdById: MARCA } }),
  ]);
}

export async function criarConvenios(db: PrismaClient, today = todaySP()) {
  await limparConvenios(db);
  const insurers = await db.insuranceProvider.findMany({ where: { name: { endsWith: TAG } }, include: { prices: { where: { active: true } } }, orderBy: { name: "asc" } });
  let batches = 0;
  let count = 0;
  for (const [k, conv] of insurers.entries()) {
    // Códigos inventados, só para a conferência não parar por falta de código
    for (const [i, p] of conv.prices.entries()) if (!p.procedureCode) await db.insurancePrice.update({ where: { id: p.id }, data: { procedureCode: `DEMO${k + 1}${String(i + 1).padStart(3, "0")}` } });
    const price = new Map(conv.prices.map((p) => [p.serviceId, p.priceCents]));
    const appts = (await db.appointment.findMany({
      where: { insuranceId: conv.id, status: "REALIZADO", patient: { legacyCode: { startsWith: "DEMO-" } }, OR: [{ packageId: null }, { package: { origin: "CONVENIO" } }] },
      include: { service: true }, orderBy: { startsAt: "asc" },
    })).filter((a) => price.has(a.serviceId));
    if (!appts.length) continue;

    // Uma autorização de 10 sessões por paciente e serviço
    const groups = new Map<string, typeof appts>();
    for (const a of appts) groups.set(`${a.patientId}|${a.serviceId}`, [...(groups.get(`${a.patientId}|${a.serviceId}`) ?? []), a]);
    const number = new Map<string, string>();
    let n = 0;
    for (const list of groups.values()) {
      n++;
      const free = list.filter((a) => !a.packageId);
      const auth = `${k + 1}0${String(4200 + n * 37)}`;
      for (const a of list) number.set(a.id, auth);
      if (!free.length) continue;
      const start = addDays(todaySP(list[0].startsAt), -3);
      const pkg = await db.sessionPackage.create({
        data: { patientId: list[0].patientId, serviceId: list[0].serviceId, origin: "CONVENIO", insuranceId: conv.id, authorization: auth, sessionsTotal: 10, startsOn: new Date(start), expiresOn: new Date(addDays(start, 60)), createdById: MARCA },
      });
      await db.appointment.updateMany({ where: { id: { in: free.map((a) => a.id) } }, data: { packageId: pkg.id } });
    }
    for (const [i, a] of appts.entries()) {
      // Preço da tabela no atendimento; 1 em 9 fica com o valor particular e 1 em 7 sem o pedido médico, para mostrar os sinais
      await db.appointment.update({ where: { id: a.id }, data: { priceCents: i % 9 === 4 ? a.service.priceCents : price.get(a.serviceId)! } });
      await db.billingCheck.create({ data: { appointmentId: a.id, documents: i % 7 === 5 ? [] : [DOC] } });
      count++;
    }

    // Dois lotes por convênio com os atendimentos mais antigos: um já pago com diferenças e um aguardando
    const good = appts.filter((_, i) => i % 9 !== 4 && i % 7 !== 5);
    const half = Math.floor(good.length * 0.6);
    const parts = [good.slice(0, Math.ceil(half / 2)), good.slice(Math.ceil(half / 2), half)].filter((p) => p.length >= 2);
    for (const [j, part] of parts.entries()) {
      const last = todaySP(part[part.length - 1].startsAt);
      const sentAt = last < today ? addDays(last, 1) : today;
      const value = (a: (typeof appts)[number]) => price.get(a.serviceId)!;
      const total = part.reduce((s, a) => s + value(a), 0);
      const dueDate = new Date(addDays(sentAt, 30));
      const b = await db.insuranceBatch.create({
        data: {
          insuranceId: conv.id, status: "ENVIADO", sentAt: new Date(sentAt), dueDate, protocol: `DEMO-${k + 1}${j + 1}`, createdByName: `Demonstração${TAG}`,
          claims: { create: part.map((a) => ({ appointmentId: a.id, contractedCents: value(a), billedCents: value(a), procedureCode: a.service.tussCode, guideNumber: number.get(a.id), authorizationNumber: number.get(a.id) })) },
        },
        include: { claims: { orderBy: { appointment: { startsAt: "asc" } } } },
      });
      batches++;
      let open = total;
      if (j === 0) {
        // Demonstrativo: o 1º foi glosado por inteiro, o último veio com R$ 20,00 a menos e sem explicação
        const items = b.claims.map((c, i) => ({ claimId: c.id, paidCents: i === 0 ? 0 : i === b.claims.length - 1 ? c.billedCents - 2000 : c.billedCents })).filter((i) => i.paidCents > 0);
        const paid = items.reduce((s, i) => s + i.paidCents, 0);
        await db.insuranceClaim.update({ where: { id: b.claims[0].id }, data: { glosaCents: b.claims[0].billedCents, glosaReason: k ? "Documentação incompleta" : "Falta de autorização", glosaStatus: k ? "EM_RECURSO" : "IDENTIFICADA" } });
        const cash = await db.cashEntry.create({
          data: { type: "ENTRADA", category: "Convênios", description: `${conv.name} · recebimento do lote ${b.number}`, amountCents: paid, dueDate: new Date(sentAt), paidAt: new Date(sentAt), status: "REALIZADO", method: "Transferência", batchId: b.id, createdById: MARCA },
        });
        await db.insuranceReceipt.create({ data: { batchId: b.id, receivedAt: new Date(sentAt), totalCents: paid, method: "Transferência", cashEntryId: cash.id, createdByName: `Demonstração${TAG}`, items: { create: items } } });
        open -= paid;
      }
      await db.cashEntry.create({ data: { type: "ENTRADA", category: "Convênios", description: `${conv.name} · lote ${b.number}`, amountCents: open, dueDate, batchId: b.id, createdById: MARCA } });
    }
  }
  return { batches, appts: count };
}
