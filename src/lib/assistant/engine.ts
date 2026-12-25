import { classifyReply } from "../messaging/policy";
import { PERIODS, type Period } from "../growth";
import type { FreeSlot } from "../availability";
import { weekday } from "../calendar";
import type { Interpreter, Reading } from "./interpreter";
import {
  ageOn, firstName, isHoliday, isNo, isQuit, pickOption, readBirth, readIntent, readName, readPreference, readTime, slotLabel, spreadByDay, todayOf,
  type AssistantIntent, type AssistantSettings, type Option, type Preference,
} from "./policy";

/**
 * Conversa da secretária virtual. Recebe a mensagem e o ponto em que a conversa parou e devolve as respostas,
 * o próximo ponto e, se for o caso, por que a recepção precisa assumir. Banco e rede entram só por `deps`,
 * então o simulador roda a mesma conversa sem gravar nada.
 */
export type Step =
  | "MENU" | "PACIENTE" | "NOME" | "NASCIMENTO" | "RESPONSAVEL" | "SERVICO" | "CONVENIO" | "QUAL" | "PERIODO" | "HORARIO" | "CONFERE" | "ESPERA";

export type NewPatient = { name: string; birth?: string; guardian?: string };
export type State = {
  step: Step | null;
  flow?: "MARCAR" | "REMARCAR";
  question?: string;
  options?: Option[];
  misses?: number;
  /** Já se apresentou nesta conversa */
  greeted?: boolean;
  patient?: { id: string; name: string };
  newPatient?: NewPatient;
  service?: Option;
  /** null = particular */
  insurance?: Option | null;
  packageId?: string;
  professional?: Option;
  appointment?: Upcoming;
  preference?: Preference;
  offers?: FreeSlot[];
  page?: number;
  choice?: FreeSlot;
};
export const IDLE: State = { step: null };

export type Upcoming = {
  id: string; patientId: string; patientName: string; startsAt: string; label: string;
  serviceId: string; serviceName: string; insuranceId: string | null; professionalId: string; professionalName: string;
  /** Validade do pacote (AAAA-MM-DD): não remarcar para depois dela */
  until: string | null;
};
export type SlotSearch = {
  serviceId: string; insuranceId: string | null; professionalId: string | null; patientId: string | null;
  from: string; days: number; period: Period | null; ignoreAppointmentId: string | null;
};
export type BookingRequest = {
  patientId: string | null; newPatient: NewPatient | null; serviceId: string; insuranceId: string | null; packageId: string | null; slot: FreeSlot;
};
/** ocupado = o horário acabou de ser preenchido; recepcao = regra que pede uma pessoa */
export type Outcome = { ok: true } | { ok: false; why: "ocupado" } | { ok: false; why: "recepcao"; reason: string };

export type Deps = {
  patients(): Promise<{ id: string; name: string; active: boolean }[]>;
  services(): Promise<Option[]>;
  insurances(): Promise<Option[]>;
  upcoming(patientIds: string[]): Promise<Upcoming[]>;
  /** Pacote com saldo e profissional que já acompanha o paciente neste serviço */
  history(patientId: string, serviceId: string): Promise<{ packageId: string | null; insuranceId: string | null; professional: Option | null; until: string | null }>;
  slots(q: SlotSearch): Promise<FreeSlot[]>;
  book(r: BookingRequest): Promise<Outcome>;
  move(appointmentId: string, slot: FreeSlot): Promise<Outcome>;
  confirm(appointmentId: string): Promise<boolean>;
  waitlist(r: Omit<BookingRequest, "slot" | "insuranceId" | "packageId"> & { professionalId: string | null; preference: Preference }): Promise<Outcome>;
  interpret: Interpreter | null;
};

export type Turn = {
  state: State;
  replies: string[];
  /** Presente = a recepção assume; o texto aparece na fila dela */
  handoff?: { reason: string; urgent: boolean };
  action?: "marcou" | "remarcou" | "confirmou" | "espera";
};

