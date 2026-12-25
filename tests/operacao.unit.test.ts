import { describe, expect, it } from "vitest";
import { splitByDay, suggestSlots, withinHours, type SlotSearch } from "@/lib/availability";
import { attendanceRates } from "@/lib/absences";
import { packageBalance, packageLight } from "@/lib/packages";
import { resolveTerms } from "@/lib/pricing";
import { spDateTime } from "@/lib/format";
import { can, canSchedule } from "@/lib/permissions";
import { arrivalLink } from "@/lib/whatsapp";

const H = (h: number, m = 0) => h * 60 + m;
const MON = "2031-01-06"; // segunda-feira
const TUE = "2031-01-07";

describe("sugestão de horários", () => {
  const base: SlotSearch = {
    days: [MON], durationMin: 45, stepMin: 15, open: { startMin: H(8), endMin: H(12) },
    professionals: [{ id: "p1", name: "Ana", hours: null }], rooms: [{ id: "r1", name: "Sala 1" }, { id: "r2", name: "Sala 2" }],
    busy: [], after: { date: "2031-01-01", minutes: 0 }, limit: 10,
  };
  const times = (q: Partial<SlotSearch>) => suggestSlots({ ...base, ...q }).map((s) => s.minutes);

  it("agenda vazia: começa no início do dia, sem sugestões sobrepostas", () => {
    expect(times({})).toEqual([H(8), H(8, 45), H(9, 30)]);
  });
  it("prefere encostar em outro atendimento e muda de sala se a sala estiver ocupada", () => {
    const [first] = suggestSlots({ ...base, perDay: 1, busy: [
      { date: MON, startMin: H(9), endMin: H(9, 50), professionalId: "p1", roomId: "r1" },
      { date: MON, startMin: H(9), endMin: H(12), professionalId: "p2", roomId: "r1" },
    ] });
    expect(first).toMatchObject({ minutes: H(8, 15), tight: true, roomId: "r1" });
    const after = suggestSlots({ ...base, perDay: 9, busy: [
      { date: MON, startMin: H(8), endMin: H(9), professionalId: "p1", roomId: "r1" },
      { date: MON, startMin: H(9), endMin: H(12), professionalId: "p2", roomId: "r1" },
    ] });
    expect(after[0]).toMatchObject({ minutes: H(9), roomId: "r2" });
  });
  it("sem sala livre não sugere, mesmo com o profissional livre", () => {
    expect(times({ rooms: [{ id: "r1", name: "Sala 1" }], busy: [{ date: MON, startMin: H(8), endMin: H(12), professionalId: "p2", roomId: "r1" }] })).toEqual([]);
  });
  it("respeita bloqueio da clínica, jornada, turno e outro atendimento do paciente", () => {
    expect(times({ busy: [{ date: MON, startMin: 0, endMin: 1440, everyone: true }] })).toEqual([]);
    const hours = new Map([[1, [{ startMin: H(10), endMin: H(11) }]]]);
    expect(times({ professionals: [{ id: "p1", name: "Ana", hours }] })).toEqual([H(10)]);
    expect(times({ days: [TUE], professionals: [{ id: "p1", name: "Ana", hours }] })).toEqual([]);
    expect(times({ period: "TARDE" })).toEqual([]);
    expect(times({ patientId: "x", busy: [{ date: MON, startMin: H(8), endMin: H(11, 15), patientId: "x", professionalId: "p9", roomId: "r9" }] })).toEqual([H(11, 15)]);
  });
  it("hoje só sugere horários que ainda não passaram", () => {
    expect(times({ after: { date: MON, minutes: H(10, 50) } })).toEqual([H(11), ]);
  });
  it("divide férias em dias e reconhece horário fora da jornada", () => {
    const d = splitByDay(spDateTime(MON, "14:00"), spDateTime("2031-01-09", "00:00"));
    expect(d).toEqual([{ date: MON, startMin: H(14), endMin: 1440 }, { date: TUE, startMin: 0, endMin: 1440 }, { date: "2031-01-08", startMin: 0, endMin: 1440 }]);
    expect(withinHours(null, MON, { startMin: H(11, 30), endMin: H(12, 15) }, base.open)).toBe(false);
  });
});

describe("preço e duração por modalidade", () => {
  const svc = { priceCents: 15000, durationMin: 45, tussCode: "50000470" };
  const row = { priceCents: 8000, durationMin: 30, procedureCode: null, requiresAuthorization: true, maxSessions: 10, active: true };
  it("particular, convênio com tabela e convênio sem tabela", () => {
    expect(resolveTerms(svc, false, row)).toMatchObject({ priceCents: 15000, durationMin: 45, source: "PARTICULAR" });
    expect(resolveTerms(svc, true, row)).toMatchObject({ priceCents: 8000, durationMin: 30, source: "CONVENIO", procedureCode: "50000470", requiresAuthorization: true });
    expect(resolveTerms(svc, true, { ...row, durationMin: null })).toMatchObject({ priceCents: 8000, durationMin: 45 });
    expect(resolveTerms(svc, true, { ...row, active: false })).toMatchObject({ priceCents: 15000, source: "CONVENIO_SEM_TABELA" });
  });
});

describe("saldo por cores, faltas e permissões", () => {
  it("verde, amarelo e vermelho seguem os limites", () => {
    const b = (used: number) => packageBalance(10, true, Array(used).fill({ status: "REALIZADO" }));
    const lim = { yellowAt: 2, redAt: 0 };
    expect([5, 8, 9, 10].map((u) => packageLight(b(u), lim))).toEqual(["verde", "amarelo", "amarelo", "vermelho"]);
    expect(packageLight(b(9), { yellowAt: 4, redAt: 1 })).toBe("vermelho");
    expect(packageLight(b(0), lim, true)).toBe("vermelho");
  });
  it("indicadores só contam atendimentos encerrados", () => {
    const s = (status: string, n: number) => Array(n).fill({ status });
    expect(attendanceRates([...s("REALIZADO", 6), ...s("FALTOU", 1), ...s("CANCELADO", 1), ...s("AGENDADO", 5), ...s("REAGENDADO", 2)])).toMatchObject({ total: 8, attendedPct: 75, missedPct: 12.5, cancelledPct: 12.5 });
    expect(attendanceRates([]).attendedPct).toBeNull();
  });
  it("profissional agenda só a própria agenda; secretária não autoriza encaixe sozinha", () => {
    expect(canSchedule("PSICOLOGO")).toBe(true);
    expect(can("PSICOLOGO", "schedule:write")).toBe(false);
    expect(can("SECRETARIA", "schedule:overbook")).toBe(false);
    expect(canSchedule("FINANCEIRO")).toBe(false);
  });
  it("aviso ao profissional abre o WhatsApp dele", () => {
    expect(decodeURIComponent(arrivalLink("5516999990000", { paciente: "João", hora: "14:00", sala: "Sala 01" }))).toMatch(/wa\.me\/5516999990000.*João.*14:00/);
  });
});
