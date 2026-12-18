"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { audit, changes } from "@/lib/audit";
import { patientScope, requireUser } from "@/lib/auth";
import { cleanCpf, isValidCpf } from "@/lib/cpf";
import { normalizeContact } from "@/lib/contacts";

const opt = z.string().trim().optional().transform((v) => (v ? v : undefined));

const PatientSchema = z.object({
  name: z.string().trim().min(3, "Informe o nome completo"),
  cpf: opt,
  rg: opt,
  birthDate: opt,
  email: opt,
  address: opt,
  source: z.string().trim().max(60).optional().transform((v) => (v ? v : undefined)),
  alerts: opt,
  notes: opt,
  telefone: opt,
  whatsapp: opt,
  instagram: opt,
  consentLgpd: opt,
  respNome: opt,
  respCpf: opt,
  respTelefone: opt,
  respParentesco: opt,
  respLegal: opt,
  respFinanceiro: opt,
  convenioId: opt,
  carteirinha: opt,
  plano: opt,
  validade: opt,
});
type PatientInput = z.infer<typeof PatientSchema>;

export type PatientFormState = { error?: string } | null;

type ContactKindLite = "TELEFONE" | "WHATSAPP" | "INSTAGRAM" | "EMAIL";

function contactsOf(p: PatientInput) {
  return [
    p.telefone && { kind: "TELEFONE" as const, value: normalizeContact("TELEFONE", p.telefone) },
    p.whatsapp && { kind: "WHATSAPP" as const, value: normalizeContact("WHATSAPP", p.whatsapp) },
    p.instagram && { kind: "INSTAGRAM" as const, value: normalizeContact("INSTAGRAM", p.instagram) },
    p.email && { kind: "EMAIL" as const, value: normalizeContact("EMAIL", p.email) },
  ].filter(Boolean) as { kind: ContactKindLite; value: string }[];
}

function guardianOf(p: PatientInput) {
  return {
    name: p.respNome!,
    cpf: p.respCpf ? cleanCpf(p.respCpf) : null,
    phone: p.respTelefone ? normalizeContact("TELEFONE", p.respTelefone) : null,
    relation: p.respParentesco ?? null,
    isLegal: !!p.respLegal,
    isFinancial: !!p.respFinanceiro,
  };
}

function insuranceOf(p: PatientInput) {
  return { providerId: p.convenioId!, cardNumber: p.carteirinha!, plan: p.plano ?? null, validUntil: p.validade ? new Date(p.validade) : null };
}

/** Valida o formulário; devolve o erro em português ou os dados. */
async function parse(form: FormData, currentId?: string): Promise<{ error: string } | { p: PatientInput }> {
  const parsed = PatientSchema.safeParse(Object.fromEntries(form.entries()));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Dados inválidos" };
  const p = parsed.data;
  if (p.cpf && !isValidCpf(p.cpf)) return { error: "CPF inválido." };
  if (p.respCpf && !isValidCpf(p.respCpf)) return { error: "CPF do responsável inválido." };
  if (p.cpf) {
    const other = await db.patient.findUnique({ where: { cpf: cleanCpf(p.cpf) } });
    if (other && other.id !== currentId) return { error: `Já existe paciente com este CPF: ${other.name}.` };
  }
  if (p.convenioId && !p.carteirinha) return { error: "Informe o número da carteirinha do convênio." };
  return { p };
}

export async function createPatient(_prev: PatientFormState, form: FormData): Promise<PatientFormState> {
  const user = await requireUser("patients:write");
  const r = await parse(form);
  if ("error" in r) return r;
  const { p } = r;
  const patient = await db.patient.create({
    data: {
      name: p.name,
      cpf: p.cpf ? cleanCpf(p.cpf) : null,
      rg: p.rg,
      birthDate: p.birthDate ? new Date(p.birthDate) : null,
      email: p.email?.toLowerCase(),
      address: p.address,
      source: p.source,
      alerts: p.alerts,
      notes: p.notes,
      consentLgpdAt: p.consentLgpd ? new Date() : null,
      contacts: { create: contactsOf(p) },
      guardians: p.respNome ? { create: [guardianOf(p)] } : undefined,
      insurances: p.convenioId && p.carteirinha ? { create: [insuranceOf(p)] } : undefined,
    },
  });
  await audit(user.id, "criar", "Patient", patient.id);
  redirect(`/pacientes/${patient.id}`);
}

/**
 * Edita o cadastro do paciente. Contatos, o responsável principal e o convênio principal
 * são substituídos pelo que está no formulário. A auditoria guarda o antes e o depois.
 */
