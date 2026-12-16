/** Regras do caixa da recepção que não dependem do banco (testáveis). */

export const PAY_METHODS = ["PIX", "Cartão de crédito", "Cartão de débito", "Dinheiro", "Transferência"] as const;

/** Atendimento cobrado na hora: particular avulso (sem pacote e sem convênio) e com preço. */
export function isPrivateCharge(a: { packageId: string | null; insuranceId: string | null; priceCents: number }): boolean {
  return !a.packageId && !a.insuranceId && a.priceCents > 0;
}

type GuardianLite = { name: string; cpf: string | null; isLegal: boolean; isFinancial: boolean };

/** Quem paga, para o recibo e o Receita Saúde: responsável financeiro, depois o legal, depois o próprio paciente. */
export function defaultPayer(patient: { name: string; cpf: string | null }, guardians: GuardianLite[]): { name: string; cpf: string | null } {
  const g = guardians.find((x) => x.isFinancial) ?? guardians.find((x) => x.isLegal);
  return g ? { name: g.name, cpf: g.cpf } : { name: patient.name, cpf: patient.cpf };
}

/** Soma por forma de pagamento (forma vazia vira "Outros"). */
export function totalsByMethod(entries: { method: string | null; amountCents: number }[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const e of entries) {
    const k = e.method || "Outros";
    out[k] = (out[k] ?? 0) + e.amountCents;
  }
  return out;
}

const UNITS = ["", "um", "dois", "três", "quatro", "cinco", "seis", "sete", "oito", "nove", "dez", "onze", "doze", "treze", "quatorze", "quinze", "dezesseis", "dezessete", "dezoito", "dezenove"];
const TENS = ["", "", "vinte", "trinta", "quarenta", "cinquenta", "sessenta", "setenta", "oitenta", "noventa"];
const HUNDREDS = ["", "cento", "duzentos", "trezentos", "quatrocentos", "quinhentos", "seiscentos", "setecentos", "oitocentos", "novecentos"];

function upTo999(n: number): string {
  if (n === 100) return "cem";
  const h = Math.floor(n / 100);
  const r = n % 100;
  const parts: string[] = [];
  if (h) parts.push(HUNDREDS[h]);
  if (r) parts.push(r < 20 ? UNITS[r] : [TENS[Math.floor(r / 10)], UNITS[r % 10]].filter(Boolean).join(" e "));
  return parts.join(" e ");
}

/** Valor por extenso para o recibo (até 999.999,99). Ex.: 15050 → "cento e cinquenta reais e cinquenta centavos". */
export function brlExtenso(cents: number): string {
  const reais = Math.floor(cents / 100);
  const cent = cents % 100;
  const parts: string[] = [];
  if (reais) {
    const mil = Math.floor(reais / 1000);
    const rest = reais % 1000;
    const words: string[] = [];
    if (mil) words.push(mil === 1 ? "mil" : `${upTo999(mil)} mil`);
    if (rest) words.push(upTo999(rest));
    const joined = words.length === 2 && (rest < 100 || rest % 100 === 0) ? words.join(" e ") : words.join(" ");
    parts.push(`${joined} ${reais === 1 ? "real" : "reais"}`);
  }
  if (cent) parts.push(`${upTo999(cent)} ${cent === 1 ? "centavo" : "centavos"}`);
  return parts.length ? parts.join(" e ") : "zero real";
}
