import crypto from "node:crypto";
import { describe, expect, it } from "vitest";
import { classifyReply, confirmationMessage, DEFAULT_AUTO, jobKey, META_TEMPLATES, phoneKey, renderPreview, shortName, stageFor, type StageAppointment } from "@/lib/messaging/policy";
import { validSignature } from "@/lib/messaging/cloud-api";
import { byWaitlistPriority, DEFAULT_WAITLIST_RULES, parseWaitlistRules, waitlistScore } from "@/lib/growth";

const sp = (s: string) => new Date(`${s}:00-03:00`);
const appt = (p: Partial<StageAppointment> = {}): StageAppointment => ({ startsAt: sp("2027-03-10T14:00"), createdAt: sp("2027-03-01T10:00"), status: "AGENDADO", patientReply: null, reminderSentAt: null, ...p });
const stage = (now: string, p: Partial<StageAppointment> = {}, s = DEFAULT_AUTO) => stageFor(appt(p), sp(now), s);

describe("etapas de confirmação", () => {
  it("48h, 24h e no dia, para quem não respondeu", () => {
    expect(stage("2027-03-08T13:59")).toBeNull();
    expect(stage("2027-03-08T14:00")).toBe("CONFIRMACAO_48H");
    expect(stage("2027-03-09T14:00")).toBe("CONFIRMACAO_24H");
    expect(stage("2027-03-10T07:30")).toBe("CONFIRMACAO_DIA");
    expect(stage("2027-03-10T13:31")).toBeNull();
  });
  it("quem confirmou recebe só o lembrete de 24h; quem pediu para remarcar, nada", () => {
    const ok = { status: "CONFIRMADO", patientReply: "CONFIRMOU" };
    expect(stage("2027-03-08T15:00", ok)).toBeNull();
    expect(stage("2027-03-09T15:00", ok)).toBe("CONFIRMACAO_24H");
    expect(stage("2027-03-10T08:00", ok)).toBeNull();
    for (const now of ["2027-03-08T15:00", "2027-03-09T15:00", "2027-03-10T08:00"]) expect(stage(now, { patientReply: "REMARCAR" })).toBeNull();
  });
  it("respeita a janela de envio e adianta o que cairia fora dela", () => {
    expect(stage("2027-03-10T07:29")).toBeNull();
    const late = { startsAt: sp("2027-03-10T21:00") };
    expect(stage("2027-03-09T19:29", late)).toBe("CONFIRMACAO_48H");
    expect(stage("2027-03-09T19:30", late)).toBe("CONFIRMACAO_24H");
    expect(stage("2027-03-09T20:00", late)).toBeNull();
  });
  it("não pede confirmação de quem acabou de marcar, nem repete o lembrete manual", () => {
    expect(stage("2027-03-09T16:00", { createdAt: sp("2027-03-09T15:30") })).toBeNull();
    expect(stage("2027-03-10T08:00", { createdAt: sp("2027-03-10T07:40") })).toBeNull();
    expect(stage("2027-03-09T16:00", { reminderSentAt: sp("2027-03-09T09:00") })).toBeNull();
  });
  it("etapa desligada não sai", () => expect(stage("2027-03-08T15:00", {}, { ...DEFAULT_AUTO, h48: false })).toBeNull());
  it("a chave muda com o horário e com o modo teste", () => {
    const a = sp("2027-03-10T14:00");
    expect(jobKey("CONFIRMACAO_48H", "x", a, "ligado")).not.toBe(jobKey("CONFIRMACAO_48H", "x", sp("2027-03-11T14:00"), "ligado"));
    expect(jobKey("CONFIRMACAO_48H", "x", a, "ligado")).not.toBe(jobKey("CONFIRMACAO_48H", "x", a, "teste"));
  });
});

