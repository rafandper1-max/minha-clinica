import "server-only";
import type { Prisma, PrismaClient } from "@prisma/client";
import { checkBilling, lightOf, type Issue, type Light } from "./antiglosa";
import { claimMoney, type ClaimMoney } from "./conciliation";
import { db } from "./db";
import { addDays, brl, dayRangeSP, fmtDay, todaySP } from "./format";
import { isParticular } from "./pricing";

/** Faturamento de convênios: o que há para faturar, lotes, recebimentos e glosas. Nada é enviado nem pago sozinho. */
type Client = PrismaClient | Prisma.TransactionClient;

/** Erro com texto para mostrar a quem está usando. */
export class BillingError extends Error {}

const iso = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
export const DEFAULT_PAYMENT_DAYS = 30;

/* ============================ A faturar + antiglosa ============================ */

export type BillableRow = {
  id: string;
  date: string;
  startsAt: Date;
  patientId: string;
  patient: string;
  professional: string;
  service: string;
  insuranceId: string;
  insurance: string;
  billedCents: number;
  contractedCents: number | null;
  procedureCode: string | null;
  guideNumber: string | null;
  authorizationNumber: string | null;
  authorizedOn: string | null;
  authorizedUntil: string | null;
  documents: string[];
  requiredDocuments: string[];
  /** O que vem da autorização aberta na ficha: usado quando o atendimento não tem dado próprio */
  inherited: { number: string | null; from: string | null; until: string | null };
  scheduledCents: number;
  reviewNote: string | null;
  reviewedByName: string | null;
  issues: Issue[];
  light: Light;
};

type BillableFilter = { insuranceId?: string; from?: string; to?: string; ids?: string[] };

const REALIZED = (f: BillableFilter): Prisma.AppointmentWhereInput => ({
  status: "REALIZADO",
  insuranceId: f.insuranceId ?? { not: null },
  // Pacote particular ou cortesia: quem paga não é o convênio
  OR: [{ packageId: null }, { package: { origin: "CONVENIO" } }],
  ...(f.ids ? { id: { in: f.ids } } : {}),
  ...(f.from || f.to ? { startsAt: { ...(f.from ? { gte: dayRangeSP(f.from).start } : {}), ...(f.to ? { lt: dayRangeSP(f.to).end } : {}) } } : {}),
});

