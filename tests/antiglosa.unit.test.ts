import { describe, expect, it } from "vitest";
import { checkBilling, lightOf, type CheckInput } from "@/lib/antiglosa";
import { claimMoney, type ClaimFacts } from "@/lib/conciliation";

const base: CheckInput = {
  today: "2026-12-20", date: "2026-12-10", billedCents: 8500, serviceId: "fono",
  contract: { requiresGuide: true, requiresAuthorization: true, requiresCard: true, authorizationValidityDays: 30, billingDeadlineDays: 60, requiredDocuments: ["Pedido médico"] },
  price: { priceCents: 8500, requiresAuthorization: null, maxSessions: 10 }, procedureCode: "50000470",
  card: { number: "123", validUntil: "2027-01-01" }, guideNumber: "G1",
  authorization: { number: "A1", from: "2026-12-01", until: "2026-12-31", serviceId: "fono", sessions: 10, canceled: false, position: 3 },
  documents: ["Pedido médico"], sameDayDuplicate: false, paidByPatientCents: 0, reviewedCodes: [],
};
const check = (o: Partial<CheckInput> = {}) => { const i = checkBilling({ ...base, ...o }); return { codes: i.map((x) => x.code.split(":")[0]), light: lightOf(i) }; };
const auth = (o: Partial<CheckInput["authorization"]>) => ({ authorization: { ...base.authorization, ...o } });

describe("antiglosa", () => {
  it("tudo certo = verde", () => expect(check()).toEqual({ codes: [], light: "verde" }));

  it.each<[string, Partial<CheckInput>, string]>([
    ["serviço fora da tabela", { price: null, ...auth({ sessions: 10 }) }, "SEM_TABELA"],
    ["sem carteirinha", { card: null }, "SEM_CARTEIRINHA"],
    ["carteirinha vencida no dia", { card: { number: "1", validUntil: "2026-12-09" } }, "CARTEIRINHA_VENCIDA"],
    ["sem guia", { guideNumber: null }, "SEM_GUIA"],
    ["sem autorização", auth({ number: null }), "SEM_AUTORIZACAO"],
    ["autorização vencida", auth({ until: "2026-12-09" }), "AUTORIZACAO_VENCIDA"],
    ["validade calculada pelo contrato", auth({ from: "2026-11-01", until: null }), "AUTORIZACAO_VENCIDA"],
    ["antes da autorização", auth({ from: "2026-12-11" }), "AUTORIZACAO_FUTURA"],
    ["autorização cancelada", auth({ canceled: true }), "AUTORIZACAO_CANCELADA"],
    ["procedimento diferente", auth({ serviceId: "psico" }), "PROCEDIMENTO_DIFERENTE"],
    ["sessões acima do autorizado", auth({ sessions: 2 }), "SESSOES_EXCEDIDAS"],
    ["sessões acima do máximo da tabela", auth({ sessions: 20, position: 11 }), "SESSOES_EXCEDIDAS"],
    ["documento faltando", { documents: [] }, "DOCUMENTOS"],
    ["prazo vencido", { today: "2027-02-09" }, "PRAZO_VENCIDO"],
  ])("%s = vermelho", (_n, o, code) => expect(check(o)).toEqual({ codes: [code], light: "vermelho" }));

  it.each<[string, Partial<CheckInput>, string]>([
    ["valor diferente da tabela", { billedCents: 9000 }, "VALOR"],
    ["sem código", { procedureCode: null }, "SEM_CODIGO"],
    ["duplicado no dia", { sameDayDuplicate: true }, "DUPLICADO"],
    ["paciente já pagou", { paidByPatientCents: 100 }, "PAGO_PACIENTE"],
    ["quantidade desconhecida", { ...auth({ sessions: null }) }, "SEM_QUANTIDADE"],
  ])("%s = amarelo", (_n, o, code) => expect(check(o)).toEqual({ codes: [code], light: "amarelo" }));

  it("limites: último dia da validade e do prazo ainda valem; prazo perto só avisa", () => {
    expect(check(auth({ until: "2026-12-10" })).light).toBe("verde");
    expect(check({ today: "2027-02-08" })).toEqual({ codes: ["PRAZO_PROXIMO"], light: "verde" });
  });
  it("conferência libera o amarelo, mas só daquele dado; vermelho não se libera, exceto prazo", () => {
    expect(check({ billedCents: 9000, reviewedCodes: ["VALOR:9000:8500"] }).light).toBe("verde");
    expect(check({ billedCents: 9500, reviewedCodes: ["VALOR:9000:8500"] }).light).toBe("amarelo");
    expect(check({ guideNumber: null, reviewedCodes: ["SEM_GUIA"] }).light).toBe("vermelho");
    expect(check({ today: "2027-02-09", reviewedCodes: ["PRAZO_VENCIDO"] }).light).toBe("verde");
  });
  it("o serviço pode dispensar a autorização que o contrato exige", () => {
    expect(check({ price: { priceCents: 8500, requiresAuthorization: false, maxSessions: null }, ...auth({ number: null }) }).light).toBe("verde");
  });
});

describe("conciliação", () => {
  const c = (o: Partial<ClaimFacts> = {}) => claimMoney({ batchStatus: "ENVIADO", dueDate: "2026-12-20", billedCents: 10000, paidCents: 0, glosaCents: 0, glosaStatus: null, ...o }, "2026-12-20");
  it.each<[string, Partial<ClaimFacts>, object]>([
    ["no lote aberto", { batchStatus: "ABERTO" }, { situation: "EM_LOTE", pendingCents: 0 }],
    ["no prazo", {}, { situation: "AGUARDANDO", pendingCents: 10000 }],
    ["atrasado", { dueDate: "2026-12-19" }, { situation: "ATRASADO", pendingCents: 10000 }],
    ["parcial", { paidCents: 6000 }, { situation: "PARCIAL", pendingCents: 4000, openGlosaCents: 0 }],
    ["glosa", { paidCents: 6000, glosaCents: 4000, glosaStatus: "IDENTIFICADA" }, { situation: "GLOSA", pendingCents: 4000, openGlosaCents: 4000 }],
    ["recurso", { glosaCents: 10000, glosaStatus: "EM_RECURSO" }, { situation: "EM_RECURSO", pendingCents: 10000 }],
    ["glosa aceita", { paidCents: 6000, glosaCents: 4000, glosaStatus: "ACEITA" }, { situation: "GLOSA_ACEITA", pendingCents: 0, lostCents: 4000 }],
    ["glosa aceita em parte", { paidCents: 5000, glosaCents: 4000, glosaStatus: "ACEITA" }, { situation: "PARCIAL", pendingCents: 1000, lostCents: 4000 }],
    ["glosa recuperada", { paidCents: 10000, glosaCents: 4000, glosaStatus: "EM_RECURSO" }, { situation: "PAGO", recoveredCents: 4000, openGlosaCents: 0 }],
    ["a maior", { paidCents: 11000 }, { situation: "PAGO_A_MAIOR", pendingCents: 0 }],
  ])("%s", (_n, o, out) => expect(c(o)).toMatchObject(out));
});
