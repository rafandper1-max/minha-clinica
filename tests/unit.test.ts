import { describe, expect, it } from "vitest";
import { isValidCpf, formatCpf } from "@/lib/cpf";
import { formatPhone, normalizeContact, normalizePhone } from "@/lib/contacts";
import { summarizeAbsences, absenceLabel } from "@/lib/absences";
import { can } from "@/lib/permissions";
import { addDays, spDateTime, todaySP } from "@/lib/format";
import { weeklyDates } from "@/lib/scheduling";
import { ClientConfigSchema } from "@/lib/client-config";
import fs from "node:fs";

describe("CPF", () => {
  it("valida dígitos verificadores", () => {
    expect(isValidCpf("529.982.247-25")).toBe(true);
    expect(isValidCpf("529.982.247-24")).toBe(false);
    expect(isValidCpf("111.111.111-11")).toBe(false);
    expect(formatCpf("52998224725")).toBe("529.982.247-25");
  });
});

describe("contatos", () => {
  it("normaliza telefones em qualquer formato para 55+DDD+número", () => {
    expect(normalizePhone("(16) 99999-1234")).toBe("5516999991234");
    expect(normalizePhone("+55 16 99999-1234")).toBe("5516999991234");
    expect(normalizePhone("16 3333-4444")).toBe("551633334444");
    expect(formatPhone("5516999991234")).toBe("(16) 99999-1234");
  });
  it("normaliza instagram", () => {
    expect(normalizeContact("INSTAGRAM", "@InayaraCurti")).toBe("inayaracurti");
    expect(normalizeContact("INSTAGRAM", "https://instagram.com/inayaracurti/")).toBe("inayaracurti");
  });
});

describe("faltas", () => {
  const base = { priceCents: 10000 };
  const rows = [
    { ...base, id: "1", status: "FALTOU" as const, compensatedBy: { id: "x", status: "REALIZADO" as const } },
    { ...base, id: "2", status: "FALTOU" as const, compensatedBy: { id: "y", status: "AGENDADO" as const } },
    { ...base, id: "3", status: "FALTOU" as const, compensatedBy: null },
    { ...base, id: "4", status: "FALTOU" as const, compensatedBy: { id: "z", status: "FALTOU" as const } },
    { ...base, id: "5", status: "REALIZADO" as const, compensatedBy: null },
  ];
  it("conta compensadas só quando o encaixe foi realizado", () => {
    expect(summarizeAbsences(rows)).toEqual({ total: 4, compensated: 1, pendingCompensation: 1, notCompensated: 2, lostCents: 30000 });
    expect(absenceLabel(rows[0])).toBe("Falta compensada");
    expect(absenceLabel(rows[2])).toBe("Falta não compensada");
  });
});

describe("permissões", () => {
  it("profissionais não veem todos os pacientes nem valores", () => {
    expect(can("PSICOLOGO", "patients:read-all")).toBe(false);
    expect(can("FONOAUDIOLOGO", "absences:financial")).toBe(false);
    expect(can("SECRETARIA", "schedule:write")).toBe(true);
    expect(can("AUDITORIA", "patients:write")).toBe(false);
    expect(can("AUDITORIA", "audit:read")).toBe(true);
  });
});

describe("datas", () => {
  it("usa o fuso de São Paulo", () => {
    expect(spDateTime("2026-12-14", "14:00").toISOString()).toBe("2026-12-14T17:00:00.000Z");
    expect(todaySP(new Date("2026-12-15T02:00:00Z"))).toBe("2026-12-14");
    expect(addDays("2026-12-30", 3)).toBe("2027-01-02");
    expect(weeklyDates("2026-12-01", 3)).toEqual(["2026-12-01", "2026-12-08", "2026-12-15"]);
  });
});

describe("configuração de clientes", () => {
  it("todos os clientes em clientes/ são válidos", () => {
    for (const dir of fs.readdirSync("clientes")) {
      const file = `clientes/${dir}/cliente.json`;
      if (!fs.existsSync(file)) continue;
      const cfg = ClientConfigSchema.parse(JSON.parse(fs.readFileSync(file, "utf8")));
      for (const s of cfg.servicos) expect(cfg.especialidades).toContain(s.especialidade);
    }
  });
});