/** Atendimentos realizados por convênio com a conferência antiglosa. Por padrão só os que não estão em nenhum lote. */
export async function billableRows(f: BillableFilter, client: Client = db, opts: { includeClaimed?: boolean; today?: string } = {}): Promise<BillableRow[]> {
  const today = opts.today ?? todaySP();
  const found = await client.appointment.findMany({
    where: { ...REALIZED(f), ...(opts.includeClaimed ? {} : { claims: { none: { removedAt: null } } }) },
    include: {
      patient: { select: { name: true, insurances: true } },
      professional: { select: { name: true } },
      service: true,
      insurance: { include: { contract: true } },
      package: { include: { service: { select: { name: true } }, appointments: { where: { status: "REALIZADO" }, select: { startsAt: true } } } },
      billingCheck: true,
      cashEntries: { where: { type: "ENTRADA", status: "REALIZADO" }, select: { amountCents: true } },
    },
    orderBy: { startsAt: "asc" },
  });
  const appts = found.filter((a) => !isParticular(a.insurance!.name));
  if (!appts.length) return [];

  const numbers = [...new Set(appts.flatMap((a) => a.billingCheck?.authorizationNumber ?? []))];
  const [prices, sameNumber, sameDay] = await Promise.all([
    client.insurancePrice.findMany({ where: { active: true, insuranceId: { in: [...new Set(appts.map((a) => a.insuranceId!))] } } }),
    // Autorização digitada no próprio atendimento: conta as sessões com o mesmo número
    numbers.length
      ? client.billingCheck.findMany({ where: { authorizationNumber: { in: numbers }, appointment: { status: "REALIZADO" } }, select: { authorizationNumber: true, appointment: { select: { startsAt: true, insuranceId: true, patientId: true } } } })
      : Promise.resolve([]),
    client.appointment.findMany({
      where: {
        status: "REALIZADO", insuranceId: { not: null }, patientId: { in: [...new Set(appts.map((a) => a.patientId))] },
        startsAt: { gte: dayRangeSP(todaySP(appts[0].startsAt)).start, lt: dayRangeSP(todaySP(appts[appts.length - 1].startsAt)).end },
      },
      select: { patientId: true, serviceId: true, insuranceId: true, startsAt: true },
    }),
  ]);
  const priceOf = new Map(prices.map((p) => [`${p.insuranceId}|${p.serviceId}`, p]));
  const dayKey = (a: { patientId: string; serviceId: string; insuranceId: string | null; startsAt: Date }) => `${a.patientId}|${a.serviceId}|${a.insuranceId}|${todaySP(a.startsAt)}`;
  const perDay = new Map<string, number>();
  for (const a of sameDay) perDay.set(dayKey(a), (perDay.get(dayKey(a)) ?? 0) + 1);

  return appts.map((a) => {
    const insurance = a.insurance!;
    const check = a.billingCheck;
    const price = priceOf.get(`${insurance.id}|${a.serviceId}`) ?? null;
    // A autorização do paciente só serve se for deste convênio
    const pkg = a.package && a.package.insuranceId === insurance.id ? a.package : null;
    const own = check?.authorizationNumber && check.authorizationNumber !== pkg?.authorization ? check.authorizationNumber : null;
    const useP = own ? null : pkg;
    const cards = a.patient.insurances.filter((x) => x.providerId === insurance.id);
    const date = todaySP(a.startsAt);
    // Mais de uma carteirinha (renovação): vale a que cobria o dia do atendimento
    const card = cards.find((x) => !x.validUntil || iso(x.validUntil)! >= date) ?? cards[0];
    const documents = check?.documents ?? [];
    const billedCents = check?.billedCents ?? a.priceCents;
    const procedureCode = price?.procedureCode ?? a.service.tussCode ?? null;
    const authorization = {
      number: own ?? useP?.authorization ?? null,
      from: iso(check?.authorizedOn) ?? iso(useP?.startsOn),
      until: iso(check?.authorizedUntil) ?? iso(useP?.expiresOn),
      serviceId: useP?.serviceId ?? null,
      serviceName: useP?.service.name ?? null,
      sessions: useP?.sessionsTotal ?? null,
      canceled: useP?.status === "CANCELADO",
      position: own
        ? sameNumber.filter((n) => n.authorizationNumber === own && n.appointment.insuranceId === insurance.id && n.appointment.patientId === a.patientId && n.appointment.startsAt <= a.startsAt).length
        : (useP?.appointments.filter((x) => x.startsAt <= a.startsAt).length ?? 1),
    };
    const guideNumber = check?.guideNumber ?? useP?.authorization ?? null;
    const issues = checkBilling({
      today, date, billedCents, serviceId: a.serviceId,
      contract: insurance.contract,
      price, procedureCode,
      card: card ? { number: card.cardNumber, validUntil: iso(card.validUntil) } : null,
      guideNumber, authorization, documents,
      sameDayDuplicate: (perDay.get(dayKey(a)) ?? 0) > 1,
      paidByPatientCents: a.cashEntries.reduce((s, e) => s + e.amountCents, 0),
      reviewedCodes: check?.reviewedCodes ?? [],
    });
    return {
      id: a.id, date, startsAt: a.startsAt, patientId: a.patientId, patient: a.patient.name, professional: a.professional.name,
      service: a.service.name, insuranceId: insurance.id, insurance: insurance.name,
      billedCents, contractedCents: price?.priceCents ?? null, procedureCode, guideNumber,
      authorizationNumber: authorization.number, authorizedOn: authorization.from, authorizedUntil: authorization.until,
      documents, requiredDocuments: insurance.contract?.requiredDocuments ?? [],
      inherited: { number: pkg?.authorization ?? null, from: iso(pkg?.startsOn), until: iso(pkg?.expiresOn) }, scheduledCents: a.priceCents,
      reviewNote: check?.reviewNote ?? null, reviewedByName: check?.reviewedByName ?? null,
      issues, light: lightOf(issues),
    };
  });
}