export async function updatePatient(_prev: PatientFormState, form: FormData): Promise<PatientFormState> {
  const user = await requireUser("patients:write");
  const id = String(form.get("id") ?? "");
  const before = await db.patient.findFirst({
    where: { id, ...patientScope(user) },
    include: { contacts: true, guardians: true, insurances: true },
  });
  if (!before) return { error: "Paciente não encontrado." };
  const r = await parse(form, id);
  if ("error" in r) return r;
  const { p } = r;

  const core = {
    name: p.name,
    cpf: p.cpf ? cleanCpf(p.cpf) : null,
    rg: p.rg ?? null,
    birthDate: p.birthDate ? new Date(p.birthDate) : null,
    email: p.email?.toLowerCase() ?? null,
    address: p.address ?? null,
    source: p.source ?? null,
    alerts: p.alerts ?? null,
    notes: p.notes ?? null,
    consentLgpdAt: p.consentLgpd ? (before.consentLgpdAt ?? new Date()) : null,
  };
  const newContacts = contactsOf(p);
  const kinds: ContactKindLite[] = ["TELEFONE", "WHATSAPP", "INSTAGRAM", "EMAIL"];
  const g0 = before.guardians[0];
  const i0 = before.insurances[0];

  await db.$transaction(async (tx) => {
    await tx.patient.update({ where: { id }, data: core });
    // Contatos: substitui os tipos editados no formulário (outros tipos, como Facebook, ficam)
    await tx.contact.deleteMany({ where: { patientId: id, kind: { in: kinds } } });
    if (newContacts.length) await tx.contact.createMany({ data: newContacts.map((c) => ({ ...c, patientId: id })) });
    if (p.respNome) {
      if (g0) await tx.guardian.update({ where: { id: g0.id }, data: guardianOf(p) });
      else await tx.guardian.create({ data: { ...guardianOf(p), patientId: id } });
    } else if (g0) await tx.guardian.delete({ where: { id: g0.id } });
    if (p.convenioId && p.carteirinha) {
      if (i0) await tx.patientInsurance.update({ where: { id: i0.id }, data: insuranceOf(p) });
      else await tx.patientInsurance.create({ data: { ...insuranceOf(p), patientId: id } });
    } else if (i0) await tx.patientInsurance.delete({ where: { id: i0.id } });
  });

  const contactStr = (list: { kind: string; value: string }[]) =>
    list.filter((c) => kinds.includes(c.kind as ContactKindLite)).map((c) => `${c.kind}:${c.value}`).sort().join(", ");
  const diff: Record<string, unknown> = changes(before, core, ["name", "cpf", "rg", "birthDate", "email", "address", "source", "alerts", "notes", "consentLgpdAt"]);
  if (contactStr(before.contacts) !== contactStr(newContacts)) diff.contatos = { de: contactStr(before.contacts), para: contactStr(newContacts) };
  const gStr = (g?: { name: string; phone: string | null } | null) => (g ? `${g.name}${g.phone ? ` ${g.phone}` : ""}` : null);
  if (gStr(g0) !== gStr(p.respNome ? guardianOf(p) : null)) diff.responsavel = { de: gStr(g0), para: gStr(p.respNome ? guardianOf(p) : null) };
  const iStr = (i?: { providerId: string; cardNumber: string } | null) => (i ? `${i.providerId} ${i.cardNumber}` : null);
  if (iStr(i0) !== iStr(p.convenioId && p.carteirinha ? insuranceOf(p) : null)) diff.convenio = { de: iStr(i0), para: iStr(p.convenioId && p.carteirinha ? insuranceOf(p) : null) };
  await audit(user.id, "editar", "Patient", id, diff as never);
  revalidatePath(`/pacientes/${id}`);
  redirect(`/pacientes/${id}?salvo=1`);
}

/** Desativa/reativa o paciente (nunca apaga: prontuário e histórico precisam ser mantidos). */
export async function togglePatient(form: FormData) {
  const user = await requireUser("patients:write");
  const id = String(form.get("id") ?? "");
  const p = await db.patient.findFirst({ where: { id, ...patientScope(user) } });
  if (!p) return;
  await db.patient.update({ where: { id }, data: { active: !p.active } });
  await audit(user.id, p.active ? "desativar" : "reativar", "Patient", id, { active: { de: p.active, para: !p.active } });
  revalidatePath(`/pacientes/${id}`);
  revalidatePath("/pacientes");
}
