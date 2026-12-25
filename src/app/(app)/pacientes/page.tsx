import Link from "next/link";
import { db } from "@/lib/db";
import { patientScope, requireUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { patientSearchWhere } from "@/lib/patient-search";
import { formatPhone } from "@/lib/contacts";
import { formatCpf } from "@/lib/cpf";

export const metadata = { title: "Pacientes" };

export default async function Pacientes({ searchParams }: { searchParams: Promise<{ q?: string; inativos?: string }> }) {
  const user = await requireUser("patients:read");
  const { q = "", inativos } = await searchParams;
  const patients = await db.patient.findMany({
    where: { AND: [patientScope(user), patientSearchWhere(q), inativos ? {} : { active: true }] },
    include: { contacts: true, insurances: { include: { provider: true } } },
    orderBy: { name: "asc" },
    take: 100,
  });
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h1 className="h1 mb-0">Pacientes</h1>
        <div className="flex gap-2">
          {can(user.role, "data:import") && <span className="hidden sm:inline-flex"><Link className="btn-ghost px-3 py-1.5 text-sm" href="/importar">Importar planilha</Link></span>}
          {can(user.role, "patients:write") && <Link className="btn" href="/pacientes/novo">Novo paciente</Link>}
        </div>
      </div>
      <form className="mb-3 flex flex-wrap gap-2">
        <input className="input min-w-0 flex-1 sm:max-w-md sm:flex-none" type="search" name="q" defaultValue={q} placeholder="Nome, CPF, telefone, WhatsApp ou @instagram" />
        <button className="btn">Buscar</button>
        <label className="flex items-center gap-1.5 text-xs text-gray-600"><input type="checkbox" name="inativos" value="1" defaultChecked={!!inativos} /> incluir inativos</label>
      </form>
      {/* Celular: lista de toque, com nome, telefone e convênio */}
      <ul className="divide-y divide-gray-100 overflow-hidden rounded-lg border border-gray-200 bg-white md:hidden">
        {patients.map((p) => {
          const phone = p.contacts.find((c) => c.kind === "WHATSAPP" || c.kind === "TELEFONE");
          return (
            <li key={p.id}>
              <Link href={`/pacientes/${p.id}`} className="flex items-center gap-3 px-3 py-2.5 active:bg-gray-50">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">
                    {p.name}
                    {!p.active && <span className="ml-1 rounded bg-gray-100 px-1 text-[10px] text-gray-500">inativo</span>}{p.incomplete && <span className="ml-1 rounded bg-amber-50 px-1 text-[10px] text-amber-800">cadastro incompleto</span>}
                  </span>
                  <span className="block truncate text-xs text-gray-500">
                    {[phone ? formatPhone(phone.value) : null, p.insurances[0]?.provider.name ?? "Particular"].filter(Boolean).join(" · ")}
                  </span>
                </span>
                <span className="text-gray-400" aria-hidden="true">›</span>
              </Link>
            </li>
          );
        })}
        {patients.length === 0 && <li className="py-6 text-center text-sm text-gray-500">Nenhum paciente encontrado.</li>}
      </ul>
      <div className="card hidden md:block">
        <table className="table">
          <thead><tr><th>Nome</th><th>CPF</th><th>Contato</th><th>Convênio</th></tr></thead>
          <tbody>
            {patients.map((p) => {
              const phone = p.contacts.find((c) => c.kind === "WHATSAPP" || c.kind === "TELEFONE");
              return (
                <tr key={p.id}>
                  <td><Link className="font-medium hover:underline" href={`/pacientes/${p.id}`}>{p.name}</Link>{!p.active && <span className="ml-1 rounded bg-gray-100 px-1 text-[10px] text-gray-500">inativo</span>}{p.incomplete && <span className="ml-1 rounded bg-amber-50 px-1 text-[10px] text-amber-800">cadastro incompleto</span>}</td>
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
