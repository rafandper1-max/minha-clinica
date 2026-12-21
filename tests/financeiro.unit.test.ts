import { describe, expect, it } from "vitest";
import { packageBalance, packageSituation } from "@/lib/packages";
import { recurringDates } from "@/lib/recurrence";
import { computePay, fmtHours } from "@/lib/payroll";
import { addMonths, parseMoney, splitInstallments } from "@/lib/money";
import { guessKind } from "@/lib/catalog";
import { can } from "@/lib/permissions";

describe("saldo de pacote", () => {
  it("conta realizadas, faltas e agendadas", () => {
    const b = packageBalance(10, true, [
      { status: "REALIZADO" }, { status: "REALIZADO" }, { status: "FALTOU" }, { status: "AGENDADO" }, { status: "CONFIRMADO" },
      { status: "CANCELADO" }, { status: "REAGENDADO" },
    ]);
    expect(b).toEqual({ total: 10, used: 3, scheduled: 2, available: 5, remaining: 7 });
  });
  it("falta não consome quando o pacote não cobra falta", () => {
    expect(packageBalance(4, false, [{ status: "FALTOU" }]).used).toBe(0);
  });
  it("falta reposta por encaixe não consome (o encaixe consome)", () => {
    const b = packageBalance(4, true, [{ status: "FALTOU", compensatedBy: { status: "AGENDADO" } }, { status: "AGENDADO" }]);
    expect(b.used).toBe(0);
    expect(b.scheduled).toBe(1);
    // Encaixe cancelado: a falta volta a consumir
    expect(packageBalance(4, true, [{ status: "FALTOU", compensatedBy: { status: "CANCELADO" } }]).used).toBe(1);
  });
  it("situação: esgotado e vencido", () => {
    const full = packageBalance(2, true, [{ status: "REALIZADO" }, { status: "REALIZADO" }]);
    expect(packageSituation({ status: "ATIVO", expiresOn: null }, full, "2026-12-15")).toBe("esgotado");
    const some = packageBalance(2, true, []);
    expect(packageSituation({ status: "ATIVO", expiresOn: new Date("2026-12-01") }, some, "2026-12-15")).toBe("vencido");
    expect(packageSituation({ status: "CANCELADO", expiresOn: null }, some)).toBe("cancelado");
  });
});

describe("agendamento recorrente", () => {
  it("toda semana no mesmo dia", () => {
    expect(recurringDates("2026-12-14", { everyWeeks: 1, weekdays: [], count: 3 })).toEqual(["2026-12-14", "2026-12-21", "2026-12-28"]);
  });
  it("segunda e quarta, 4 sessões", () => {
    expect(recurringDates("2026-12-14", { everyWeeks: 1, weekdays: [1, 3], count: 4 })).toEqual(["2026-12-14", "2026-12-16", "2026-12-21", "2026-12-23"]);
  });
  it("quinzenal com data limite", () => {
    expect(recurringDates("2026-12-14", { everyWeeks: 2, weekdays: [], count: 10, until: "2027-01-20" })).toEqual(["2026-12-14", "2026-12-28", "2027-01-11"]);
  });
  it("não repete", () => {
    expect(recurringDates("2026-12-14", { everyWeeks: 0, weekdays: [1], count: 5 })).toEqual(["2026-12-14"]);
  });
  it("1ª data num dia que não está marcado começa no próximo dia escolhido", () => {
    expect(recurringDates("2026-12-15", { everyWeeks: 1, weekdays: [1], count: 2 })).toEqual(["2026-12-21", "2026-12-28"]);
  });
});

describe("pagamento de profissionais", () => {
  const t = (h: number, min: number) => ({ startsAt: new Date(Date.UTC(2026, 11, 1, h)), endsAt: new Date(Date.UTC(2026, 11, 1, h, min)), priceCents: 20000 });
  const appts = [
    { ...t(10, 45), status: "REALIZADO" as const },
    { ...t(11, 50), status: "REALIZADO" as const },
    { ...t(12, 45), status: "FALTOU" as const },
    { ...t(13, 45), status: "CANCELADO" as const },
  ];
  it("por hora: duração dos realizados + horas avulsas", () => {
    const r = computePay({ payModel: "POR_HORA", payRateCents: 6000, payPercent: null, payNoShow: false }, appts, [{ minutes: 60 }]);
    expect(r).toEqual({ appointmentCount: 2, minutes: 155, grossCents: 15500 });
  });
  it("por hora pagando falta", () => {
    const r = computePay({ payModel: "POR_HORA", payRateCents: 6000, payPercent: null, payNoShow: true }, appts);
    expect(r.minutes).toBe(140);
    expect(r.grossCents).toBe(14000);
  });
  it("por atendimento e percentual", () => {
    expect(computePay({ payModel: "POR_ATENDIMENTO", payRateCents: 5000, payPercent: null, payNoShow: false }, appts).grossCents).toBe(10000);
    expect(computePay({ payModel: "PERCENTUAL", payRateCents: null, payPercent: 40, payNoShow: false }, appts).grossCents).toBe(16000);
  });
  it("horas formatadas", () => {
    expect(fmtHours(155)).toBe("2h35");
    expect(fmtHours(120)).toBe("2h");
  });
});

describe("dinheiro e datas", () => {
  it("lê valores em reais", () => {
    expect(parseMoney("1.500,50")).toBe(1500.5);
    expect(parseMoney("R$ 80")).toBe(80);
    expect(parseMoney("")).toBe(0);
  });
  it("soma meses segurando o fim do mês", () => {
    expect(addMonths("2027-01-31", 1)).toBe("2027-02-28");
    expect(addMonths("2026-12-05", 2)).toBe("2027-02-05");
    expect(addMonths("2027-03-01", -3)).toBe("2026-12-01");
  });
  it("parcelas somam o total", () => {
    const p = splitInstallments(100001, 3);
    expect(p.reduce((a, b) => a + b, 0)).toBe(100001);
    expect(p).toEqual([33335, 33333, 33333]);
  });
  it("deduz o tipo do serviço pelo nome", () => {
    expect(guessKind("Sessão de fonoterapia")).toBe("SESSAO");
    expect(guessKind("Avaliação fonoaudiológica")).toBe("AVALIACAO");
    expect(guessKind("Audiometria")).toBe("EXAME");
    expect(guessKind("Aparelho auditivo")).toBe("PRODUTO");
  });
  it("só o proprietário aprova pagamento", () => {
    expect(can("PROPRIETARIO", "payouts:approve")).toBe(true);
    expect(can("ADMINISTRADOR", "payouts:approve")).toBe(false);
    expect(can("FINANCEIRO", "finance:write")).toBe(false);
    expect(can("ADMINISTRADOR", "finance:write")).toBe(true);
    expect(can("SECRETARIA", "finance:read")).toBe(false);
    expect(can("SECRETARIA", "packages:write")).toBe(true);
    expect(can("PSICOLOGO", "finance:read")).toBe(false);
  });
});