describe("textos", () => {
  it("fala com o responsável sobre o paciente, só com o primeiro nome", () => {
    const o = confirmationMessage({ patient: "João Silva", guardian: "Maria Silva", clinic: "Instituto", professional: "Ana", startsAt: sp("2027-03-10T14:00"), confirmed: false });
    expect(renderPreview(o)).toBe("Olá, Maria! Aqui é do Instituto. O horário de João com Ana está marcado para quarta-feira, 10/03, às 14:00. Podemos confirmar a presença?");
  });
  it("cada modelo tem um exemplo por campo", () => {
    for (const t of Object.values(META_TEMPLATES)) expect(new Set(t.body.match(/\{\{\d+\}\}/g)).size).toBe(t.sample.length);
  });
  it("abrevia o nome no aviso ao profissional", () => expect([shortName("João Pedro Silva"), shortName("João")]).toEqual(["João S.", "João"]));
});

describe("respostas do paciente", () => {
  it.each([
    ["Sim", "CONFIRMOU"], ["SIM!!", "CONFIRMOU"], ["ok obrigada", "CONFIRMOU"], ["👍", "CONFIRMOU"],
    ["Sim, mas posso chegar 14h30?", "OUTRO"], ["não", "OUTRO"], ["vou ver", "OUTRO"], ["?", "OUTRO"],
    ["Preciso remarcar", "REMARCAR"], ["quero cancelar", "CANCELAR"], ["não vou poder ir", "CANCELAR"], ["Sair", "SAIR"], ["posso sair mais cedo?", "OUTRO"],
  ])("%s → %s", (t, i) => expect(classifyReply(t)).toBe(i));
  it("telefone com e sem o nono dígito é o mesmo", () => expect(phoneKey("5516999991234")).toBe(phoneKey("551699991234")));
  it("só aceita aviso assinado pela Meta", () => {
    const sig = `sha256=${crypto.createHmac("sha256", "s").update("{}").digest("hex")}`;
    expect(validSignature("{}", sig, "s")).toBe(true);
    expect(validSignature("{ }", sig, "s")).toBe(false);
    expect(validSignature("{}", null, "s")).toBe(false);
    expect(validSignature("{}", sig, null)).toBe(false);
  });
});

describe("prioridade da lista de espera", () => {
  const now = sp("2027-03-10T12:00");
  const who = (p: object) => ({ createdAt: sp("2027-03-09T12:00"), priority: 0, birthDate: null, inTreatment: false, ...p });
  const score = (p: object) => waitlistScore(who(p), DEFAULT_WAITLIST_RULES, now);
  it("soma os critérios e explica", () => {
    expect(score({ createdAt: sp("2027-02-17T12:00"), priority: 1, inTreatment: true })).toEqual({ score: 11, reasons: ["preferencial", "em tratamento", "3 semanas de espera"] });
    expect(score({}).score).toBe(0);
  });
  it("idade exata nos limites", () => {
    expect(score({ birthDate: "1967-03-10" }).reasons).toEqual(["60 anos ou mais"]);
    expect(score({ birthDate: "1967-03-11" }).reasons).toEqual([]);
    expect(score({ birthDate: "2015-03-10" }).reasons).toEqual([]);
    expect(score({ birthDate: "2015-03-11" }).reasons).toEqual(["criança"]);
  });
  it("empate: quem entrou antes", () => {
    const l = [{ score: 1, createdAt: sp("2027-03-02T10:00") }, { score: 5, createdAt: sp("2027-03-03T10:00") }, { score: 1, createdAt: sp("2027-03-01T10:00") }];
    expect(l.sort(byWaitlistPriority).map((x) => x.createdAt.toISOString().slice(8, 10))).toEqual(["03", "01", "02"]);
  });
  it("configuração ilegível volta ao padrão", () => {
    for (const raw of [null, "x", "null", '{"semana":-1}']) expect(parseWaitlistRules(raw)).toEqual(DEFAULT_WAITLIST_RULES);
    expect(parseWaitlistRules('{"semana":0}').semana).toBe(0);
  });
});