export type Context = { settings: AssistantSettings; clinic: string; now: Date; deps: Deps; bookingsToday: number };

export const MAX_BOOKINGS_PER_DAY = 2;
const PAGE = 3;
const HANDOFF_TEXT = "Vou passar a sua mensagem para a recepção, que responde por aqui assim que puder.";
const URGENT_TEXT =
  "Sou um atendimento automático e não consigo ajudar em uma emergência. Se há risco agora, ligue 192 (SAMU) ou 190 (Polícia). Para conversar com alguém a qualquer hora, o CVV atende de graça no 188. Já avisei a recepção.";
const PERIOD_OPTIONS: Option[] = [...PERIODS.map(([id, label]) => ({ id, label })), { id: "TODOS", label: "Tanto faz" }];
const OTHER = "outra";
const MORE = "mais";

const ask = (state: State, step: Step, question: string, options?: Option[], intro: string[] = []): Turn => ({
  state: { ...state, step, question, options, misses: 0, greeted: true },
  replies: [...intro, options ? `${question}\n${options.map((o, i) => `${i + 1}) ${o.label}`).join("\n")}` : question],
});

/** Resumo do que já foi coletado, para a recepção não perguntar de novo. */
function summary(s: State): string {
  const who = s.patient?.name ?? (s.newPatient ? `${s.newPatient.name} (sem cadastro${s.newPatient.birth ? `, nasc. ${s.newPatient.birth.split("-").reverse().join("/")}` : ""}${s.newPatient.guardian ? `, resp. ${s.newPatient.guardian}` : ""})` : null);
  const parts = [
    who, s.service?.label ?? s.appointment?.serviceName, s.insurance === null ? "Particular" : s.insurance?.label, s.appointment && `horário atual ${s.appointment.label}`,
    s.choice && `escolheu ${slotLabel(s.choice)}`,
  ].filter(Boolean);
  return parts.length ? ` Já informado: ${parts.join(", ")}.` : "";
}

const handoff = (s: State, reason: string, replies = [HANDOFF_TEXT], urgent = false): Turn => ({
  state: IDLE, replies, handoff: { reason: `${reason}.${summary(s)}`, urgent },
});

/** Áudio, foto e documento: só uma pessoa abre. */
export const receiveMedia = (state: State): Turn => handoff(state, "Mandou áudio ou arquivo", [`Ainda não consigo abrir áudios nem arquivos. ${HANDOFF_TEXT}`]);

const REASON: Partial<Record<AssistantIntent, string>> = {
  CANCELAR: "Pediu para cancelar", DUVIDA: "Tem uma dúvida", HUMANO: "Pediu para falar com a recepção",
};

