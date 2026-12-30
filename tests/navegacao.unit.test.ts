import { describe, expect, it } from "vitest";
import type { Role } from "@prisma/client";
import { activeItem, navItems } from "@/lib/navigation";
import { can } from "@/lib/permissions";

const keys = (role: Role, professionalActive = false) => navItems({ role, professionalActive }).map((i) => i.key);
const tabs = (role: Role, group: string) => navItems({ role }).find((i) => i.key === group)?.tabs?.map((t) => t.key) ?? [];

describe("menu agrupado", () => {
  it("faltas, renovações, lembretes e oportunidades ficam dentro da Agenda", () => {
    expect(keys("SECRETARIA")).toEqual(["hoje", "agentes", "agenda", "pacientes", "financeiro"]);
    expect(tabs("SECRETARIA", "agenda")).toEqual(["agenda", "bloqueios", "lembretes", "mensagens", "faltas", "renovacoes", "oportunidades"]);
    for (const role of ["PROPRIETARIO", "ADMINISTRADOR", "SECRETARIA"] as Role[]) {
      expect(keys(role)).not.toContain("faltas");
      expect(keys(role)).not.toContain("oportunidades");
      expect(keys(role)).not.toContain("caixa");
    }
  });
  it("caixa e financeiro ficam juntos; secretária só vê o caixa", () => {
    expect(tabs("PROPRIETARIO", "financeiro")).toEqual(["caixa", "fluxo", "lancamentos", "convenios", "profissionais", "receita-saude"]);
    expect(tabs("ADMINISTRADOR", "financeiro")).toEqual(["caixa", "fluxo", "lancamentos", "convenios", "profissionais", "receita-saude"]);
    const sec = navItems({ role: "SECRETARIA" }).find((i) => i.key === "financeiro");
    expect(sec?.label).toBe("Caixa");
    expect(sec?.tabs?.map((t) => t.key)).toEqual(["caixa"]);
  });
  it("informações sensíveis só para proprietário e administrador", () => {
    const all: Role[] = ["PROPRIETARIO", "ADMINISTRADOR", "SECRETARIA", "PSICOLOGO", "FONOAUDIOLOGO", "FINANCEIRO", "AUDITORIA"];
    for (const cap of ["finance:read", "finance:write", "dashboard:read", "absences:financial"] as const) {
      expect(all.filter((r) => can(r, cap))).toEqual(["PROPRIETARIO", "ADMINISTRADOR"]);
    }
    for (const role of all.filter((r) => r !== "PROPRIETARIO" && r !== "ADMINISTRADOR")) {
      expect(keys(role)).not.toContain("painel");
      expect(tabs(role, "financeiro")).not.toContain("fluxo");
    }
  });
  it("profissional vê só Hoje, Agenda, Meus pacientes e Pacientes", () => {
    expect(keys("FONOAUDIOLOGO", true)).toEqual(["hoje", "agenda", "meus-pacientes", "pacientes"]);
    // Autonomia sobre a própria agenda: também bloqueia horários
    expect(tabs("FONOAUDIOLOGO", "agenda")).toEqual(["agenda", "bloqueios"]);
  });
  it("marca o grupo certo pelo endereço", () => {
    const items = navItems({ role: "PROPRIETARIO" });
    expect(activeItem(items, "/")).toBe("hoje");
    expect(activeItem(items, "/faltas")).toBe("agenda");
    expect(activeItem(items, "/oportunidades")).toBe("agenda");
    expect(activeItem(items, "/caixa")).toBe("financeiro");
    expect(activeItem(items, "/financeiro/fechamento/abc")).toBe("financeiro");
    expect(activeItem(items, "/financeiro/convenios/lote/abc")).toBe("financeiro");
    expect(activeItem(items, "/pacientes/abc/prontuario")).toBe("pacientes");
  });
});
