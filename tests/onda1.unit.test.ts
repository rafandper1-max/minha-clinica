import { describe, expect, it } from "vitest";
import { renewalReason, cardExpiry } from "@/lib/renewals";
import { occupancyGrid, occupancyRate } from "@/lib/occupancy";
import { brlExtenso, defaultPayer, isPrivateCharge, totalsByMethod } from "@/lib/cashier-rules";
import { canAnswer } from "@/lib/patient-reply";
import { fillTemplate, DEFAULT_TEMPLATES, OLD_DEFAULT_BODIES } from "@/lib/whatsapp";
import { confirmToken, readConfirmToken } from "@/lib/confirm-link";
import { can } from "@/lib/permissions";
import fs from "node:fs";

const bal = (total: number, used: number, scheduled: number) => ({ total, used, scheduled, available: Math.max(0, total - used - scheduled), remaining: Math.max(0, total - used) });

describe("fila de renovação", () => {
  const today = "2027-03-10";
  it("pacote com saldo folgado não entra", () => {
    expect(renewalReason({ status: "ATIVO", expiresOn: null }, bal(10, 3, 2), today)).toBeNull();
  });
  it("restando 2 ou menos sessões entra como acabando", () => {
    expect(renewalReason({ status: "ATIVO", expiresOn: null }, bal(10, 8, 1), today)?.code).toBe("ACABANDO");
    expect(renewalReason({ status: "ATIVO", expiresOn: null }, bal(10, 9, 1), today)?.label).toBe("Resta 1 sessão");
  });
  it("esgotado recentemente entra; antigo não", () => {
    expect(renewalReason({ status: "ATIVO", expiresOn: null, lastUseOn: "2027-03-01" }, bal(4, 4, 0), today)?.code).toBe("ESGOTADO");
    expect(renewalReason({ status: "ATIVO", expiresOn: null, lastUseOn: "2026-12-01" }, bal(4, 4, 0), today)).toBeNull();
  });
  it("validade em até 15 dias e vencido há até 30 dias", () => {
    expect(renewalReason({ status: "ATIVO", expiresOn: new Date("2027-03-20") }, bal(10, 2, 2), today)?.code).toBe("VENCENDO");
    expect(renewalReason({ status: "ATIVO", expiresOn: new Date("2027-04-30") }, bal(10, 2, 2), today)).toBeNull();
    expect(renewalReason({ status: "ATIVO", expiresOn: new Date("2027-03-01") }, bal(10, 2, 0), today)?.code).toBe("VENCIDO");
  });
  it("cancelado nunca entra", () => {
    expect(renewalReason({ status: "CANCELADO", expiresOn: null }, bal(10, 9, 0), today)).toBeNull();
  });
  it("carteirinha vencendo em até 30 dias", () => {
    expect(cardExpiry(new Date("2027-03-25"), today)?.label).toBe("Carteirinha vence em 15 dia(s)");
    expect(cardExpiry(new Date("2027-06-25"), today)).toBeNull();
    expect(cardExpiry(new Date("2027-03-05"), today)?.label).toBe("Carteirinha venceu há 5 dia(s)");
  });
});

describe("ocupação", () => {
  const open = { startMin: 8 * 60, endMin: 12 * 60 };
  it("calcula % por hora e dia com várias salas", () => {
    const busy = [
      { date: "2027-03-08", startMin: 8 * 60, endMin: 9 * 60 },
      { date: "2027-03-08", startMin: 8 * 60 + 30, endMin: 9 * 60 },
    ];
    const g = occupancyGrid(busy, ["2027-03-08", "2027-03-09"], open, 2);
    expect(g.map((r) => r.hour)).toEqual([8, 9, 10, 11]);
    expect(g[0].pct).toEqual([75, 0]);
  });
  it("taxa de ocupação do período", () => {
    expect(occupancyRate([{ date: "x", startMin: 8 * 60, endMin: 10 * 60 }], 1, open)).toBe(50);
    expect(occupancyRate([], 0, open)).toBe(0);
  });
});

