/**
 * Regras puras do módulo "Oportunidades" (sem banco): aniversários, retorno de pacientes,
 * NPS da pesquisa de satisfação e encaixe da lista de espera em horários liberados.
 */

export const DAY_MS = 24 * 3600 * 1000;

/** Quantos dias depois de um contato ativo o paciente fica fora das filas de retorno. */
export const OUTREACH_COOLDOWN_DAYS = 30;

export const DEFAULT_INACTIVE_DAYS = 60;
/** Avaliações feitas há até tantos dias entram na fila "avaliou e não começou". */
export const EVALUATION_WINDOW_DAYS = 120;

export const DEFAULT_SOURCES = [
  "Indicação de paciente",
  "Indicação médica",
  "Google",
  "Instagram",
  "Site",
  "Convênio",
  "Escola ou empresa",
  "Passou na frente",
  "Outro",
];

export const PERIODS = [
  ["MANHA", "Manhã"],
  ["TARDE", "Tarde"],
  ["NOITE", "Noite"],
] as const;
export type Period = (typeof PERIODS)[number][0];
export const PERIOD_LABEL: Record<string, string> = Object.fromEntries(PERIODS);

export const WEEKDAY_OPTIONS: [number, string][] = [[1, "seg"], [2, "ter"], [3, "qua"], [4, "qui"], [5, "sex"], [6, "sáb"]];

/** Turno de um horário (minutos desde a meia-noite): manhã até 12h, tarde até 18h, noite depois. */
export function periodOf(minutes: number): Period {
  return minutes < 12 * 60 ? "MANHA" : minutes < 18 * 60 ? "TARDE" : "NOITE";
}

function parts(iso: string): [number, number, number] {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return [y, m, d];
}

const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

/**
 * Dias até o próximo aniversário (0 = hoje). Quem nasceu em 29/02 comemora em 28/02 nos anos não bissextos.
 * As datas são YYYY-MM-DD (nascimento em @db.Date e "hoje" no fuso de São Paulo).
 */
export function daysUntilBirthday(birth: string, today: string): number {
  const [, bm, bd] = parts(birth);
  const [ty] = parts(today);
  const [, tm, td] = parts(today);
  const t = Date.UTC(ty, tm - 1, td);
  const at = (y: number) => Date.UTC(y, bm - 1, bm === 2 && bd === 29 && !isLeap(y) ? 28 : bd);
  let next = at(ty);
  if (next < t) next = at(ty + 1);
  return Math.round((next - t) / DAY_MS);
}

/** Idade que a pessoa completa no próximo aniversário (ou hoje, se for hoje). */
export function turningAge(birth: string, today: string): number {
  const [by, bm, bd] = parts(birth);
  const [ty, tm, td] = parts(today);
  const passed = tm > bm || (tm === bm && td > bd);
  return ty - by + (passed ? 1 : 0);
}

/** O paciente pode voltar para uma fila de contato? (nunca contatado, ou contatado há mais de N dias) */
export function outreachAllowed(outreachAt: Date | null | undefined, now: Date, coolDays = OUTREACH_COOLDOWN_DAYS): boolean {
  return !outreachAt || now.getTime() - outreachAt.getTime() >= coolDays * DAY_MS;
}

export type NpsSummary = { count: number; promoters: number; passives: number; detractors: number; nps: number | null; average: number | null };

/** NPS = % de promotores (9 e 10) − % de detratores (0 a 6), arredondado. */
export function npsSummary(scores: number[]): NpsSummary {
  const valid = scores.filter((s) => Number.isInteger(s) && s >= 0 && s <= 10);
  const promoters = valid.filter((s) => s >= 9).length;
  const detractors = valid.filter((s) => s <= 6).length;
  const passives = valid.length - promoters - detractors;
  if (!valid.length) return { count: 0, promoters, passives, detractors, nps: null, average: null };
  return {
    count: valid.length,
    promoters,
    passives,
    detractors,
    nps: Math.round(((promoters - detractors) / valid.length) * 100),
    average: Math.round((valid.reduce((a, b) => a + b, 0) / valid.length) * 10) / 10,
  };
}

export type WaitlistPrefs = { professionalId: string | null; periods: string[]; weekdays: number[] };
export type FreeSlot = { professionalId: string; weekday: number; minutes: number };