export async function converse(text: string, state: State, ctx: Context): Promise<Turn> {
  const today = todayOf(ctx.now);
  let intent = readIntent(text);
  if (intent === "URGENCIA") return handoff(state, "URGENTE: possível risco. Leia a mensagem agora", [URGENT_TEXT], true);

  if (state.step) {
    // Nome e nascimento são dados do paciente: só regras, nunca o Claude
    if (state.step === "NOME" || state.step === "NASCIMENTO" || state.step === "RESPONSAVEL") return typed(text, state, ctx, today);
    if (isQuit(text) && state.flow === "MARCAR") {
      return { state: { step: null, greeted: true }, replies: ["Tudo bem, não marquei nada. Se quiser desmarcar um horário que já existe, escreva \"desmarcar meu horário\"."] };
    }
    const local = await answer(text, state, ctx, today, intent);
    if (local) return local;
  }
  let reading: Reading | null = null;
  // As opções destas perguntas trazem nomes de pacientes, que não saem do sistema
  if ((!intent || state.step) && ctx.deps.interpret && state.step !== "PACIENTE" && state.step !== "QUAL") {
    reading = await ctx.deps
      .interpret({ text, question: state.step ? (state.question ?? null) : null, options: (state.step && state.options?.map((o) => o.label)) || [], today })
      .catch((e: unknown) => {
        console.error("secretária virtual: leitura falhou", e instanceof Error ? e.message : e);
        return null;
      });
    if (reading?.intent === "URGENCIA") return handoff(state, "URGENTE: possível risco. Leia a mensagem agora", [URGENT_TEXT], true);
    if (state.step && reading) {
      const picked = reading.intent === "ESCOLHA" && reading.option ? state.options?.[reading.option - 1] : null;
      const next = picked ? await choose(picked, state, ctx, today) : null;
      if (next) return next;
      if (reading.preference && WHEN.includes(state.step) && (reading.intent === "PREFERENCIA" || reading.intent === state.flow)) return offer({ ...state, preference: reading.preference }, ctx, today);
    }
    if (reading && !["ESCOLHA", "PREFERENCIA", "INCERTO"].includes(reading.intent)) intent = reading.intent as AssistantIntent;
  }

  if (intent === "CANCELAR" || intent === "DUVIDA" || intent === "HUMANO") return handoff(state, REASON[intent]!);
  if (state.step) {
    if (intent && intent !== "SAUDACAO" && intent !== state.flow && state.step === "MENU") return begin(intent, text, state, ctx, reading?.preference ?? null);
    if (/\?/.test(text)) return handoff(state, REASON.DUVIDA!);
    if ((state.misses ?? 0) >= 1) return handoff(state, "Não entendi a resposta duas vezes");
    return {
      state: { ...state, misses: (state.misses ?? 0) + 1 },
      replies: [`Não entendi. Responda com o número da opção ou escreva RECEPÇÃO para falar com uma pessoa.\n\n${state.question}${state.options ? `\n${state.options.map((o, i) => `${i + 1}) ${o.label}`).join("\n")}` : ""}`],
    };
  }
  return begin(intent, text, state, ctx, reading?.preference ?? null);
}

const WHEN: Step[] = ["PERIODO", "HORARIO", "CONFERE"];

/** Início de uma conversa ou de um novo pedido. */
async function begin(intent: AssistantIntent | null, text: string, prev: State, ctx: Context, read: Preference | null): Promise<Turn> {
  const { settings: s, deps, clinic } = ctx;
  const state: State = { step: null, greeted: prev.greeted };
  const intro = prev.greeted ? [] : [`Olá! Sou a assistente virtual do ${clinic}, um atendimento automático. Para falar com uma pessoa, escreva RECEPÇÃO a qualquer momento.`];
  const preference = read ?? readPreference(text, todayOf(ctx.now)) ?? undefined;

  if (intent === "SAUDACAO") {
    // "Obrigado" depois de resolver não precisa abrir o menu de novo
    if (prev.greeted) return { state: prev, replies: [] };
    return ask(state, "MENU", "Como posso ajudar?", menu(s), intro);
  }
  if (intent === "MARCAR") {
    if (!s.marcar || !(await deps.services()).length) return handoff(state, "Quer marcar um horário", [...intro, HANDOFF_TEXT]);
    if (ctx.bookingsToday >= MAX_BOOKINGS_PER_DAY) return handoff(state, `Quer marcar mais um horário (já marcou ${ctx.bookingsToday} hoje)`);
    return withIntro(await who({ ...state, flow: "MARCAR", preference }, ctx), intro);
  }
  if (intent === "REMARCAR" || intent === "CONSULTAR" || intent === "CONFIRMAR") {
    if (intent === "REMARCAR" && !s.remarcar) return handoff(state, "Quer remarcar", [...intro, HANDOFF_TEXT]);
    const mine = (await deps.patients()).filter((p) => p.active);
    const list = mine.length ? await deps.upcoming(mine.map((p) => p.id)) : [];
    if (!list.length) return handoff(state, `Quer ${{ REMARCAR: "remarcar", CONSULTAR: "saber o horário", CONFIRMAR: "confirmar" }[intent]}, mas este número não tem horário marcado`, [...intro, `Não encontrei horário marcado para este número. ${HANDOFF_TEXT}`]);
    if (intent === "CONSULTAR") {
      return { state: { ...state, greeted: true }, replies: [...intro, `Horários marcados:\n${list.map((a) => `• ${firstName(a.patientName)}: ${a.label}`).join("\n")}\n\nSe precisar mudar algum, escreva REMARCAR.`] };
    }
    if (intent === "CONFIRMAR") {
      // Com mais de um horário não dá para saber qual ele confirmou
      if (list.length > 1 || !(await deps.confirm(list[0].id))) return handoff(state, "Parece confirmar presença, mas não ficou claro de qual horário", [...intro, HANDOFF_TEXT]);
      return { state: { ...state, greeted: true }, replies: [...intro, `Presença confirmada: ${list[0].label}. Até lá!`], action: "confirmou" };
    }
    // Sem usar o dia citado: "remarcar a de quinta" fala do horário atual, e não do novo
    const next: State = { ...state, flow: "REMARCAR" };
    if (list.length === 1) return withIntro(await reschedule(list[0], next, ctx), intro);
    return ask(next, "QUAL", "Qual horário você quer remarcar?", list.slice(0, 8).map((a) => ({ id: a.id, label: `${firstName(a.patientName)}: ${a.label}` })), intro);
  }
  return handoff(state, intent ? (REASON[intent] ?? "Precisa de leitura") : "Não entendi o pedido", [...intro, HANDOFF_TEXT]);
}

