/**
 * Regras puras da secretária virtual (sem banco e sem rede): o que a mensagem pede, qual opção foi escolhida
 * e em que dia e período procurar. O que as regras não entendem com clareza volta como null.
 */
import { fmtHM, monthStart, spDateOf, weekday, WEEKDAY_SHORT, weekStart } from "../calendar";
import { addDays } from "../format";
import type { Period } from "../growth";

export type AssistantSettings = {
  mode: "desligada" | "ligada";
  /** Usar o Claude para entender o que as regras não entendem. Sem isso, a dúvida vai direto para a recepção */
  ai: boolean;
  marcar: boolean;
  remarcar: boolean;
  /** Serviços que ela pode marcar sozinha */
  serviceIds: string[];
  /** Convênios que ela pode marcar sozinha; os outros vão para a recepção */
  insuranceIds: string[];
  minLeadHours: number;
  maxDays: number;
};

/** Marcar começa desligado: a clínica escolhe antes quais serviços. */
export const DEFAULT_ASSISTANT: AssistantSettings = {
  mode: "desligada", ai: false, marcar: false, remarcar: true, serviceIds: [], insuranceIds: [], minLeadHours: 12, maxDays: 30,
};

export type AssistantIntent =
  | "MARCAR" | "REMARCAR" | "CONFIRMAR" | "CONSULTAR" | "CANCELAR" | "DUVIDA" | "HUMANO" | "URGENCIA" | "SAUDACAO";

/** Quando o paciente prefere ser atendido. Vazio = tanto faz. */
export type Preference = { from?: string; to?: string; weekdays?: number[]; period?: Period };

export const plain = (text: string) =>
  text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9/:\s]/g, " ").replace(/\s+/g, " ").trim();

const GREETING = /\b(oi+|ola|opa|bom dia|boa tarde|boa noite|tudo bem|tudo bom|como vai|obrigad[oa])\b/g;
const withoutGreeting = (t: string) => t.replace(GREETING, " ").replace(/\s+/g, " ").trim();

const URGENT =
  /\b(suicid\w*|me matar|tirar (a )?(minha|propria) vida|acabar com (a )?minha vida|(nao quero|sem vontade de) (mais )?viver|quero morrer|me machucar|me cortar|automutila\w*|emergencia|nao (consig[ao]|esta|ta) (mais )?respira\w*|falta de ar|convuls\w*|overdose|desmaiou|violencia|abus(o|ada|ado|ou)|estupr\w*|me bateu)\b/;
const HUMAN = /\b(recepcao|atendente|secretaria|humano|falar com (alguem|uma pessoa|voces))\b/;
const QUESTION =
  /\b(quanto|preco|precos|valor|valores|custa|custam|desconto|endereco|onde fica|estacionamento|aceita|aceitam|atende|atendem|reembolso|recibo|nota fiscal|boleto|pagar|pagamento|pix|laudo|resultado|exame ficou|relatorio|declaracao|atestado|remedio|medicamento|dor|sintoma\w*|exercicio\w*|normal que)\b/;
const RESCHEDULE = /\b(remarcar|reagendar|(trocar|mudar|alterar) (o |a |de |meu |minha )?(horario|dia|data|consulta|sessao)|outro horario|adiar|antecipar)\b/;
const CANCEL = /\b(cancelar|cancela|cancelamento|desmarcar|desmarca|nao vou poder|nao poderei|nao consigo ir|nao vou conseguir|nao vou mais)\b/;
const BOOK = /\b(marcar|agendar|agendamento|marcacao|tem (algum )?(horario|vaga)|horarios? (disponive(l|is)|livres?)|(quero|queria|gostaria de|preciso de) (um |uma )?(consulta|avaliacao|horario|sessao|exame))\b/;
const MINE = /\b(meus horarios|minhas (consultas|sessoes)|(qual|quando|que horas?|que dia)\b.*\b(minha|meu|consulta|sessao|horario))\b/;