describe("caixa", () => {
  it("só cobra no check-out particular avulso com preço", () => {
    expect(isPrivateCharge({ packageId: null, insuranceId: null, priceCents: 15000 })).toBe(true);
    expect(isPrivateCharge({ packageId: "p", insuranceId: null, priceCents: 15000 })).toBe(false);
    expect(isPrivateCharge({ packageId: null, insuranceId: "c", priceCents: 15000 })).toBe(false);
    expect(isPrivateCharge({ packageId: null, insuranceId: null, priceCents: 0 })).toBe(false);
  });
  it("pagador padrão: responsável financeiro, depois legal, depois o paciente", () => {
    const p = { name: "Ana", cpf: "1" };
    expect(defaultPayer(p, [])).toEqual({ name: "Ana", cpf: "1" });
    expect(defaultPayer(p, [{ name: "Mãe", cpf: "2", isLegal: true, isFinancial: false }, { name: "Pai", cpf: "3", isLegal: false, isFinancial: true }])).toEqual({ name: "Pai", cpf: "3" });
  });
  it("soma por forma de pagamento", () => {
    expect(totalsByMethod([{ method: "PIX", amountCents: 100 }, { method: "PIX", amountCents: 50 }, { method: null, amountCents: 7 }])).toEqual({ PIX: 150, Outros: 7 });
  });
  it("valor por extenso no recibo", () => {
    expect(brlExtenso(15000)).toBe("cento e cinquenta reais");
    expect(brlExtenso(10000)).toBe("cem reais");
    expect(brlExtenso(100)).toBe("um real");
    expect(brlExtenso(15050)).toBe("cento e cinquenta reais e cinquenta centavos");
    expect(brlExtenso(120000)).toBe("mil e duzentos reais");
    expect(brlExtenso(254590)).toBe("dois mil quinhentos e quarenta e cinco reais e noventa centavos");
  });
  it("secretária recebe no caixa mas não vê o painel; só dono e administrador veem o painel", () => {
    expect(can("SECRETARIA", "cashier:receive")).toBe(true);
    expect(can("SECRETARIA", "dashboard:read")).toBe(false);
    expect(can("FINANCEIRO", "dashboard:read")).toBe(false);
    expect(can("ADMINISTRADOR", "dashboard:read")).toBe(true);
    expect(can("FONOAUDIOLOGO", "cashier:receive")).toBe(false);
  });
});

describe("confirmação por link", () => {
  it("assina e confere o código; adulterado é recusado", () => {
    process.env.SESSION_SECRET = "teste-0123456789abcdef0123456789abcdef";
    const t = confirmToken("cabc123def456ghi789");
    expect(readConfirmToken(t)).toBe("cabc123def456ghi789");
    expect(readConfirmToken(t.replace(/.$/, (c) => (c === "A" ? "B" : "A")))).toBeNull();
    expect(readConfirmToken("cabc123def456ghi780." + t.split(".")[1])).toBeNull();
    expect(readConfirmToken("lixo")).toBeNull();
  });
  it("só aceita resposta antes do atendimento e enquanto marcado", () => {
    const now = new Date("2027-03-10T12:00:00Z");
    const future = new Date("2027-03-11T12:00:00Z");
    expect(canAnswer({ status: "AGENDADO", startsAt: future, arrivedAt: null }, now)).toBe(true);
    expect(canAnswer({ status: "CANCELADO", startsAt: future, arrivedAt: null }, now)).toBe(false);
    expect(canAnswer({ status: "CONFIRMADO", startsAt: new Date("2027-03-09T12:00:00Z"), arrivedAt: null }, now)).toBe(false);
  });
  it("modelos usam {link_confirmacao}; sem link o texto continua limpo", () => {
    const body = DEFAULT_TEMPLATES.find((t) => t.key === "lembrete")!.body;
    const v = { paciente: "Ana Souza", data: "2027-03-11", hora: "14:00", profissional: "Dra. Bia", servico: "Fono", sala: "1", clinica: "Instituto" };
    expect(fillTemplate(body, { ...v, link: "https://x/c/abc.def" })).toContain("https://x/c/abc.def");
    expect(fillTemplate(body, v)).not.toMatch(/\{|\s{2}/);
  });
  it("a migração troca só os textos padrão antigos", () => {
    const sql = fs.readFileSync("prisma/migrations/20261215100000_onda1/migration.sql", "utf8");
    expect(sql).toContain(OLD_DEFAULT_BODIES.lembrete);
    expect(sql).toContain(OLD_DEFAULT_BODIES.confirmacao);
  });
});