/** Pedido de remarcação feito no botão do aviso: já se sabe qual é o horário. */
export async function startReschedule(appointmentId: string, state: State, ctx: Context): Promise<Turn> {
  const mine = (await ctx.deps.patients()).filter((p) => p.active);
  const a = (await ctx.deps.upcoming(mine.map((p) => p.id))).find((x) => x.id === appointmentId);
  if (!a) return handoff(state, "Pediu para remarcar pelo botão");
  return reschedule(a, { step: null, greeted: true, flow: "REMARCAR" }, ctx);
}

const withIntro = (t: Turn, intro: string[]): Turn => ({ ...t, replies: [...intro, ...t.replies] });

const menu = (s: AssistantSettings): Option[] => [
  ...(s.marcar && s.serviceIds.length ? [{ id: "MARCAR", label: "Marcar um horário" }] : []),
  ...(s.remarcar ? [{ id: "REMARCAR", label: "Remarcar um horário" }] : []),
  { id: "CONSULTAR", label: "Ver meus horários" },
  { id: "HUMANO", label: "Falar com a recepção" },
];

/** Resposta às perguntas com opções, só com as regras. null = não entendeu. */
async function answer(text: string, state: State, ctx: Context, today: string, intent: AssistantIntent | null): Promise<Turn | null> {
  const picked = pickOption(text, state.options ?? []);
  if (picked) return choose(picked, state, ctx, today);
  if (intent === "DUVIDA" || intent === "HUMANO" || intent === "CANCELAR") return null;
  if (state.step === "CONFERE" || state.step === "ESPERA") {
    if (classifyReply(text) === "CONFIRMOU") return choose({ id: "SIM", label: "" }, state, ctx, today);
    if (isNo(text)) return choose({ id: "NAO", label: "" }, state, ctx, today);
  }
  if (!WHEN.includes(state.step!) || text.length > 80) return null;
  if (state.step === "HORARIO") {
    const time = readTime(text);
    const same = time === null ? [] : page(state).filter((o) => o.minutes === time);
    if (same.length === 1) return check(same[0], state);
  }
  const preference = readPreference(text, today);
  return preference ? offer({ ...state, preference }, ctx, today) : null;
}

const key = (s: FreeSlot) => `${s.date}|${s.minutes}|${s.professionalId}`;
const page = (s: State) => (s.offers ?? []).slice((s.page ?? 0) * PAGE, ((s.page ?? 0) + 1) * PAGE);

