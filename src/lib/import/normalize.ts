/**
 * Leitura tolerante dos valores de uma planilha (Excel ou CSV) vinda de outro sistema:
 * datas em dd/mm/aaaa ou como data do Excel, horas em vários formatos, nomes sem acento etc.
 * Funções puras, cobertas por testes.
 */
import type { AppointmentStatus } from "@prisma/client";

/** Texto da célula, sem espaços sobrando ("" quando vazia). */
export function text(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return v.toISOString();
  if (typeof v === "object") {
    const o = v as { text?: unknown; result?: unknown; richText?: { text: string }[] };
    if (Array.isArray(o.richText)) return o.richText.map((r) => r.text).join("").trim();
    if (o.result !== undefined) return text(o.result);
    if (o.text !== undefined) return text(o.text);
  }
  return String(v).replace(/\s+/g, " ").trim();
}

/** Para comparar nomes: sem acento, minúsculo, espaços simples. */
export function normName(s: string): string {
  return s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
}

const pad = (n: number) => String(n).padStart(2, "0");

/**
 * Data → "AAAA-MM-DD". Aceita data do Excel, "dd/mm/aaaa", "dd/mm/aa", "dd-mm-aaaa", "aaaa-mm-dd"
 * e número serial do Excel. Devolve null se inválida.
 */
export function parseDate(v: unknown): string | null {
  if (v === null || v === undefined || v === "") return null;
  if (v instanceof Date) {
    if (Number.isNaN(v.getTime())) return null;
    // O Excel guarda a data "no relógio"; o leitor entrega como meia-noite UTC
    return `${v.getUTCFullYear()}-${pad(v.getUTCMonth() + 1)}-${pad(v.getUTCDate())}`;
  }
  if (typeof v === "number" && v > 20000 && v < 80000) {
    return parseDate(new Date(Math.round((v - 25569) * 86400_000)));
  }
  const s = text(v);
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  let y: number, mo: number, d: number;
  if (m) [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  else {
    m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/);
    if (!m) return null;
    [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
    if (y < 100) y += y > 40 ? 1900 : 2000;
  }
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return null;
  if (y < 1900 || y > 2100) return null;
  return `${y}-${pad(mo)}-${pad(d)}`;
}

/** Hora → "HH:MM". Aceita "14:00", "14h", "14h30", "1430", fração do dia do Excel ou horário do Excel. */
export function parseTime(v: unknown): string | null {
  if (v === null || v === undefined || v === "") return null;
  if (v instanceof Date) return `${pad(v.getUTCHours())}:${pad(v.getUTCMinutes())}`;
  if (typeof v === "number" && v >= 0 && v < 1) {
    const min = Math.round(v * 24 * 60);
    return `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;
  }
  const s = text(v).toLowerCase().replace(/\s/g, "");
  const m = s.match(/^(\d{1,2})(?:[:h.](\d{2})?)?(?::\d{2})?h?$/) ?? s.match(/^(\d{2})(\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]);
  const mi = Number(m[2] ?? 0);
  if (h > 23 || mi > 59) return null;
  return `${pad(h)}:${pad(mi)}`;
}

/** Valor em reais → centavos. Aceita "150", "150,50", "R$ 1.500,00", 150.5. */
export function parseMoney(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "number") return Math.round(v * 100);
  const s = text(v).replace(/r\$|\s/gi, "");
  const n = Number(s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : s);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null;
}

const STATUS_WORDS: [RegExp, AppointmentStatus][] = [
  [/^(realizad|atendid|concluid|compareceu|presente|ok$|sim$)/, "REALIZADO"],
  [/^(falt|ausen|nao compareceu|no.?show)/, "FALTOU"],
  [/^(cancel|desmarc)/, "CANCELADO"],
  [/^(confirm)/, "CONFIRMADO"],
  [/^(agend|marcad|pendente)/, "AGENDADO"],
];

/** Situação escrita do jeito do sistema antigo → situação do Minha Clínica. Vazia: decide pela data. */
export function parseStatus(v: unknown, isPast: boolean): AppointmentStatus | null {
  const s = normName(text(v));
  if (!s) return isPast ? "REALIZADO" : "AGENDADO";
  for (const [re, st] of STATUS_WORDS) if (re.test(s)) return st;
  return null;
}

export function yes(v: unknown): boolean {
  return /^(s|sim|x|1|true|verdadeiro)$/i.test(text(v));
}

/**
 * Procura um cadastro pelo nome: primeiro igual (sem acento/maiúsculas), depois "contém".
 * Devolve o id, ou um erro quando não acha ou acha mais de um.
 */
export function matchByName<T extends { id: string; name: string }>(
  list: T[],
  wanted: string,
  what: string,
): { id: string } | { error: string } {
  const w = normName(wanted);
  if (!w) return { error: `${what} não informado(a)` };
  const exact = list.filter((x) => normName(x.name) === w);
  if (exact.length === 1) return { id: exact[0].id };
  if (exact.length > 1) return { error: `Há mais de um(a) ${what.toLowerCase()} chamado(a) "${wanted}"` };
  const partial = list.filter((x) => normName(x.name).includes(w) || w.includes(normName(x.name)));
  if (partial.length === 1) return { id: partial[0].id };
  if (partial.length > 1) return { error: `"${wanted}" corresponde a mais de um(a) ${what.toLowerCase()}: ${partial.slice(0, 3).map((x) => x.name).join(", ")}` };
  return { error: `${what} "${wanted}" não encontrado(a) no cadastro` };
}

/** CSV com ; ou , e campos entre aspas. */
export function parseCsv(textIn: string): string[][] {
  const firstLine = textIn.split(/\r?\n/, 1)[0] ?? "";
  const sep = (firstLine.match(/;/g)?.length ?? 0) >= (firstLine.match(/,/g)?.length ?? 0) ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < textIn.length; i++) {
    const ch = textIn[i];
    if (quoted) {
      if (ch === '"' && textIn[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && textIn[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows;
}
