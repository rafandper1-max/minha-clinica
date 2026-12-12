import Link from "next/link";
import { db } from "@/lib/db";
import { patientScope, requireUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { patientSearchWhere } from "@/lib/patient-search";
import { formatPhone } from "@/lib/contacts";
import { formatCpf } from "@/lib/cpf";

export default async function Pacientes({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const user = await requireUser("patients:read");
  const { q = "" } = await searchParams;
  const patients = await db.patient.findMany({
    where: { AND: [patientScope(user), patientSearchWhere(q)] },
    include: { contacts: true, insurances: { include: { provider: true } } },
    orderBy: { name: "asc" },
    take: 100,
  });
  return (
    <div>
      <div className="mb-4 flex items-center justify-between">
        <h1 className="h1 mb-0">Pacientes</h1>
        {can(user.role, "patients:write") && <Link className="btn" href="/pacientes/novo">Novo paciente</Link>}
      </div>
      <form className="mb-3 flex gap-2">
        <input className="input max-w-md" name="q" defaultValue={q} placeholder="Nome, CPF, telefone, WhatsApp ou @instagram" />
        <button className="btn">Buscar</button>
      </form>
      <div className="card">
        <table className="table">
          <thead><tr><th>Nome</th><th>CPF</th><th>Contato</th><th>Convênio</th></tr></thead>
          <tbody>
            {patients.map((p) => {
              const phone = p.contacts.find((c) => c.kind === "WHATSAPP" || c.kind === "TELEFONE");
              return (
                <tr key={p.id}>
                  <td><Link className="font-medium hover:underline" href={`/pacientes/${p.id}`}>{p.name}</Link></td>
                  <td>{p.cpf ? formatCpf(p.cpf) : "—"}</td>
                  <td>{phone ? formatPhone(phone.value) : "—"}</td>
                  <td>{p.insurances[0]?.provider.name ?? "Particular"}</td>
                </tr>
              );
            })}
            {patients.length === 0 && <tr><td colSpan={4} className="py-6 text-center text-gray-500">Nenhum paciente encontrado.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