/** O que a mensagem pede? null = não deu para saber só pelas regras. */
export function readIntent(text: string): AssistantIntent | null {
  const all = plain(text);
  if (URGENT.test(all)) return "URGENCIA";
  const t = withoutGreeting(all);
  if (!t) return all ? "SAUDACAO" : null;
  if (HUMAN.test(t)) return "HUMANO";
  if (QUESTION.test(t)) return "DUVIDA";
  // Dois pedidos na mesma mensagem: não escolher por conta própria
  const asks = ([["CANCELAR", CANCEL], ["REMARCAR", RESCHEDULE], ["CONSULTAR", MINE], ["MARCAR", BOOK]] as const).filter(([, re]) => re.test(t)).map(([i]) => i);
  if (asks.length === 1) return t.length <= 200 ? asks[0] : null;
  return null;
}

/** "Desisti" no meio de um agendamento, sem dizer que quer cancelar um horário já marcado. */
export const isQuit = (text: string) => /^(cancelar|cancela|desisto|desisti|deixa( pra la| para la)?|parar|nao quero( mais)?|esquece)$/.test(plain(text));
export const isNo = (text: string) => /^(nao|n|nao quero|nenhum|nenhuma|outro|outros)( obrigad[oa])?$/.test(plain(text));

export type Option = { id: string; label: string };

/** Escolha numa lista numerada: pelo número ou por um trecho que só exista em uma das opções. */
export function pickOption(text: string, options: Option[]): Option | null {
  const t = plain(text);
  const n = /^(?:opcao |numero |a |o )?(\d{1,2})$/.exec(t);
  if (n) return options[Number(n[1]) - 1] ?? null;
  if (t.length < 3) return null;
  const exact = options.filter((o) => plain(o.label) === t);
  if (exact.length === 1) return exact[0];
  const hits = options.filter((o) => plain(o.label).includes(t));
  return hits.length === 1 ? hits[0] : null;
}

const DAYS: [RegExp, number][] = [
  [/\bdomingos?\b/, 0], [/\bsegundas?\b/, 1], [/\btercas?\b/, 2], [/\bquartas?\b/, 3], [/\bquintas?\b/, 4], [/\bsextas?\b/, 5], [/\bsabados?\b/, 6],
];

const isDate = (d: string) => {
  const x = new Date(`${d}T12:00:00Z`);
  return !Number.isNaN(x.getTime()) && x.toISOString().slice(0, 10) === d;
};

/** Dia, período ou dias da semana citados. null = a mensagem não fala de quando. */
export function readPreference(text: string, today: string): Preference | null {
  const t = withoutGreeting(plain(text));
  const p: Preference = {};
  if (/\b(manha|cedo)\b/.test(t)) p.period = "MANHA";
  else if (/\btarde\b/.test(t)) p.period = "TARDE";
  else if (/\bnoite\b/.test(t)) p.period = "NOITE";
  const weekdays = DAYS.filter(([re]) => re.test(t)).map(([, d]) => d);
  const dm = /\b(\d{1,2})\/(\d{1,2})\b/.exec(t);
  const only = /\bdia (\d{1,2})\b/.exec(t);
  const day = (d: string) => Object.assign(p, { from: d, to: d });
  if (/\bdepois de amanha\b/.test(t)) day(addDays(today, 2));
  else if (/\bamanha\b/.test(t)) day(addDays(today, 1));
  else if (/\bhoje\b/.test(t)) day(today);
  else if (dm || only) {
    const dd = (dm ?? only)![1].padStart(2, "0");
    let d = dm ? `${today.slice(0, 4)}-${dm[2].padStart(2, "0")}-${dd}` : `${today.slice(0, 7)}-${dd}`;
    if (isDate(d) && d < today) d = dm ? `${Number(d.slice(0, 4)) + 1}${d.slice(4)}` : `${addDays(monthStart(today), 32).slice(0, 7)}-${dd}`;
    if (!isDate(d)) return null;
    day(d);
  } else if (/\b(semana que vem|proxima semana)\b/.test(t)) {
    const monday = addDays(weekStart(today), 7);
    Object.assign(p, { from: monday, to: addDays(monday, 6) });
  }
  if (weekdays.length) p.weekdays = weekdays;
  if (Object.keys(p).length) return p;
  return /\b(tanto faz|qualquer|o que tiver|primeiro horario|mais cedo possivel)\b/.test(t) ? {} : null;
}