/* ============================ Lotes ============================ */

const lockBatch = (tx: Prisma.TransactionClient, id: string) => tx.$queryRaw`SELECT id FROM "InsuranceBatch" WHERE id = ${id} FOR UPDATE`;
const list = (rows: BillableRow[]) => rows.slice(0, 3).map((r) => `${r.patient} (${fmtDay(new Date(r.date))})`).join(", ") + (rows.length > 3 ? ` e mais ${rows.length - 3}` : "");
const isUnique = (e: unknown) => (e as { code?: string })?.code === "P2002";

/** Monta um lote de um convênio. Só entram atendimentos verdes: a conferência é refeita aqui. */
export async function createBatch(input: { insuranceId: string; appointmentIds: string[]; notes?: string | null; by: string }) {
  const ids = [...new Set(input.appointmentIds)];
  if (!ids.length) throw new BillingError("Escolha ao menos um atendimento para o lote.");
  try {
    return await db.$transaction(async (tx) => {
      const rows = await billableRows({ insuranceId: input.insuranceId, ids }, tx);
      if (rows.length !== ids.length) throw new BillingError("Algum atendimento escolhido já está em outro lote ou mudou. Atualize a página.");
      const blocked = rows.filter((r) => r.light !== "verde");
      if (blocked.length) throw new BillingError(`Há pendência em ${list(blocked)}. Resolva antes de montar o lote.`);
      return tx.insuranceBatch.create({
        data: {
          insuranceId: input.insuranceId, notes: input.notes, createdByName: input.by,
          claims: {
            create: rows.map((r) => ({
              appointmentId: r.id, contractedCents: r.contractedCents!, billedCents: r.billedCents,
              procedureCode: r.procedureCode, guideNumber: r.guideNumber, authorizationNumber: r.authorizationNumber,
            })),
          },
        },
        include: { claims: true, insurance: true },
      });
    });
  } catch (e) {
    if (isUnique(e)) throw new BillingError("Algum atendimento escolhido acabou de entrar em outro lote. Atualize a página.");
    throw e;
  }
}

/** Registra que o lote foi enviado ao convênio (o envio é feito fora do sistema) e lança o valor a receber. */
export async function sendBatch(input: { batchId: string; sentAt: string; dueDate?: string | null; protocol?: string | null; userId: string }) {
  if (input.sentAt > todaySP()) throw new BillingError("A data de envio não pode ser no futuro.");
  return db.$transaction(async (tx) => {
    await lockBatch(tx, input.batchId);
    const b = await tx.insuranceBatch.findUnique({ where: { id: input.batchId }, include: { insurance: { include: { contract: true } }, claims: { where: { removedAt: null } } } });
    if (!b) throw new BillingError("Lote não encontrado.");
    if (b.status !== "ABERTO") throw new BillingError("Este lote já foi enviado ou cancelado.");
    if (!b.claims.length) throw new BillingError("O lote está vazio.");
    // Ficha, guia ou tabela podem ter mudado desde a montagem: confere de novo
    const rows = await billableRows({ insuranceId: b.insuranceId, ids: b.claims.map((c) => c.appointmentId) }, tx, { includeClaimed: true, today: input.sentAt });
    if (rows.length !== b.claims.length) throw new BillingError("Há atendimento neste lote que não está mais como realizado neste convênio. Retire-o do lote.");
    const blocked = rows.filter((r) => r.light !== "verde");
    if (blocked.length) throw new BillingError(`Surgiu pendência em ${list(blocked)}. Retire do lote ou corrija antes de enviar.`);
    // O que vai ao convênio é o que foi conferido agora
    for (const r of rows) {
      await tx.insuranceClaim.updateMany({
        where: { batchId: b.id, appointmentId: r.id, removedAt: null },
        data: { contractedCents: r.contractedCents!, billedCents: r.billedCents, procedureCode: r.procedureCode, guideNumber: r.guideNumber, authorizationNumber: r.authorizationNumber },
      });
    }
    const dueDate = input.dueDate ?? addDays(input.sentAt, b.insurance.contract?.paymentTermDays ?? DEFAULT_PAYMENT_DAYS);
    if (dueDate < input.sentAt) throw new BillingError("A previsão de pagamento não pode ser antes do envio.");
    await tx.insuranceBatch.update({ where: { id: b.id }, data: { status: "ENVIADO", sentAt: new Date(input.sentAt), dueDate: new Date(dueDate), protocol: input.protocol } });
    const totalCents = rows.reduce((s, r) => s + r.billedCents, 0);
    await syncForecast(tx, b.id, input.userId);
    return { number: b.number, insurance: b.insurance.name, totalCents, dueDate };
  }, { timeout: 20_000 });
}

