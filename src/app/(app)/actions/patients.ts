"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { requireUser } from "@/lib/auth";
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

export type PatientFormState = { error?: string } | null;

export async function createPatient(_prev: PatientFormState, form: FormData): Promise<PatientFormState> {
  const user = await requireUser("patients:write");
  const parsed = PatientSchema.safeParse(Object.fromEntries(form.entries()));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Dados inválidos" };
  const p = parsed.data;
  if (p.cpf && !isValidCpf(p.cpf)) return { error: "CPF inválido." };
  if (p.respCpf && !isValidCpf(p.respCpf)) return { error: "CPF do responsável inválido." };
  if (p.cpf && (await db.patient.findUnique({ where: { cpf: cleanCpf(p.cpf) } }))) {
    return { error: "Já existe paciente com este CPF." };
  }

  const contacts = [
    p.telefone && { kind: "TELEFONE" as const, value: normalizeContact("TELEFONE", p.telefone) },
    p.whatsapp && { kind: "WHATSAPP" as const, value: normalizeContact("WHATSAPP", p.whatsapp) },
    p.instagram && { kind: "INSTAGRAM" as const, value: normalizeContact("INSTAGRAM", p.instagram) },
    p.email && { kind: "EMAIL" as const, value: normalizeContact("EMAIL", p.email) },
  ].filter(Boolean) as { kind: "TELEFONE" | "WHATSAPP" | "INSTAGRAM" | "EMAIL"; value: string }[];

  const patient = await db.patient.create({
    data: {
      name: p.name,
      cpf: p.cpf ? cleanCpf(p.cpf) : null,
      rg: p.rg,
      birthDate: p.birthDate ? new Date(p.birthDate) : null,
      email: p.email?.toLowerCase(),
      address: p.address,
      alerts: p.alerts,
      notes: p.notes,
      consentLgpdAt: p.consentLgpd ? new Date() : null,
      contacts: { create: contacts },
      guardians: p.respNome
        ? {
            create: [{
              name: p.respNome,
              cpf: p.respCpf ? cleanCpf(p.respCpf) : null,
              phone: p.respTelefone ? normalizeContact("TELEFONE", p.respTelefone) : null,
              relation: p.respParentesco,
              isLegal: !!p.respLegal,
              isFinancial: !!p.respFinanceiro,
            }],
          }
        : undefined,
      insurances:
        p.convenioId && p.carteirinha
          ? { create: [{ providerId: p.convenioId, cardNumber: p.carteirinha, plan: p.plano, validUntil: p.validade ? new Date(p.validade) : null }] }
          : undefined,
    },
  });
  await audit(user.id, "criar", "Patient", patient.id);
  redirect(`/pacientes/${patient.id}`);
}