/** "14h", "às 14:30" → minutos do dia. */
export function readTime(text: string): number | null {
  const m = /\b(\d{1,2})(?:h|:| horas?)(\d{2})?\b/.exec(plain(text));
  const min = m ? Number(m[1]) * 60 + Number(m[2] ?? 0) : NaN;
  return min >= 0 && min < 1440 ? min : null;
}

/** dd/mm/aaaa → aaaa-mm-dd, só datas reais e já passadas. */
export function readBirth(text: string, today: string): string | null {
  const m = /^(\d{1,2})[/\-. ](\d{1,2})[/\-. ](\d{4})$/.exec(text.trim()) ?? /^(\d{2})(\d{2})(\d{4})$/.exec(text.trim());
  if (!m) return null;
  const d = `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return isDate(d) && d <= today && d >= "1900-01-01" ? d : null;
}

/** Nome e sobrenome, sem números, perguntas ou frases. */
export function readName(text: string): string | null {
  const t = text.trim().replace(/\s+/g, " ").replace(/[.!]$/, "");
  const words = t.split(" ");
  return /^[\p{L}'’ -]{5,80}$/u.test(t) && words.length >= 2 && words.length <= 8 ? t : null;
}

export const ageOn = (birth: string, today: string) => Number(today.slice(0, 4)) - Number(birth.slice(0, 4)) - (today.slice(5) < birth.slice(5) ? 1 : 0);

export const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? "";

export function slotLabel(s: { date: string; minutes: number; professionalName: string }): string {
  const [, m, d] = s.date.split("-");
  return `${WEEKDAY_SHORT[weekday(s.date)]}, ${d}/${m} às ${fmtHM(s.minutes)} com ${s.professionalName}`;
}

/** Domingo de Páscoa (algoritmo de Meeus). */
function easter(y: number): string {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const n = h + l - 7 * Math.floor((a + 11 * h + 22 * l) / 451) + 114;
  return `${y}-${String(Math.floor(n / 31)).padStart(2, "0")}-${String((n % 31) + 1).padStart(2, "0")}`;
}

const FIXED_HOLIDAYS = ["01-01", "04-21", "05-01", "09-07", "10-12", "11-02", "11-15", "11-20", "12-25"];

/** Feriado nacional, Carnaval ou Corpus Christi: ela não oferece; se a clínica abrir, a recepção marca. */
export function isHoliday(date: string): boolean {
  if (FIXED_HOLIDAYS.includes(date.slice(5))) return true;
  const sunday = easter(Number(date.slice(0, 4)));
  return [-48, -47, -2, 60].some((n) => addDays(sunday, n) === date);
}

/** Espalha as opções por dias diferentes antes de repetir o mesmo dia. */
export function spreadByDay<T extends { date: string }>(slots: T[]): T[] {
  const seen = new Map<string, number>();
  return slots
    .map((s, i) => {
      const rank = seen.get(s.date) ?? 0;
      seen.set(s.date, rank + 1);
      return { s, rank, i };
    })
    .sort((a, b) => a.rank - b.rank || a.i - b.i)
    .map((x) => x.s);
}

/** Tira números longos (telefone, CPF, carteirinha) e e-mails antes de mandar o texto para fora do sistema. */
export const redact = (text: string) =>
  text.replace(/[^\s@,;]+@[^\s@,;]+/g, "[e-mail]").replace(/\(?\d[\d.\-\s()]{6,}\d/g, "[número]").slice(0, 600);

export const todayOf = (now: Date) => spDateOf(now);
