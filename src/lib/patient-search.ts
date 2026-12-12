import type { Prisma } from "@prisma/client";
import { cleanCpf } from "./cpf";
import { normalizePhone } from "./contacts";

/**
 * Busca por nome, CPF, telefone/WhatsApp (qualquer formato) ou @instagram.
 * É a mesma lógica que a central de atendimento usará para reconhecer quem escreveu.
 */
export function patientSearchWhere(q: string): Prisma.PatientWhereInput {
  const term = q.trim();
  if (!term) return {};
  const digits = term.replace(/\D/g, "");
  const or: Prisma.PatientWhereInput[] = [{ name: { contains: term, mode: "insensitive" } }];
  if (digits.length === 11) or.push({ cpf: cleanCpf(term) });
  if (digits.length >= 8) {
    const phone = digits.length >= 10 ? normalizePhone(term) : digits;
    or.push({ contacts: { some: { value: { endsWith: phone.slice(-8) } } } });
    or.push({ guardians: { some: { phone: { endsWith: phone.slice(-8) } } } });
  }
  if (term.startsWith("@")) {
    or.push({ contacts: { some: { kind: "INSTAGRAM", value: term.slice(1).toLowerCase() } } });
  }
  return { OR: or };
}
