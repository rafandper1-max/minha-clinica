import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { patientScope, requireUser } from "@/lib/auth";
import { formatPhone } from "@/lib/contacts";
import { formatCpf } from "@/lib/cpf";
import { PatientForm } from "../../novo/form";
import { getGrowthSettings } from "@/lib/settings";

export const metadata = { title: "Editar paciente" };

const iso = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : undefined);

export default async function EditarPaciente({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser("patients:write");
  const { id } = await params;
  const p = await db.patient.findFirst({
    where: { id, ...patientScope(user) },
    include: { contacts: true, guardians: true, insurances: true },
  });
  if (!p) notFound();
  const providers = await db.insuranceProvider.findMany({
    where: { OR: [{ active: true }, { id: p.insurances[0]?.providerId ?? "__" }] },
    orderBy: { name: "asc" },
  });
  const contact = (kind: string) => p.contacts.find((c) => c.kind === kind)?.value;
  const phone = (v?: string | null) => (v ? formatPhone(v) : undefined);
  const g = p.guardians[0];
  const i = p.insurances[0];
  return (
    <div className="max-w-3xl">
      <h1 className="h1">Editar paciente</h1>
      <PatientForm
        providers={providers.map((x) => ({ id: x.id, name: x.name }))}
        sources={(await getGrowthSettings()).sources}
        patientId={p.id}
        initial={{
          name: p.name, cpf: p.cpf ? formatCpf(p.cpf) : undefined, rg: p.rg ?? undefined, birthDate: iso(p.birthDate),
          email: p.email ?? undefined, address: p.address ?? undefined, source: p.source ?? undefined, alerts: p.alerts ?? undefined, notes: p.notes ?? undefined,
          telefone: phone(contact("TELEFONE")), whatsapp: phone(contact("WHATSAPP")),
          instagram: contact("INSTAGRAM") ? `@${contact("INSTAGRAM")}` : undefined,
          consentLgpd: !!p.consentLgpdAt,
          respNome: g?.name, respCpf: g?.cpf ? formatCpf(g.cpf) : undefined, respTelefone: phone(g?.phone),
          respParentesco: g?.relation ?? undefined, respLegal: g?.isLegal, respFinanceiro: g?.isFinancial,
          convenioId: i?.providerId, carteirinha: i?.cardNumber, plano: i?.plan ?? undefined, validade: iso(i?.validUntil),
        }}
      />
    </div>
  );
}
