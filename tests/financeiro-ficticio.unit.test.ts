import { describe, expect, it } from "vitest";
import { FIN_FIM, FIN_INICIO, planFinance, type FinInput } from "../prisma/demo-finance";
import { CATEGORIES } from "@/lib/finance";

const input = (today: string): FinInput => ({
  today, agenda: null, agendaCost: new Map(), insurers: ["Saúde Mais (fictício)", "Vida Plena (fictício)"],
  patients: Array.from({ length: 14 }, (_, i) => ({ id: `p${i}`, name: `Paciente ${i}`, payerName: `Paciente ${i}`, proId: "a", service: "sessão de fonoterapia", priceCents: 16000 })),
  pros: [
    { id: "a", name: "A", payModel: "POR_HORA", payRateCents: 7000, payPercent: null },
    { id: "b", name: "B", payModel: "POR_ATENDIMENTO", payRateCents: 6000, payPercent: null },
    { id: "c", name: "C", payModel: "PERCENTUAL", payRateCents: null, payPercent: 40 },
    { id: "d", name: "D", payModel: "POR_HORA", payRateCents: 8000, payPercent: null },
    { id: "e", name: "E", payModel: "NENHUM", payRateCents: null, payPercent: null },
  ],
});

describe("financeiro fictício", () => {
  const today = "2026-12-21";
  const { entries, payouts } = planFinance(input(today));

  it("cobre os 15 meses com entradas e saídas, sem sair do período", () => {
    for (const type of ["ENTRADA", "SAIDA"] as const) {
      expect(new Set(entries.filter((e) => e.type === type).map((e) => e.dueDate.slice(0, 7))).size).toBe(15);
    }
    expect(entries.every((e) => e.dueDate >= FIN_INICIO && e.dueDate <= FIN_FIM)).toBe(true);
  });

  it("nada depois de hoje aparece como pago ou recebido", () => {
    expect(entries.filter((e) => e.dueDate > today).every((e) => e.status === "PREVISTO" && !e.paidAt)).toBe(true);
    expect(payouts.filter((p) => p.dueDate > today).every((p) => p.status !== "PAGO")).toBe(true);
    expect(payouts.some((p) => p.status === "PREVISTO")).toBe(true);
  });

  it("usa só categorias do sistema e marca tudo como fictício", () => {
    expect(entries.every((e) => (CATEGORIES[e.type] as readonly string[]).includes(e.category))).toBe(true);
    expect(entries.every((e) => e.description.endsWith("(fictício)"))).toBe(true);
  });

  it("o caixa acumulado nunca fica negativo no fim do mês", () => {
    let acc = 0;
    for (const m of [...new Set(entries.map((e) => e.dueDate.slice(0, 7)))].sort()) {
      const inOut = entries.filter((e) => e.dueDate.startsWith(m)).reduce((t, e) => t + (e.type === "ENTRADA" ? e.amountCents : -e.amountCents), 0);
      acc += inOut - payouts.filter((p) => p.dueDate.startsWith(m)).reduce((t, p) => t + p.grossCents, 0);
      expect(acc, m).toBeGreaterThan(0);
    }
  });

  it("é determinístico e funciona em outras datas", () => {
    expect(planFinance(input(today))).toEqual({ entries, payouts });
    for (const d of ["2025-12-31", "2027-01-04", "2027-06-10"]) expect(planFinance(input(d)).entries.length).toBeGreaterThan(300);
  });
});
