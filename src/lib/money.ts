/** Aceita "150", "150.5", "150,00" ou "1.500,00" e devolve reais (number). Vazio = 0. */
export function parseMoney(v: string): number {
  const t = v.trim().replace(/^R\$\s*/, "");
  if (!t) return 0;
  return Number(t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t);
}

/** Soma meses a uma data AAAA-MM-DD, segurando no último dia do mês (31/01 + 1 mês = 28/02). */
export function addMonths(date: string, months: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const total = y * 12 + (m - 1) + months;
  const ny = Math.floor(total / 12);
  const nm = total % 12;
  const last = new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate();
  return `${ny}-${String(nm + 1).padStart(2, "0")}-${String(Math.min(d, last)).padStart(2, "0")}`;
}

/** Centavos para o campo de formulário ("1.500,00" → "1500,00"). */
export function centsToInput(cents: number | null | undefined): string {
  return cents == null ? "" : (cents / 100).toFixed(2).replace(".", ",");
}

/** Divide o valor em parcelas iguais (os centavos que sobram vão na 1ª parcela). */
export function splitInstallments(totalCents: number, n: number): number[] {
  const parts = Math.max(1, n);
  const base = Math.floor(totalCents / parts);
  return Array.from({ length: parts }, (_, i) => base + (i === 0 ? totalCents - base * parts : 0));
}
