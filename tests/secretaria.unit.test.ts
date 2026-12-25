import { describe, expect, it, vi } from "vitest";
import { converse, IDLE, startReschedule, type Context, type Deps, type State, type Turn, type Upcoming } from "@/lib/assistant/engine";
import { toReading, type Reading } from "@/lib/assistant/interpreter";
import { DEFAULT_ASSISTANT, isHoliday, pickOption, readBirth, readIntent, readName, readPreference, readTime, redact } from "@/lib/assistant/policy";
import type { FreeSlot } from "@/lib/availability";

// Sexta-feira, 25/12/2026, 9h em São Paulo
const now = new Date("2026-12-25T12:00:00Z");
const today = "2026-12-25";
const slot = (date: string, minutes: number): FreeSlot => ({ date, minutes, durationMin: 45, professionalId: "p1", professionalName: "Ana Souza", roomId: "r1", roomName: "Sala 1", tight: false });
const SLOTS = [slot("2026-12-28", 540), slot("2026-12-28", 840), slot("2026-12-29", 540), slot("2026-12-30", 900), slot("2026-12-31", 600)];
const appt = (o: Partial<Upcoming> = {}): Upcoming => ({
  id: "a1", patientId: "pac1", patientName: "João Silva", startsAt: "2026-12-29T17:00:00.000Z", label: "ter, 29/12 às 14:00 com Ana Souza",
  serviceId: "s1", serviceName: "Fonoterapia", insuranceId: "c9", professionalId: "p1", professionalName: "Ana Souza", until: null, ...o,
});

function setup(over: Partial<Deps> = {}, settings = {}) {
  const deps = {
    patients: vi.fn(async () => [{ id: "pac1", name: "João Silva", active: true }]),
    services: vi.fn(async () => [{ id: "s1", label: "Fonoterapia" }, { id: "s2", label: "Avaliação" }]),
    insurances: vi.fn(async () => [{ id: "c1", label: "Unimed" }]),
    upcoming: vi.fn(async () => [appt()]),
    history: vi.fn(async () => ({ packageId: null, insuranceId: null, professional: null, until: null })),
    slots: vi.fn(async () => SLOTS), book: vi.fn(async () => ({ ok: true as const })), move: vi.fn(async () => ({ ok: true as const })),
    confirm: vi.fn(async () => true), waitlist: vi.fn(async () => ({ ok: true as const })), interpret: null, ...over,
  } as unknown as { [K in keyof Deps]: Deps[K] & ReturnType<typeof vi.fn> };
  const ctx: Context = { settings: { ...DEFAULT_ASSISTANT, mode: "ligada", marcar: true, serviceIds: ["s1", "s2"], ...settings }, clinic: "Instituto", now, deps: deps as unknown as Deps, bookingsToday: 0 };
  const talk = async (texts: string[], state: State = IDLE) => {
    let t: Turn = { state, replies: [] };
    for (const x of texts) t = await converse(x, t.state, ctx);
    return t;
  };
  return { deps, ctx, talk };
}
const reading = (r: Partial<Reading>): Reading => ({ intent: "INCERTO", option: null, preference: null, ...r });