/** Mantém um único lançamento previsto por lote, com o que ainda falta receber. */
async function syncForecast(tx: Prisma.TransactionClient, batchId: string, userId: string) {
  const b = await tx.insuranceBatch.findUniqueOrThrow({
    where: { id: batchId },
    include: { insurance: true, claims: { where: { removedAt: null }, include: PAYMENTS }, cashEntries: { where: { receipt: null } } },
  });
  const open = b.status === "ENVIADO" ? b.claims.reduce((s, c) => s + moneyOf({ ...c, batch: b }).pendingCents, 0) : 0;
  const entry = b.cashEntries[0];
  if (entry) {
    // Zerou: mantém o último valor no histórico, como cancelado
    await tx.cashEntry.update({ where: { id: entry.id }, data: open > 0 ? { amountCents: open, status: "PREVISTO", dueDate: b.dueDate! } : { status: "CANCELADO" } });
  } else if (open > 0) {
    await tx.cashEntry.create({
      data: { type: "ENTRADA", category: "Convênios", description: `${b.insurance.name} · lote ${b.number}`, amountCents: open, dueDate: b.dueDate!, batchId, createdById: userId },
    });
  }
}

export async function removeClaim(claimId: string) {
  return db.$transaction(async (tx) => {
    const found = await tx.insuranceClaim.findUnique({ where: { id: claimId } });
    if (!found) throw new BillingError("Item não encontrado.");
    await lockBatch(tx, found.batchId);
    const c = await tx.insuranceClaim.findUniqueOrThrow({ where: { id: claimId }, include: { batch: true } });
    if (c.removedAt) throw new BillingError("Este atendimento já foi retirado.");
    if (c.batch.status !== "ABERTO") throw new BillingError("O lote já foi enviado: registre o recebimento ou a glosa.");
    await tx.insuranceClaim.update({ where: { id: claimId }, data: { removedAt: new Date() } });
    return c;
  });
}

/** Cancela o lote (inclusive enviado, se o convênio devolveu) e devolve os atendimentos para "a faturar". */
export async function cancelBatch(batchId: string, userId: string) {
  return db.$transaction(async (tx) => {
    await lockBatch(tx, batchId);
    const b = await tx.insuranceBatch.findUnique({ where: { id: batchId }, include: { receipts: { where: { canceledAt: null } } } });
    if (!b) throw new BillingError("Lote não encontrado.");
    if (b.status === "CANCELADO") throw new BillingError("Este lote já está cancelado.");
    if (b.receipts.length) throw new BillingError("Este lote já tem recebimento. Estorne o recebimento antes de cancelar.");
    await tx.insuranceClaim.updateMany({ where: { batchId, removedAt: null }, data: { removedAt: new Date() } });
    await tx.insuranceBatch.update({ where: { id: batchId }, data: { status: "CANCELADO" } });
    await syncForecast(tx, batchId, userId);
    return b;
  });
}

/* ============================ Recebimentos e glosas ============================ */

export type ReceiptItem = { claimId: string; paidCents: number; glosaCents: number; glosaReason?: string | null };