async function choose(o: Option, state: State, ctx: Context, today: string): Promise<Turn | null> {
  const { deps } = ctx;
  switch (state.step) {
    case "MENU":
      return o.id === "HUMANO" ? handoff(state, REASON.HUMANO!) : begin(o.id as AssistantIntent, "", state, ctx, null);
    case "PACIENTE":
      if (o.id === OTHER) return askName(state);
      return askService({ ...state, patient: { id: o.id, name: (await deps.patients()).find((p) => p.id === o.id)?.name ?? o.label } }, ctx);
    case "SERVICO":
      return afterService({ ...state, service: o }, ctx);
    case "CONVENIO":
      if (o.id === OTHER) return handoff(state, "Quer marcar por convênio");
      return when({ ...state, insurance: o.id === "PARTICULAR" ? null : o }, ctx);
    case "QUAL": {
      const mine = (await deps.patients()).filter((p) => p.active);
      const a = (await deps.upcoming(mine.map((p) => p.id))).find((x) => x.id === o.id);
      return a ? reschedule(a, state, ctx) : handoff(state, "Quer remarcar um horário que mudou agora há pouco");
    }
    case "PERIODO":
      return offer({ ...state, preference: o.id === "TODOS" ? {} : { period: o.id as Period } }, ctx, today);
    case "HORARIO": {
      if (o.id === MORE) return showPage({ ...state, page: (state.page ?? 0) + 1 });
      const slot = state.offers?.find((s) => key(s) === o.id);
      return slot ? check(slot, state) : null;
    }
    case "CONFERE":
      if (o.id === "NAO") return showPage({ ...state, choice: undefined, page: 0 });
      return o.id === "SIM" ? finish(state, ctx, today) : null;
    case "ESPERA": {
      if (o.id === "NAO") return { state: { step: null, greeted: true }, replies: ["Tudo bem. Se quiser tentar outro dia, é só escrever."] };
      if (o.id !== "SIM") return null;
      const r = await deps.waitlist({
        patientId: state.patient?.id ?? null, newPatient: state.newPatient ?? null, serviceId: state.service!.id,
        professionalId: state.professional?.id ?? null, preference: state.preference ?? {},
      });
      if (!r.ok) return handoff(state, r.why === "recepcao" ? r.reason : "Quer entrar na lista de espera");
      return { state: { step: null, greeted: true }, replies: ["Pronto, você está na lista de espera. Quando abrir um horário, a recepção chama por aqui."], action: "espera" };
    }
  }
  return null;
}

/* ---------------- Marcar ---------------- */

async function who(state: State, ctx: Context): Promise<Turn> {
  const all = await ctx.deps.patients();
  const active = all.filter((p) => p.active);
  if (!active.length) return all.length ? handoff(state, "Quer marcar, mas a ficha deste número está inativa") : askName(state);
  return ask(state, "PACIENTE", "Para quem é o horário?", [...active.slice(0, 8).map((p) => ({ id: p.id, label: firstName(p.name) })), { id: OTHER, label: "Outra pessoa" }]);
}

const askName = (s: State) =>
  ask({ ...s, patient: undefined }, "NOME", "Qual é o nome completo do paciente? Usamos os dados que você enviar só para o cadastro e o agendamento.");