describe("leitura das mensagens", () => {
  it.each([
    ["Boa tarde, quero marcar uma consulta", "MARCAR"], ["oi tem horário essa semana?", "MARCAR"], ["preciso remarcar", "REMARCAR"], ["dá pra trocar o horário?", "REMARCAR"],
    ["quero cancelar minha consulta", "CANCELAR"], ["não vou poder ir amanhã", "CANCELAR"], ["quando é minha consulta?", "CONSULTAR"], ["Oi, bom dia!", "SAUDACAO"],
    ["quero falar com a recepção", "HUMANO"], ["quanto custa a sessão?", "DUVIDA"], ["quero marcar mas quanto custa?", "DUVIDA"], ["meu filho está com dor", "DUVIDA"],
    ["não quero mais viver", "URGENCIA"], ["bom dia, quero marcar, tenho pensado em me matar", "URGENCIA"], ["quero cancelar e marcar outra", null], ["hmm", null],
  ])("%s → %s", (text, intent) => expect(readIntent(text)).toBe(intent));

  it("não confunde a saudação com o período, nem amanhã com manhã", () => {
    expect(readPreference("boa tarde, quero marcar", today)).toBeNull();
    expect(readPreference("amanhã", today)).toEqual({ from: "2026-12-26", to: "2026-12-26" });
    expect(readPreference("quinta de manhã", today)).toEqual({ period: "MANHA", weekdays: [4] });
    expect(readPreference("semana que vem", today)).toEqual({ from: "2026-12-28", to: "2027-01-03" });
    expect(readPreference("tanto faz", today)).toEqual({});
  });
  it("datas sem ano caem no futuro, e data que não existe é recusada", () => {
    expect(readPreference("dia 05/01", today)).toEqual({ from: "2027-01-05", to: "2027-01-05" });
    expect(readPreference("dia 3", today)).toEqual({ from: "2027-01-03", to: "2027-01-03" });
    expect(readPreference("31/02", today)).toBeNull();
  });
  it("opções por número ou trecho único", () => {
    const o = [{ id: "a", label: "Sessão de fono" }, { id: "b", label: "Avaliação fono" }];
    expect(pickOption("2", o)?.id).toBe("b");
    expect(pickOption("Opção 1.", o)?.id).toBe("a");
    expect(pickOption("avaliacao", o)?.id).toBe("b");
    expect(pickOption("fono", o)).toBeNull();
    expect(pickOption("9", o)).toBeNull();
  });
  it("feriados nacionais, Carnaval, Sexta-feira Santa e Corpus Christi", () => {
    for (const d of ["2027-01-01", "2027-02-08", "2027-02-09", "2027-03-26", "2027-05-27", "2026-04-03", "2026-11-20"]) expect(isHoliday(d), d).toBe(true);
    for (const d of ["2027-01-04", "2027-02-10", "2027-03-29"]) expect(isHoliday(d), d).toBe(false);
  });
  it("nome, nascimento e hora", () => {
    expect(readName("Maria  da Silva")).toBe("Maria da Silva");
    expect(readName("Maria")).toBeNull();
    expect(readName("quero 2 vagas")).toBeNull();
    expect(readBirth("05/03/2018", today)).toBe("2018-03-05");
    expect(readBirth("31/02/2018", today)).toBeNull();
    expect(readBirth("05/03/2030", today)).toBeNull();
    expect(readTime("às 14h30")).toBe(870);
    expect(readTime("pode ser 9h")).toBe(540);
  });
  it("telefone, CPF e e-mail não saem do sistema", () => {
    expect(redact("sou 123.456.789-00, (16) 99999-1234, a@b.com, dia 24/12 às 14:00")).toBe("sou [número], [número], [e-mail], dia 24/12 às 14:00");
  });
});

describe("marcar", () => {
  it("paciente conhecido, sem IA: seis respostas numeradas até marcar", async () => {
    const { deps, talk } = setup();
    const offer = await talk(["Quero marcar", "1", "1", "1", "4"]);
    // Dias diferentes primeiro
    expect(offer.state.options!.map((o) => o.label)).toEqual(["seg, 28/12 às 09:00 com Ana Souza", "ter, 29/12 às 09:00 com Ana Souza", "qua, 30/12 às 15:00 com Ana Souza", "Ver outros horários"]);
    const check = await talk(["2"], offer.state);
    expect(deps.book).not.toHaveBeenCalled();
    const t = await talk(["sim"], check.state);
    expect(t.action).toBe("marcou");
    expect(deps.book).toHaveBeenCalledWith({ patientId: "pac1", newPatient: null, serviceId: "s1", insuranceId: null, packageId: null, slot: SLOTS[2] });
    expect(t.replies.join()).toContain("ter, 29/12 às 09:00");
  });
  it("paciente novo menor de idade: pede o responsável e leva os dados para o cadastro", async () => {
    const { deps, talk } = setup({ patients: async () => [] });
    const t = await talk(["quero marcar", "Pedro Lima", "05/03/2018", "Carla Lima", "2", "unimed", "manhã", "1", "sim"]);
    expect(t.action).toBe("marcou");
    expect(deps.book).toHaveBeenCalledWith(expect.objectContaining({ patientId: null, newPatient: { name: "Pedro Lima", birth: "2018-03-05", guardian: "Carla Lima" }, serviceId: "s2", insuranceId: "c1" }));
  });
  it("convênio que ela não marca vai para a recepção com o que já foi dito", async () => {
    const t = await setup().talk(["quero marcar", "1", "1", "3"]);
    expect(t.handoff!.reason).toBe("Quer marcar por convênio. Já informado: João Silva, Fonoterapia.");
  });
  it("usa o pacote e o profissional do paciente sem perguntar o convênio", async () => {
    const { deps, talk } = setup({ history: async () => ({ packageId: "pk", insuranceId: "c9", professional: { id: "p1", label: "Ana" }, until: "2026-12-29" }) });
    const t = await talk(["quero marcar", "1", "1", "tanto faz"]);
    expect(deps.slots).toHaveBeenCalledWith(expect.objectContaining({ professionalId: "p1", insuranceId: "c9", days: 5 }));
    expect(t.state.options).toHaveLength(4); // nada depois do vencimento do pacote, mais "ver outros"
    await talk(["1", "sim"], t.state);
    expect(deps.book).toHaveBeenCalledWith(expect.objectContaining({ packageId: "pk", insuranceId: "c9" }));
  });
  it("horário ocupado no meio da conversa: oferece outros, sem dizer que marcou", async () => {
    const { deps, talk } = setup({ book: vi.fn(async () => ({ ok: false as const, why: "ocupado" as const })) });
    const t = await talk(["quero marcar", "1", "1", "1", "4", "1", "sim"]);
    expect(deps.book).toHaveBeenCalledOnce();
    expect(t.action).toBeUndefined();
    expect(t.replies[0]).toContain("acabou de ser ocupado");
    expect(t.state.step).toBe("HORARIO");
  });
  it("respeita a antecedência mínima e não oferece feriado", async () => {
    const { talk } = setup({ slots: async () => [slot(today, 18 * 60), slot("2026-12-26", 600), slot("2027-01-01", 600)] });
    const t = await talk(["quero marcar", "1", "1", "1", "4"]);
    expect(t.state.offers!.map((s) => s.date)).toEqual(["2026-12-26"]);
  });
  it("nada no período pedido: mostra os mais próximos; nada em período nenhum: lista de espera com a preferência", async () => {
    const t = await setup({ slots: vi.fn(async (q) => (q.period ? [] : SLOTS)) }).talk(["quero marcar", "1", "1", "1", "de noite"]);
    expect(t.replies[0]).toContain("mais próximos");
    expect(t.state.step).toBe("HORARIO");
    const none = setup({ slots: async () => [] });
    await none.talk(["quero marcar", "1", "1", "1", "quinta de noite", "sim"]);
    expect(none.deps.waitlist).toHaveBeenCalledWith(expect.objectContaining({ patientId: "pac1", preference: { period: "NOITE", weekdays: [4] } }));
  });
  it("sem vaga nenhuma: lista de espera, só com o sim", async () => {
    const { deps, talk } = setup({ slots: async () => [] });
    const t = await talk(["quero marcar", "1", "1", "1", "4"]);
    expect(t.state.step).toBe("ESPERA");
    expect(deps.waitlist).not.toHaveBeenCalled();
    expect((await talk(["1"], t.state)).action).toBe("espera");
  });
  it("desistir no meio não cancela consulta existente nem marca", async () => {
    const { deps, talk } = setup();
    const t = await talk(["quero marcar", "1", "cancelar"]);
    expect(t.handoff).toBeUndefined();
    expect(t.state.step).toBeNull();
    expect(deps.book).not.toHaveBeenCalled();
  });
  it("desligado para marcar, ou limite do dia: recepção", async () => {
    expect((await setup({}, { marcar: false }).talk(["quero marcar"])).handoff!.reason).toBe("Quer marcar um horário.");
    const s = setup();
    s.ctx.bookingsToday = 2;
    expect((await s.talk(["quero marcar"])).handoff).toBeDefined();
  });
});