/** Registra o que o convênio pagou (demonstrativo). Quem usa informa item a item; o sistema aponta as diferenças. */
export async function registerReceipt(input: { batchId: string; receivedAt: string; method?: string | null; reference?: string | null; items: ReceiptItem[]; userId: string; by: string }) {
  if (input.receivedAt > todaySP()) throw new BillingError("A data do recebimento não pode ser no futuro.");
  return db.$transaction(async (tx) => {
    await lockBatch(tx, input.batchId);
    const b = await tx.insuranceBatch.findUnique({ where: { id: input.batchId }, include: { insurance: true, claims: { where: { removedAt: null }, include: PAYMENTS } } });
    if (!b) throw new BillingError("Lote não encontrado.");
    if (b.status !== "ENVIADO") throw new BillingError("Registre o envio do lote antes do recebimento.");
    const claims = new Map(b.claims.map((c) => [c.id, c]));
    if (new Set(input.items.map((i) => i.claimId)).size !== input.items.length) throw new BillingError("Atendimento repetido no recebimento.");
    for (const it of input.items) {
      const c = claims.get(it.claimId);
      if (!c) throw new BillingError("Atendimento não pertence a este lote.");
      if (it.paidCents < 0 || it.glosaCents < 0) throw new BillingError("Valores não podem ser negativos.");
      const left = Math.max(0, c.billedCents - paidOf(c) - it.paidCents);
      if (it.glosaCents > left) throw new BillingError(`Glosa maior que o valor em aberto (${brl(left)}).`);
      if (it.glosaCents > 0 && !it.glosaReason) throw new BillingError("Informe o motivo da glosa.");
    }
    const paying = input.items.filter((i) => i.paidCents > 0);
    const glosas = input.items.filter((i) => i.glosaCents > 0);
    if (!paying.length && !glosas.length) throw new BillingError("Informe ao menos um valor recebido ou uma glosa.");
    const totalCents = paying.reduce((s, i) => s + i.paidCents, 0);
    if (paying.length) {
      const cash = await tx.cashEntry.create({
        data: {
          type: "ENTRADA", category: "Convênios", description: `${b.insurance.name} · recebimento do lote ${b.number}`, amountCents: totalCents,
          dueDate: new Date(input.receivedAt), paidAt: new Date(input.receivedAt), status: "REALIZADO", method: input.method, batchId: b.id, createdById: input.userId,
        },
      });
      await tx.insuranceReceipt.create({
        data: {
          batchId: b.id, receivedAt: new Date(input.receivedAt), totalCents, method: input.method, reference: input.reference, cashEntryId: cash.id, createdByName: input.by,
          items: { create: paying.map((i) => ({ claimId: i.claimId, paidCents: i.paidCents })) },
        },
      });
    }
    for (const g of glosas) {
      const c = claims.get(g.claimId)!;
      // O que já foi recuperado de uma glosa anterior continua contando no histórico
      const paidNow = paying.find((i) => i.claimId === g.claimId)?.paidCents ?? 0;
      const recovered = Math.max(0, c.glosaCents - Math.max(0, c.billedCents - paidOf(c) - paidNow));
      await tx.insuranceClaim.update({
        where: { id: g.claimId },
        data: { glosaCents: recovered + g.glosaCents, glosaReason: g.glosaReason, glosaStatus: c.glosaStatus === "EM_RECURSO" ? "EM_RECURSO" : "IDENTIFICADA" },
      });
    }
    await syncForecast(tx, b.id, input.userId);
    return { number: b.number, totalCents, glosaCents: glosas.reduce((s, g) => s + g.glosaCents, 0) };
  }, { timeout: 20_000 });
}

/** Desfaz um recebimento lançado errado: o valor sai do caixa e volta a ficar em aberto. */
export async function reverseReceipt(receiptId: string, by: string, userId: string) {
  return db.$transaction(async (tx) => {
    const found = await tx.insuranceReceipt.findUnique({ where: { id: receiptId } });
    if (!found) throw new BillingError("Recebimento não encontrado.");
    await lockBatch(tx, found.batchId);
    const done = await tx.insuranceReceipt.updateMany({ where: { id: receiptId, canceledAt: null }, data: { canceledAt: new Date(), canceledByName: by } });
    if (!done.count) throw new BillingError("Este recebimento já foi estornado.");
    if (found.cashEntryId) await tx.cashEntry.update({ where: { id: found.cashEntryId }, data: { status: "CANCELADO" } });
    await syncForecast(tx, found.batchId, userId);
    return found;
  });
}