async function typed(text: string, state: State, ctx: Context, today: string): Promise<Turn> {
  if (isQuit(text)) return { state: { step: null, greeted: true }, replies: ["Tudo bem, não marquei nada."] };
  const again = (hint: string): Turn =>
    /\?/.test(text) || readIntent(text) || (state.misses ?? 0) >= 1
      ? handoff(state, "Começou a marcar e escreveu outra coisa no lugar dos dados")
      : { state: { ...state, misses: (state.misses ?? 0) + 1 }, replies: [hint] };
  if (state.step === "NASCIMENTO") {
    const birth = readBirth(text, today);
    if (!birth) return again("Preciso da data de nascimento no formato dia/mês/ano, por exemplo 05/03/2018.");
    const next = { ...state, newPatient: { ...state.newPatient!, birth } };
    return ageOn(birth, today) < 18 ? ask(next, "RESPONSAVEL", "Como o paciente é menor de idade, qual é o nome completo do responsável?") : askService(next, ctx);
  }
  const name = readIntent(text) ? null : readName(text);
  if (!name) return again("Preciso do nome e do sobrenome, sem abreviar.");
  if (state.step === "RESPONSAVEL") return askService({ ...state, newPatient: { ...state.newPatient!, guardian: name } }, ctx);
  return ask({ ...state, newPatient: { name } }, "NASCIMENTO", "Qual é a data de nascimento? (dia/mês/ano)");
}

async function askService(state: State, ctx: Context): Promise<Turn> {
  const services = await ctx.deps.services();
  if (!services.length) return handoff(state, "Quer marcar um horário");
  return ask(state, "SERVICO", "O que você quer marcar?", [...services]);
}

async function afterService(state: State, ctx: Context): Promise<Turn> {
  const h = state.patient ? await ctx.deps.history(state.patient.id, state.service!.id) : null;
  const next: State = { ...state, professional: h?.professional ?? undefined };
  if (h?.packageId) {
    // Sessão de pacote: sai do saldo, no convênio do pacote
    return when({ ...next, packageId: h.packageId, insurance: h.insuranceId ? { id: h.insuranceId, label: "convênio do pacote" } : null }, ctx);
  }
  return ask(next, "CONVENIO", "O atendimento vai ser particular ou por convênio?", [
    { id: "PARTICULAR", label: "Particular" }, ...(await ctx.deps.insurances()), { id: OTHER, label: "Outro convênio" },
  ]);
}

/** Se a pessoa já disse quando quer, procura direto; senão, pergunta. */
function when(state: State, ctx: Context): Promise<Turn> | Turn {
  if (state.preference) return offer(state, ctx, todayOf(ctx.now));
  return ask(state, "PERIODO", "Qual período é melhor? Você também pode escrever o dia, por exemplo \"quinta de manhã\".", PERIOD_OPTIONS);
}

/* ---------------- Remarcar ---------------- */

function reschedule(a: Upcoming, state: State, ctx: Context): Promise<Turn> | Turn {
  const next: State = {
    ...state, flow: "REMARCAR", appointment: a, patient: { id: a.patientId, name: a.patientName }, service: { id: a.serviceId, label: a.serviceName },
    professional: { id: a.professionalId, label: a.professionalName },
  };
  if (new Date(a.startsAt).getTime() - ctx.now.getTime() < ctx.settings.minLeadHours * 3_600_000) {
    return handoff(next, `Quer remarcar com menos de ${ctx.settings.minLeadHours} horas de antecedência`, [`Seu horário (${a.label}) já está próximo, então quem remarca é a recepção. ${HANDOFF_TEXT}`]);
  }
  const t = when(next, ctx);
  const intro = [`Vamos remarcar o horário de ${a.label}. Ele continua valendo até você escolher outro.`];
  return t instanceof Promise ? t.then((x) => withIntro(x, intro)) : withIntro(t, intro);
}

/* ---------------- Horários ---------------- */