describe("remarcar, confirmar e consultar", () => {
  it("oferece horários com o mesmo profissional e muda só depois do sim", async () => {
    const { deps, talk } = setup();
    const t = await talk(["quero remarcar a de terça", "segunda", "14h"]);
    expect(deps.slots).toHaveBeenCalledWith(expect.objectContaining({ professionalId: "p1", ignoreAppointmentId: "a1", insuranceId: "c9" }));
    expect(t.state.step).toBe("CONFERE");
    expect(deps.move).not.toHaveBeenCalled();
    expect((await talk(["sim"], t.state)).action).toBe("remarcou");
    expect(deps.move).toHaveBeenCalledWith("a1", SLOTS[1]);
  });
  it("em cima da hora quem remarca é a recepção", async () => {
    const t = await setup({ upcoming: async () => [appt({ startsAt: "2026-12-25T20:00:00Z" })] }).talk(["remarcar"]);
    expect(t.handoff!.reason).toContain("menos de 12 horas");
  });
  it("com dois horários, pergunta qual", async () => {
    const { deps, talk } = setup({ upcoming: async () => [appt(), appt({ id: "a2", label: "qui, 31/12 às 10:00 com Ana Souza" })] });
    const t = await talk(["remarcar"]);
    expect(t.state.step).toBe("QUAL");
    await talk(["2", "4", "1", "sim"], t.state);
    expect(deps.move).toHaveBeenCalledWith("a2", expect.anything());
  });
  it("botão do aviso já sabe o horário; se ele não é deste número, recepção", async () => {
    const { ctx } = setup();
    expect((await startReschedule("a1", IDLE, ctx)).state.step).toBe("PERIODO");
    expect((await startReschedule("outro", IDLE, ctx)).handoff).toBeDefined();
  });
  it("consulta mostra só os horários deste número; número sem cadastro não recebe nada de ninguém", async () => {
    expect((await setup().talk(["quando é minha consulta?"])).replies.join()).toContain("João: ter, 29/12 às 14:00");
    const { deps, talk } = setup({ patients: async () => [] });
    expect((await talk(["quando é minha consulta?"])).handoff).toBeDefined();
    expect(deps.upcoming).not.toHaveBeenCalled();
  });
});