/** Trata a glosa: valor, motivo e andamento (a tratar, em recurso, aceita como perda). Valor zero retira a glosa. */
export async function updateGlosa(input: { claimId: string; openCents: number; reason: string | null; status: "IDENTIFICADA" | "EM_RECURSO" | "ACEITA"; note: string | null; userId: string }) {
  return db.$transaction(async (tx) => {
    const found = await tx.insuranceClaim.findUnique({ where: { id: input.claimId } });
    if (!found) throw new BillingError("Item não encontrado.");
    await lockBatch(tx, found.batchId);
    const c = await tx.insuranceClaim.findUniqueOrThrow({ where: { id: input.claimId }, include: { batch: true, ...PAYMENTS } });
    if (c.removedAt || c.batch.status !== "ENVIADO") throw new BillingError("Só há glosa em lote enviado.");
    const left = Math.max(0, c.billedCents - paidOf(c));
    if (input.openCents < 0 || input.openCents > left) throw new BillingError(`A glosa não pode passar do valor em aberto (${brl(left)}).`);
    if (input.openCents > 0 && !input.reason) throw new BillingError("Informe o motivo da glosa.");
    const glosaCents = Math.max(0, c.glosaCents - left) + input.openCents;
    await tx.insuranceClaim.update({
      where: { id: c.id },
      data: glosaCents ? { glosaCents, glosaReason: input.reason ?? c.glosaReason, glosaStatus: input.status, glosaNote: input.note } : { glosaCents: 0, glosaReason: null, glosaStatus: null, glosaNote: null },
    });
    await syncForecast(tx, c.batchId, input.userId);
    return c;
  });
}

/* ============================ Conciliação e relatórios ============================ */

const PAYMENTS = { payments: { where: { receipt: { canceledAt: null } }, select: { paidCents: true, receipt: { select: { receivedAt: true } } } } } satisfies Prisma.InsuranceClaimInclude;
type Paid = { payments: { paidCents: number }[] };
export const paidOf = (c: Paid) => c.payments.reduce((s, p) => s + p.paidCents, 0);

export function moneyOf(
  c: Paid & { billedCents: number; glosaCents: number; glosaStatus: "IDENTIFICADA" | "EM_RECURSO" | "ACEITA" | null; batch: { status: "ABERTO" | "ENVIADO" | "CANCELADO"; dueDate: Date | null } },
  today = todaySP(),
): ClaimMoney & { paidCents: number } {
  const paidCents = paidOf(c);
  return { paidCents, ...claimMoney({ batchStatus: c.batch.status, dueDate: iso(c.batch.dueDate), billedCents: c.billedCents, paidCents, glosaCents: c.glosaCents, glosaStatus: c.glosaStatus }, today) };
}

export type ConciliationRow = {
  appointmentId: string;
  claimId: string | null;
  batchId: string | null;
  batchNumber: number | null;
  date: string;
  patientId: string;
  patient: string;
  service: string;
  professional: string;
  insuranceId: string;
  insurance: string;
  sentAt: string | null;
  dueDate: string | null;
  lastPaidAt: string | null;
  contractedCents: number;
  billedCents: number;
  paidCents: number;
  glosaCents: number;
  glosaReason: string | null;
  glosaStatus: "IDENTIFICADA" | "EM_RECURSO" | "ACEITA" | null;
  glosaNote: string | null;
  /** O atendimento deixou de ser "realizado" depois de faturado */
  changed: boolean;
} & ClaimMoney;