async function search(state: State, ctx: Context, today: string): Promise<FreeSlot[]> {
  const p = state.preference ?? {};
  const last = addDaysISO(today, ctx.settings.maxDays);
  const from = p.from && p.from > today ? p.from : today;
  const packageUntil = state.packageId ? (await ctx.deps.history(state.patient!.id, state.service!.id)).until : null;
  const to = [last, p.to, state.appointment?.until, packageUntil].filter((d): d is string => !!d).sort()[0];
  if (from > to) return [];
  const days = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;
  const found = await ctx.deps.slots({
    serviceId: state.service!.id,
    insuranceId: state.appointment ? state.appointment.insuranceId : (state.insurance?.id ?? null),
    professionalId: state.professional?.id ?? null, patientId: state.patient?.id ?? null,
    from, days, period: p.period ?? null, ignoreAppointmentId: state.appointment?.id ?? null,
  });
  const earliest = ctx.now.getTime() + ctx.settings.minLeadHours * 3_600_000;
  const at = (s: FreeSlot) => Date.parse(`${s.date}T00:00:00-03:00`) + s.minutes * 60_000;
  return spreadByDay(
    found.filter((s) => at(s) >= earliest && !isHoliday(s.date) && s.date <= to && (!p.weekdays?.length || p.weekdays.includes(weekday(s.date))) && at(s) !== Date.parse(state.appointment?.startsAt ?? "")),
  ).slice(0, 12);
}

const addDaysISO = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

async function offer(state: State, ctx: Context, today: string, intro: string[] = []): Promise<Turn> {
  const offers = await search(state, ctx, today);
  if (offers.length) return showPage({ ...state, offers, page: 0, choice: undefined }, intro);
  // Nada no dia ou período pedido: mostra os mais próximos em vez de fazer a pessoa adivinhar
  if (Object.keys(state.preference ?? {}).length) {
    const near = await search({ ...state, preference: {} }, ctx, today);
    if (near.length) return showPage({ ...state, preference: {}, offers: near, page: 0, choice: undefined }, [...intro, "Não há horário livre nesse dia ou período. Veja os mais próximos."]);
  }
  if (state.flow === "REMARCAR") return handoff(state, `Quer remarcar e não há horário livre nos próximos ${ctx.settings.maxDays} dias`);
  return ask(state, "ESPERA", `Não há horário livre nos próximos ${ctx.settings.maxDays} dias. Quer entrar na lista de espera?`, [{ id: "SIM", label: "Sim" }, { id: "NAO", label: "Não" }], intro);
}

function showPage(state: State, intro: string[] = []): Turn {
  const slots = page(state);
  if (!slots.length) return ask({ ...state, preference: undefined }, "PERIODO", "Esses eram todos os horários dessa busca. Quer tentar outro dia ou período?", PERIOD_OPTIONS, intro);
  const sorted = [...slots].sort((a, b) => a.date.localeCompare(b.date) || a.minutes - b.minutes);
  return ask(state, "HORARIO", "Qual destes horários fica melhor?", [...sorted.map((s) => ({ id: key(s), label: slotLabel(s) })), { id: MORE, label: "Ver outros horários" }], intro);
}

function check(slot: FreeSlot, state: State): Turn {
  const name = firstName(state.patient?.name ?? state.newPatient?.name ?? "");
  return ask({ ...state, choice: slot }, "CONFERE", `Posso ${state.flow === "REMARCAR" ? "mudar" : "marcar"} o horário de ${name} para ${slotLabel(slot)}?`, [{ id: "SIM", label: "Sim" }, { id: "NAO", label: "Não, ver outros" }]);
}

async function finish(state: State, ctx: Context, today: string): Promise<Turn> {
  const slot = state.choice!;
  const moving = state.flow === "REMARCAR";
  const r = moving
    ? await ctx.deps.move(state.appointment!.id, slot)
    : await ctx.deps.book({
        patientId: state.patient?.id ?? null, newPatient: state.newPatient ?? null, serviceId: state.service!.id,
        insuranceId: state.insurance?.id ?? null, packageId: state.packageId ?? null, slot,
      });
  if (r.ok) {
    return {
      state: { step: null, greeted: true }, action: moving ? "remarcou" : "marcou",
      replies: [`${moving ? "Remarcado" : "Marcado"}: ${slotLabel(slot)}. Se precisar mudar, escreva REMARCAR.`],
    };
  }
  if (r.why === "recepcao") return handoff(state, r.reason);
  return offer(state, ctx, today, ["Esse horário acabou de ser ocupado."]);
}