describe("o que sempre vai para a recepção", () => {
  it.each(["quero cancelar", "quanto custa?", "meu exame deu alterado, é grave? qual remédio tomar", "quero falar com atendente"])("%s", async (text) => {
    const { deps, talk } = setup();
    for (const before of [[], ["quero marcar"], ["quero marcar", "1", "1", "1", "4"]]) {
      expect((await talk([...before, text])).handoff).toBeDefined();
    }
    expect(deps.book).not.toHaveBeenCalled();
  });
  it("risco à vida: telefones de emergência e destaque, em qualquer ponto, até no lugar do nome", async () => {
    const { talk } = setup({ patients: async () => [] });
    for (const before of [[], ["quero marcar"]]) {
      const t = await talk([...before, "quero morrer"]);
      expect(t.handoff!.urgent).toBe(true);
      expect(t.replies.join()).toMatch(/188.*|192/);
    }
  });
  it("não entendeu duas vezes", async () => {
    const { talk } = setup();
    const t = await talk(["quero marcar", "blz então"]);
    expect(t.handoff).toBeUndefined();
    expect(t.replies.join()).toContain("Para quem é o horário?");
    expect((await talk(["sei la"], t.state)).handoff!.reason).toContain("duas vezes");
  });
  it("sem IA, pedido que as regras não entendem", async () => {
    expect((await setup().talk(["aquele assunto de ontem"])).handoff!.reason).toBe("Não entendi o pedido.");
  });
});

describe("com o Claude (respostas simuladas)", () => {
  it("só é chamado quando as regras não bastam, e nunca com nomes de pacientes", async () => {
    const interpret = vi.fn(async () => reading({ intent: "MARCAR" }));
    const { talk } = setup({ interpret });
    await talk(["quero marcar"]);
    expect(interpret).not.toHaveBeenCalled();
    const t = await talk(["será que vocês conseguem me encaixar"]);
    expect(t.state.step).toBe("PACIENTE");
    await talk(["o mais velho"], t.state);
    expect(interpret).toHaveBeenCalledOnce();
    const s = setup({ interpret, patients: async () => [] });
    await s.talk(["quero marcar", "Pedro Lima", "nasceu ano passado"]);
    expect(interpret).toHaveBeenCalledOnce();
  });
  it("entende escolha e preferência em frase livre", async () => {
    const { talk } = setup({ interpret: async (q) => (q.question?.startsWith("Qual destes") ? reading({ intent: "ESCOLHA", option: 2 }) : reading({ intent: "PREFERENCIA", preference: { weekdays: [1] } })) });
    const t = await talk(["quero marcar", "1", "1", "1", "logo no comecinho da outra"]);
    expect(t.state.offers!.every((s) => s.date === "2026-12-28")).toBe(true);
    expect((await talk(["essa do meio me serve bem"], t.state)).state.step).toBe("CONFERE");
  });
  it("escolha fora da lista, falha ou incerteza não viram ação", async () => {
    for (const interpret of [async () => reading({ intent: "ESCOLHA", option: 99 }), async () => { throw new Error("fora do ar"); }, async () => reading({})]) {
      const { deps, talk } = setup({ interpret: interpret as Deps["interpret"] });
      const t = await talk(["quero marcar", "1", "1", "1", "4", "1", "então né"]);
      expect(t.state.step).toBe("CONFERE");
      expect(deps.book).not.toHaveBeenCalled();
    }
  });
  it("confirma só quando há um único horário", async () => {
    const interpret = async () => reading({ intent: "CONFIRMAR" });
    const one = setup({ interpret });
    expect((await one.talk(["estaremos presentes com certeza"])).action).toBe("confirmou");
    const two = setup({ interpret, upcoming: async () => [appt(), appt({ id: "a2" })] });
    expect((await two.talk(["estaremos presentes com certeza"])).handoff).toBeDefined();
    expect(two.deps.confirm).not.toHaveBeenCalled();
  });
  it("urgência percebida só pelo Claude também é tratada", async () => {
    const t = await setup({ interpret: async () => reading({ intent: "URGENCIA" }) }).talk(["não aguento mais nada disso"]);
    expect(t.handoff!.urgent).toBe(true);
  });
  it("saída do modelo com data torta ou dia inválido é ignorada", () => {
    expect(toReading({ intencao: "PREFERENCIA", opcao: null, data_inicial: "amanhã", data_final: null, dias_da_semana: [9], periodo: null }).preference).toBeNull();
    expect(toReading({ intencao: "PREFERENCIA", opcao: null, data_inicial: "2026-12-28", data_final: "2026-01-01", dias_da_semana: [], periodo: null }).preference).toEqual({ from: "2026-12-28", to: "2026-12-28" });
  });
});
