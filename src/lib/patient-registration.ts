import "server-only";
import { db } from "./db";
import { audit } from "./audit";
import { cleanCpf, isValidCpf } from "./cpf";
import { normalizeContact } from "./contacts";

/** Cadastro iniciado no primeiro agendamento (recepção, profissional ou secretária virtual), sem duplicar pacientes. */
export type BasicPatient = {
  name: string;
  phone?: string | null;
  cpf?: string | null;
  /** AAAA-MM-DD */
  birthDate?: string | null;
  guardianName?: string | null;
};

export type DuplicatePatient = { id: string; name: string; active: boolean; reason: "cpf" | "telefone" | "nome" };

export const normalizeName = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();

/** Fichas que parecem ser da mesma pessoa: mesmo CPF, mesmo telefone (dela ou do responsável) ou mesmo nome. */
export async function findDuplicatePatients(p: BasicPatient): Promise<DuplicatePatient[]> {
  const select = { id: true, name: true, active: true, birthDate: true } as const;
  const out = new Map<string, DuplicatePatient>();
  const cpf = p.cpf ? cleanCpf(p.cpf) : null;
  if (cpf) {
    const same = await db.patient.findUnique({ where: { cpf }, select });
    if (same) out.set(same.id, { id: same.id, name: same.name, active: same.active, reason: "cpf" });
  }
  const tail = p.phone ? normalizeContact("WHATSAPP", p.phone).slice(-8) : "";
  if (tail.length === 8) {
    const same = await db.patient.findMany({
      where: {
        OR: [
          { contacts: { some: { kind: { in: ["WHATSAPP", "TELEFONE"] }, value: { endsWith: tail } } } },
          { guardians: { some: { phone: { endsWith: tail } } } },
        ],
      },
      select, take: 5,
    });
    for (const s of same) if (!out.has(s.id)) out.set(s.id, { id: s.id, name: s.name, active: s.active, reason: "telefone" });
  }
  const name = normalizeName(p.name);
  for (const s of await db.patient.findMany({ select })) {
    if (out.has(s.id) || normalizeName(s.name) !== name) continue;
    // Homônimos com nascimentos diferentes são pessoas diferentes
    const birth = s.birthDate?.toISOString().slice(0, 10);
    if (birth && p.birthDate && birth !== p.birthDate) continue;
    out.set(s.id, { id: s.id, name: s.name, active: s.active, reason: "nome" });
  }
  return [...out.values()];
}

export type CreateBasicResult =
  | { ok: true; id: string; name: string; phone: string | null }
  | { ok: false; message: string; duplicates?: DuplicatePatient[] };

/**
 * Cria a ficha só com os dados básicos (marcada como incompleta). Se houver ficha parecida, não cria e devolve
 * quais são; `confirmedNew` cria mesmo assim (irmãos com o telefone da mãe), menos quando o CPF é igual.
 */
export async function createBasicPatient(
  p: BasicPatient,
  by: { userId?: string | null; source: string; confirmedNew?: boolean; professionalId?: string | null },
): Promise<CreateBasicResult> {
  const name = p.name.trim().replace(/\s+/g, " ");
  if (name.length < 3) return { ok: false, message: "Informe o nome completo." };
  const digits = (p.phone ?? "").replace(/\D/g, "");
  if (p.phone?.trim() && digits.length < 10) return { ok: false, message: "WhatsApp com DDD, por exemplo (16) 99999-9999." };
  if (p.cpf?.trim() && !isValidCpf(p.cpf)) return { ok: false, message: "CPF inválido." };
  if (p.birthDate && !/^\d{4}-\d{2}-\d{2}$/.test(p.birthDate)) return { ok: false, message: "Data de nascimento inválida." };
  const phone = digits ? normalizeContact("WHATSAPP", p.phone!) : null;
  const cpf = p.cpf?.trim() ? cleanCpf(p.cpf) : null;
  const guardian = p.guardianName?.trim();

  const duplicates = await findDuplicatePatients({ ...p, name, cpf, phone });
  const sameCpf = duplicates.find((d) => d.reason === "cpf");
  if (sameCpf) return { ok: false, message: "Já existe uma ficha com este CPF.", duplicates: [sameCpf] };
  if (duplicates.length && !by.confirmedNew) return { ok: false, message: "Parece que este paciente já tem ficha.", duplicates };

  const patient = await db.patient.create({
    data: {
      name, cpf, birthDate: p.birthDate ? new Date(p.birthDate) : null, incomplete: true,
      contacts: phone ? { create: [{ kind: "WHATSAPP", value: phone }] } : undefined,
      guardians: guardian ? { create: [{ name: guardian, phone, isLegal: true }] } : undefined,
      careTeam: by.professionalId ? { create: [{ professionalId: by.professionalId }] } : undefined,
    },
  });
  await audit(by.userId ?? null, "criar", "Patient", patient.id, { origem: by.source });
  return { ok: true, id: patient.id, name: patient.name, phone };
}