/** A entrada da lista de espera aceita este horário? (profissional, dia da semana e turno; vazio = qualquer) */
export function waitlistMatches(entry: WaitlistPrefs, slot: FreeSlot): boolean {
  if (entry.professionalId && entry.professionalId !== slot.professionalId) return false;
  if (entry.weekdays.length && !entry.weekdays.includes(slot.weekday)) return false;
  if (entry.periods.length && !entry.periods.includes(periodOf(slot.minutes))) return false;
  return true;
}

/** Converte a lista de origens digitada (uma por linha) em itens limpos e sem repetição. */
export function parseSources(text: string | null | undefined): string[] {
  if (!text) return DEFAULT_SOURCES;
  const out: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const s = raw.trim().slice(0, 60);
    if (s && !out.some((x) => x.toLowerCase() === s.toLowerCase())) out.push(s);
  }
  return out.length ? out : DEFAULT_SOURCES;
}

/** Endereço de avaliação no Google: só aceita https, para não virar link estranho na página pública. */
export function safeReviewUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url.trim());
    return u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
}

/* ---------------- Prioridade na lista de espera ---------------- */

export const PRIORITY_LABEL = ["Normal", "Preferencial", "Urgente"] as const;

/** Pontos de cada critério, definidos pela clínica em Configurações › Oportunidades. */
export type WaitlistRules = { semana: number; preferencial: number; urgente: number; crianca: number; idoso: number; tratamento: number };
export const DEFAULT_WAITLIST_RULES: WaitlistRules = { semana: 1, preferencial: 5, urgente: 15, crianca: 2, idoso: 3, tratamento: 3 };
export const WAITLIST_RULE_LABEL: Record<keyof WaitlistRules, string> = {
  semana: "Cada semana de espera",
  urgente: "Marcado como urgente",
  preferencial: "Marcado como preferencial",
  idoso: "60 anos ou mais",
  crianca: "Criança de até 11 anos",
  tratamento: "Já está em tratamento na clínica",
};

export type WaitlistPerson = { createdAt: Date; priority: number; birthDate: string | null; inTreatment: boolean };

/** Pontuação de quem espera, com os motivos para a recepção conferir. */
export function waitlistScore(p: WaitlistPerson, r: WaitlistRules, now: Date): { score: number; reasons: string[] } {
  const weeks = Math.max(0, Math.floor((now.getTime() - p.createdAt.getTime()) / (7 * DAY_MS)));
  const today = now.toISOString().slice(0, 10);
  const age = p.birthDate ? turningAge(p.birthDate, today) - (daysUntilBirthday(p.birthDate, today) === 0 ? 0 : 1) : null;
  const parts: [boolean, number, string][] = [
    [p.priority === 2, r.urgente, "urgente"],
    [p.priority === 1, r.preferencial, "preferencial"],
    [age !== null && age >= 60, r.idoso, "60 anos ou mais"],
    [age !== null && age < 12, r.crianca, "criança"],
    [p.inTreatment, r.tratamento, "em tratamento"],
    [weeks > 0, weeks * r.semana, `${weeks} semana${weeks === 1 ? "" : "s"} de espera`],
  ];
  const hit = parts.filter(([on, points]) => on && points > 0);
  return { score: hit.reduce((s, [, points]) => s + points, 0), reasons: hit.map(([, , label]) => label) };
}

/** Maior pontuação primeiro; no empate, quem entrou antes. */
export function byWaitlistPriority(a: { score: number; createdAt: Date }, b: { score: number; createdAt: Date }): number {
  return b.score - a.score || a.createdAt.getTime() - b.createdAt.getTime();
}

/** Lê os pontos salvos; valor ausente ou inválido volta ao padrão. */
export function parseWaitlistRules(raw: string | null | undefined): WaitlistRules {
  let saved: Record<string, unknown> = {};
  try {
    saved = (JSON.parse(raw ?? "{}") as Record<string, unknown> | null) ?? {};
  } catch {
    // texto ilegível: fica o padrão
  }
  return Object.fromEntries(
    Object.entries(DEFAULT_WAITLIST_RULES).map(([k, def]) => {
      const v = saved[k];
      return [k, typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 100 ? v : def];
    }),
  ) as WaitlistRules;
}