/** Todo atendimento realizado por convênio no período (data do atendimento), faturado ou não, com a situação do dinheiro. */
export async function conciliationRows(f: { insuranceId?: string; from: string; to: string }): Promise<ConciliationRow[]> {
  const today = todaySP();
  const [unbilled, claims] = await Promise.all([
    billableRows(f),
    db.insuranceClaim.findMany({
      where: {
        removedAt: null,
        batch: f.insuranceId ? { insuranceId: f.insuranceId } : {},
        appointment: { startsAt: { gte: dayRangeSP(f.from).start, lt: dayRangeSP(f.to).end } },
      },
      include: { ...PAYMENTS, batch: { include: { insurance: true } }, appointment: { include: { patient: { select: { name: true } }, service: { select: { name: true } }, professional: { select: { name: true } } } } },
    }),
  ]);
  const rows: ConciliationRow[] = [
    ...unbilled.map((r): ConciliationRow => ({
      appointmentId: r.id, claimId: null, batchId: null, batchNumber: null, date: r.date, patientId: r.patientId, patient: r.patient, service: r.service,
      professional: r.professional, insuranceId: r.insuranceId, insurance: r.insurance, sentAt: null, dueDate: null, lastPaidAt: null,
      contractedCents: r.contractedCents ?? r.billedCents, billedCents: 0, paidCents: 0, glosaCents: 0, glosaReason: null, glosaStatus: null, glosaNote: null, changed: false,
      situation: "NAO_FATURADO", pendingCents: 0, openGlosaCents: 0, lostCents: 0, recoveredCents: 0,
    })),
    ...claims.map((c): ConciliationRow => ({
      appointmentId: c.appointmentId, claimId: c.id, batchId: c.batchId, batchNumber: c.batch.number, date: todaySP(c.appointment.startsAt),
      patientId: c.appointment.patientId, patient: c.appointment.patient.name, service: c.appointment.service.name, professional: c.appointment.professional.name,
      insuranceId: c.batch.insuranceId, insurance: c.batch.insurance.name, sentAt: iso(c.batch.sentAt), dueDate: iso(c.batch.dueDate),
      lastPaidAt: c.payments.map((p) => iso(p.receipt.receivedAt)!).sort().at(-1) ?? null,
      contractedCents: c.contractedCents, billedCents: c.billedCents, glosaCents: c.glosaCents, glosaReason: c.glosaReason, glosaStatus: c.glosaStatus, glosaNote: c.glosaNote,
      changed: c.appointment.status !== "REALIZADO",
      ...moneyOf(c, today),
    })),
  ];
  return rows.sort((a, b) => a.date.localeCompare(b.date) || a.patient.localeCompare(b.patient));
}

export type InsuranceSummary = {
  insuranceId: string; insurance: string;
  count: number; contractedCents: number;
  unbilledCount: number; unbilledCents: number;
  billedCents: number; paidCents: number; pendingCents: number; lateCents: number;
  glosaCents: number; openGlosaCents: number; lostCents: number; recoveredCents: number;
};

/** Totais por convênio. Faturado = lotes já enviados; o que está em lote aberto conta como ainda não faturado. */
export function summarize(rows: ConciliationRow[]): InsuranceSummary[] {
  const by = new Map<string, InsuranceSummary>();
  for (const r of rows) {
    const s = by.get(r.insuranceId) ?? {
      insuranceId: r.insuranceId, insurance: r.insurance, count: 0, contractedCents: 0, unbilledCount: 0, unbilledCents: 0, billedCents: 0, paidCents: 0,
      pendingCents: 0, lateCents: 0, glosaCents: 0, openGlosaCents: 0, lostCents: 0, recoveredCents: 0,
    };
    s.count++;
    s.contractedCents += r.contractedCents;
    if (r.situation === "NAO_FATURADO" || r.situation === "EM_LOTE") {
      s.unbilledCount++;
      s.unbilledCents += r.billedCents || r.contractedCents;
    } else {
      s.billedCents += r.billedCents;
      s.paidCents += r.paidCents;
      s.pendingCents += r.pendingCents;
      if (r.situation === "ATRASADO") s.lateCents += r.pendingCents;
      s.glosaCents += r.glosaCents;
      s.openGlosaCents += r.openGlosaCents;
      s.lostCents += r.lostCents;
      s.recoveredCents += r.recoveredCents;
    }
    by.set(r.insuranceId, s);
  }
  return [...by.values()].sort((a, b) => a.insurance.localeCompare(b.insurance));
}
