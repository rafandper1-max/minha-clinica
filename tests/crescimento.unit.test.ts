import { describe, expect, it } from "vitest";
import { daysUntilBirthday, npsSummary, outreachAllowed, parseSources, periodOf, safeReviewUrl, turningAge, waitlistMatches, DEFAULT_SOURCES } from "@/lib/growth";
import { surveyOpen } from "@/lib/survey";
import { fillTemplate } from "@/lib/whatsapp";

describe("aniversários", () => {
  it("conta os dias até o próximo aniversário e vira o ano", () => {
    expect(daysUntilBirthday("1990-12-18", "2026-12-18")).toBe(0);
    expect(daysUntilBirthday("1990-12-25", "2026-12-18")).toBe(7);
    expect(daysUntilBirthday("1990-01-02", "2026-12-30")).toBe(3);
    expect(daysUntilBirthday("1990-12-17", "2026-12-18")).toBe(364);
  });
  it("29 de fevereiro comemora em 28/02 nos anos não bissextos", () => {
    expect(daysUntilBirthday("2016-02-29", "2027-02-27")).toBe(1);
    expect(daysUntilBirthday("2016-02-29", "2028-02-27")).toBe(2);
  });
  it("idade que completa", () => {
    expect(turningAge("2019-12-20", "2026-12-18")).toBe(7);
    expect(turningAge("2019-12-18", "2026-12-18")).toBe(7);
    expect(turningAge("2019-01-05", "2026-12-18")).toBe(8);
  });
});

describe("NPS", () => {
  it("promotores menos detratores", () => {
    const s = npsSummary([10, 9, 9, 8, 7, 6, 3, 10, 10, 10]);
    expect(s).toMatchObject({ count: 10, promoters: 6, passives: 2, detractors: 2, nps: 40, average: 8.2 });
  });
  it("sem respostas não inventa número", () => {
    expect(npsSummary([])).toMatchObject({ count: 0, nps: null, average: null });
    expect(npsSummary([11, -1, 5.5]).count).toBe(0);
  });
});

describe("lista de espera", () => {
  const slot = { professionalId: "p1", weekday: 2, minutes: 14 * 60 };
  it("turnos", () => {
    expect(periodOf(8 * 60)).toBe("MANHA");
    expect(periodOf(12 * 60)).toBe("TARDE");
    expect(periodOf(18 * 60 + 30)).toBe("NOITE");
  });
  it("vazio aceita qualquer coisa; preferências filtram", () => {
    expect(waitlistMatches({ professionalId: null, periods: [], weekdays: [] }, slot)).toBe(true);
    expect(waitlistMatches({ professionalId: "p2", periods: [], weekdays: [] }, slot)).toBe(false);
    expect(waitlistMatches({ professionalId: "p1", periods: ["MANHA"], weekdays: [] }, slot)).toBe(false);
    expect(waitlistMatches({ professionalId: "p1", periods: ["TARDE"], weekdays: [1, 3] }, slot)).toBe(false);
    expect(waitlistMatches({ professionalId: "p1", periods: ["TARDE"], weekdays: [2] }, slot)).toBe(true);
  });
});

describe("contato ativo e configurações", () => {
  const now = new Date("2026-12-18T12:00:00Z");
  it("some da fila por 30 dias", () => {
    expect(outreachAllowed(null, now)).toBe(true);
    expect(outreachAllowed(new Date("2026-12-01T12:00:00Z"), now)).toBe(false);
    expect(outreachAllowed(new Date("2026-11-18T12:00:00Z"), now)).toBe(true);
  });
  it("origens: limpa, tira repetidas, volta ao padrão se vazio", () => {
    expect(parseSources(" Google \ngoogle\n\nInstagram")).toEqual(["Google", "Instagram"]);
    expect(parseSources("")).toEqual(DEFAULT_SOURCES);
  });
  it("link do Google só com https", () => {
    expect(safeReviewUrl("https://g.page/r/abc/review")).toBe("https://g.page/r/abc/review");
    expect(safeReviewUrl("javascript:alert(1)")).toBeNull();
    expect(safeReviewUrl("http://exemplo.com")).toBeNull();
    expect(safeReviewUrl("")).toBeNull();
  });
});

describe("pesquisa de satisfação", () => {
  const now = new Date("2026-12-18T12:00:00Z");
  const done = { status: "REALIZADO", startsAt: new Date("2026-12-15T12:00:00Z"), npsAt: null };
  it("aceita resposta até 30 dias depois e correção por 2 dias", () => {
    expect(surveyOpen(done, now)).toBe(true);
    expect(surveyOpen({ ...done, status: "FALTOU" }, now)).toBe(false);
    expect(surveyOpen({ ...done, startsAt: new Date("2026-11-01T12:00:00Z") }, now)).toBe(false);
    expect(surveyOpen({ ...done, npsAt: new Date("2026-12-17T12:00:00Z") }, now)).toBe(true);
    expect(surveyOpen({ ...done, npsAt: new Date("2026-12-15T13:00:00Z") }, now)).toBe(false);
  });
  it("mensagem leva o link da avaliação", () => {
    const t = fillTemplate("Como foi com {profissional}? {link_avaliacao}", { paciente: "Ana Souza", data: "2026-12-18", hora: "", profissional: "Dra. Lia", servico: "", sala: "", clinica: "X", linkAvaliacao: "https://x/a/1.abc" });
    expect(t).toBe("Como foi com Dra. Lia? https://x/a/1.abc");
  });
});
