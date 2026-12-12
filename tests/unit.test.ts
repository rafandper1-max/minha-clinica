import { describe, expect, it } from "vitest";
import { isValidCpf, formatCpf } from "@/lib/cpf";
import { formatPhone, normalizeContact, normalizePhone } from "@/lib/contacts";
import { summarizeAbsences, absenceLabel } from "@/lib/absences";
import { can } from "@/lib/permissions";
import { addDays, spDateTime, todaySP } from "@/lib/format";
import { weeklyDates } from "@/lib/scheduling";
import { ClientConfigSchema } from "@/lib/client-config";
import fs from "node:fs";
import { layoutLanes, monthGrid, shiftDate, spDateOf, spMinutesOf, viewRange, viewTitle, weekStart } from "@/lib/calendar";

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

describe("agenda visual", () => {
  it("converte instantes para data e minutos de São Paulo", () => {
    const d = new Date("2026-12-15T02:30:00Z"); // 14/12 às 23:30 em SP
    expect(spDateOf(d)).toBe("2026-12-14");
    expect(spMinutesOf(d)).toBe(23 * 60 + 30);
  });
  it("semana começa na segunda e o mês tem grade de 6 semanas", () => {
    expect(weekStart("2026-12-13")).toBe("2026-12-07"); // domingo → segunda anterior
    expect(weekStart("2026-12-14")).toBe("2026-12-14");
    const g = monthGrid("2026-12-20");
    expect(g).toHaveLength(42);
    expect(g[0]).toBe("2026-11-30");
    expect(viewRange("semana", "2026-12-10")).toMatchObject({ from: "2026-12-07", to: "2026-12-14" });
  });
  it("navega por período e escreve o título", () => {
    expect(shiftDate("mes", "2026-12-31", 1)).toBe("2027-01-01");
    expect(shiftDate("semana", "2026-12-10", -1)).toBe("2026-12-03");
    expect(viewTitle("mes", "2026-12-10")).toBe("dezembro de 2026");
    expect(viewTitle("semana", "2026-12-30")).toBe("28 de dezembro a 3 de janeiro de 2027");
  });
  it("coloca atendimentos sobrepostos lado a lado", () => {
    const l = layoutLanes([
      { id: "a", startMin: 600, endMin: 645 },
      { id: "b", startMin: 615, endMin: 660 },
      { id: "c", startMin: 700, endMin: 730 },
    ]);
    expect(l.get("a")).toEqual({ lane: 0, lanes: 2 });
    expect(l.get("b")).toEqual({ lane: 1, lanes: 2 });
    expect(l.get("c")).toEqual({ lane: 0, lanes: 1 });
  });
});

describe("auditoria do antes e depois", () => {
  it("registra só os campos que mudaram", async () => {
    const { changes } = await import("@/lib/audit");
    const before = { name: "Sala 1", description: null as string | null, active: true, at: new Date("2026-01-01T00:00:00Z") };
    expect(changes(before, { name: "Sala 01", description: null, at: new Date("2026-01-01T00:00:00Z") }, ["name", "description", "active", "at"]))
      .toEqual({ name: { de: "Sala 1", para: "Sala 01" } });
  });
});

describe("importação: leitura tolerante", async () => {
  const n = await import("@/lib/import/normalize");
  it("datas em vários formatos", () => {
    expect(n.parseDate("05/03/2015")).toBe("2015-03-05");
    expect(n.parseDate("5-3-15")).toBe("2015-03-05");
    expect(n.parseDate("2015-03-05")).toBe("2015-03-05");
    expect(n.parseDate(new Date(Date.UTC(2015, 2, 5)))).toBe("2015-03-05");
    expect(n.parseDate(42068)).toBe("2015-03-05"); // número serial do Excel
    expect(n.parseDate("31/02/2015")).toBeNull();
  });
  it("horas em vários formatos", () => {
    expect(n.parseTime("14:00")).toBe("14:00");
    expect(n.parseTime("9h30")).toBe("09:30");
    expect(n.parseTime("14h")).toBe("14:00");
    expect(n.parseTime("1430")).toBe("14:30");
    expect(n.parseTime(0.5)).toBe("12:00");
    expect(n.parseTime("25:00")).toBeNull();
  });
  it("situação, valor e nomes", () => {
    expect(n.parseStatus("Atendido", true)).toBe("REALIZADO");
    expect(n.parseStatus("Não compareceu", true)).toBe("FALTOU");
    expect(n.parseStatus("", false)).toBe("AGENDADO");
    expect(n.parseStatus("xyz", true)).toBeNull();
    expect(n.parseMoney("R$ 1.500,50")).toBe(150050);
    expect(n.parseMoney(150)).toBe(15000);
    const list = [{ id: "1", name: "Ana Fonoaudióloga" }, { id: "2", name: "Ana Paula" }, { id: "3", name: "Bruno" }];
    expect(n.matchByName(list, "ana fonoaudiologa", "Profissional")).toEqual({ id: "1" });
    expect(n.matchByName(list, "bruno", "Profissional")).toEqual({ id: "3" });
    expect(n.matchByName(list, "Ana", "Profissional")).toHaveProperty("error");
  });
  it("CSV com ponto e vírgula e aspas", () => {
    expect(n.parseCsv('Nome;Obs\r\n"Silva; João";"disse ""oi"""\r\n')).toEqual([["Nome", "Obs"], ["Silva; João", 'disse "oi"']]);
  });
});

