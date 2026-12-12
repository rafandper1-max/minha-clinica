import type { ContactKind } from "@prisma/client";

/** Telefone brasileiro só com dígitos e DDI 55: "(16) 99999-1234" → "5516999991234". */
export function normalizePhone(raw: string): string {
  let digits = raw.replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.length === 10 || digits.length === 11) digits = "55" + digits;
  return digits;
}

/** Normaliza o valor de um contato conforme o canal, para busca e identificação automática. */
export function normalizeContact(kind: ContactKind, raw: string): string {
  const value = raw.trim();
  switch (kind) {
    case "TELEFONE":
    case "WHATSAPP":
      return normalizePhone(value);
    case "INSTAGRAM":
      return value.replace(/^@/, "").replace(/^https?:\/\/(www\.)?instagram\.com\//i, "").replace(/\/$/, "").toLowerCase();
    default:
      return value.toLowerCase();
  }
}

/** Formata para exibição: "5516999991234" → "(16) 99999-1234". */
export function formatPhone(normalized: string): string {
  const d = normalized.startsWith("55") ? normalized.slice(2) : normalized;
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return normalized;
}
