import { describe, expect, it } from "vitest";
import { agentsFor, applyReviews, canReview, countBySeverity, reviewUntil, summaryText, type AgentReport, type Group, type Review } from "@/lib/agents/catalog";

const now = new Date("2026-12-30T12:00:00Z");
const g = (over: Partial<Group> = {}): Group => ({ check: "X", severity: "critico", title: "Título", action: "Faça", items: [{ key: "1", label: "Maria da Silva", detail: "d", cents: 100, href: "/" }], ...over });
const rev = (over: Partial<Review> = {}): Review => ({ key: "X:1", stamp: "100", note: "cortesia", byName: "Ana", reviewedAt: now, until: new Date("2027-01-05T00:00:00Z"), ...over });

describe("agentes de gestão: regras", () => {
  it("cada perfil só vê os agentes da sua área; dinheiro da clínica só dono e administrador", () => {
    const keys = (r: Parameters<typeof agentsFor>[0]) => agentsFor(r).map((a) => a.key);
    expect(keys("PROPRIETARIO")).toHaveLength(10);
    expect(keys("ADMINISTRADOR")).toHaveLength(9);
    expect(keys("ADMINISTRADOR")).not.toContain("prontuario");
    expect(keys("SECRETARIA")).toEqual(["caixa", "pacotes", "agenda", "satisfacao", "cadastro"]);
    expect(keys("FINANCEIRO")).toEqual(["caixa", "pacotes"]);
    for (const r of ["PSICOLOGO", "FONOAUDIOLOGO", "AUDITORIA"] as const) expect(keys(r)).toEqual([]);
  });
  it("item conferido sai da lista, mas volta se o valor mudar ou o prazo acabar", () => {
    expect(applyReviews([g()], [], now).open).toHaveLength(1);
    expect(applyReviews([g()], [rev()], now)).toMatchObject({ open: [], reviewed: [{ label: "Maria da Silva", note: "cortesia" }] });
    expect(applyReviews([g()], [rev({ stamp: "90" })], now).open).toHaveLength(1);
    expect(applyReviews([g()], [rev({ until: now })], now).open).toHaveLength(1);
    expect(applyReviews([g()], [rev({ until: null })], now).open).toHaveLength(0);
    expect(applyReviews([g({ check: "Y" })], [rev()], now).open).toHaveLength(1);
  });
  it("crítico volta em 7 dias, os outros em 30; fato único não volta", () => {
    expect(reviewUntil(g(), now)?.toISOString()).toBe("2027-01-06T12:00:00.000Z");
    expect(reviewUntil(g({ severity: "atencao" }), now)?.toISOString()).toBe("2027-01-29T12:00:00.000Z");
    expect(reviewUntil(g({ once: true }), now)).toBeNull();
  });
  it("recepção não tira da lista item de dinheiro", () => {
    expect(canReview("SECRETARIA", g({ money: true }))).toBe(false);
    expect(canReview("SECRETARIA", g())).toBe(true);
    expect(canReview("ADMINISTRADOR", g({ money: true }))).toBe(true);
  });
  it("mais grave primeiro; no resumo não vai nome de paciente e a falha aparece", () => {
    const { open } = applyReviews([g({ check: "A", severity: "aviso" }), g({ check: "B" })], [], now);
    expect(open.map((x) => x.check)).toEqual(["B", "A"]);
    const base = { mission: "", key: "caixa" as const };
    const reports: AgentReport[] = [{ agent: { ...base, name: "Caixa" }, groups: open, reviewed: [], failed: false }, { agent: { ...base, name: "Agenda" }, groups: [], reviewed: [], failed: true }];
    expect(countBySeverity(reports)).toEqual({ critico: 1, atencao: 0, aviso: 1 });
    const text = summaryText("Clínica", "30/12/2026", reports);
    expect(text).toContain("Título: 1 (R$");
    expect(text).toContain("Agenda: não conseguiu conferir");
    expect(text).not.toContain("Maria");
    expect(text).not.toContain("Nenhuma pendência");
  });
});