describe("assinatura de calendário (ICS)", async () => {
  const { buildIcs, shortName, icsEscape } = await import("@/lib/ics");
  it("gera eventos em UTC, escapa texto e protege o nome do paciente", () => {
    expect(shortName("Maria Aparecida de Souza")).toBe("Maria A. S.");
    expect(icsEscape("a;b,c\nd")).toBe(String.raw`a\;b\,c\nd`);
    const ics = buildIcs("Agenda", [{
      uid: "x@y", start: new Date("2026-12-14T13:00:00Z"), end: new Date("2026-12-14T13:45:00Z"),
      summary: "Maria A. · Sessão", status: "CONFIRMED", updatedAt: new Date("2026-12-01T00:00:00Z"),
    }], new Date("2026-12-12T00:00:00Z"));
    expect(ics).toContain("DTSTART:20261214T130000Z");
    expect(ics).toContain("BEGIN:VEVENT");
    expect(ics.split("\r\n").every((l) => Buffer.byteLength(l) <= 75)).toBe(true);
  });
});

describe("verificação em duas etapas (TOTP)", async () => {
  const t = await import("@/lib/totp");
  it("segue o vetor de teste da RFC 6238 e aceita 30 s de diferença", () => {
    const secret = t.base32Encode(Buffer.from("12345678901234567890"));
    expect(t.hotp(Buffer.from("12345678901234567890"), 1, 8)).toBe("94287082"); // T = 59 s
    const now = 1_700_000_000_000;
    const code = t.hotp(t.base32Decode(secret), Math.floor(now / 30000));
    expect(t.verifyTotp(secret, code, now)).toBe(true);
    expect(t.verifyTotp(secret, code, now + 30_000)).toBe(true);
    expect(t.verifyTotp(secret, code, now + 120_000)).toBe(false);
  });
  it("cifra o segredo e confere códigos de recuperação", () => {
    process.env.SESSION_SECRET ??= "x".repeat(40);
    const sealed = t.sealSecret("ABCDEF");
    expect(sealed).not.toContain("ABCDEF");
    expect(t.openSecret(sealed)).toBe("ABCDEF");
    const [c] = t.newRecoveryCodes(1);
    expect(t.hashRecovery(c.toLowerCase())).toBe(t.hashRecovery(c));
  });
});

describe("mensagens de WhatsApp", async () => {
  const w = await import("@/lib/whatsapp");
  it("preenche o modelo e monta o link wa.me", () => {
    const txt = w.fillTemplate("Olá, {primeiro_nome}! {dia_semana}, {data}, às {hora} com {profissional}. {x}", {
      paciente: "Maria Souza", data: "2026-12-14", hora: "14:00", profissional: "Ana", servico: "", sala: "", clinica: "C",
    });
    expect(txt).toBe("Olá, Maria! segunda-feira, 14/12, às 14:00 com Ana. {x}");
    expect(w.waLink("55 16 99999-1234", "oi já")).toBe("https://wa.me/5516999991234?text=oi%20j%C3%A1");
  });
  it("usa o número do responsável quando o paciente não tem", () => {
    expect(w.pickWhatsApp([], [{ name: "Mãe", phone: "5516999990001", isLegal: true }])).toEqual({ phone: "5516999990001", to: "Mãe" });
    expect(w.pickWhatsApp([{ kind: "WHATSAPP", value: "5516988887777" }], [])).toEqual({ phone: "5516988887777", to: null });
  });
});

describe("WhatsApp Web e lembretes", async () => {
  const { waHref } = await import("@/lib/whatsapp");
  const { nextOpenDay } = await import("@/lib/calendar");
  it("modo web abre o WhatsApp Web na mesma aba, só no computador", () => {
    const web = waHref("web", "+55 (16) 99999-0000", "Olá & até", false);
    expect(web.href).toBe("https://web.whatsapp.com/send?phone=5516999990000&text=Ol%C3%A1%20%26%20at%C3%A9");
    expect(web.target).toBe("whatsapp-web");
    expect(waHref("web", "5516999990000", "x", true).href).toBe("https://wa.me/5516999990000?text=x");
    expect(waHref("app", "5516999990000", "x", false)).toEqual({ href: "https://wa.me/5516999990000?text=x", target: "_blank" });
  });
  it("lembretes de amanhã pulam os dias em que a clínica não atende", () => {
    const sabSim = { sabado: true, domingo: false };
    expect(nextOpenDay("2026-12-14", sabSim)).toBe("2026-12-15"); // seg → ter
    expect(nextOpenDay("2026-12-18", sabSim)).toBe("2026-12-19"); // sex → sáb
    expect(nextOpenDay("2026-12-19", sabSim)).toBe("2026-12-21"); // sáb → seg
    expect(nextOpenDay("2026-12-18", { sabado: false, domingo: false })).toBe("2026-12-21"); // sex → seg
  });
});

describe("datas sem horário", () => {
  it("nascimento e validade não aparecem um dia antes", async () => {
    const { fmtDay } = await import("@/lib/format");
    expect(fmtDay(new Date("2015-03-10T00:00:00.000Z"))).toBe("10/03/2015");
  });
});
