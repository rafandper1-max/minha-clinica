import Link from "next/link";
import { SectionTabs } from "@/components/section-tabs";
import { agendaTabs } from "@/lib/navigation";
import { db } from "@/lib/db";
import { appointmentScope, requireUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { absenceLabel, summarizeAbsences } from "@/lib/absences";
import { brl, fmtDateTime, spDateTime, todaySP } from "@/lib/format";

export const metadata = { title: "Faltas" };

export default async function Faltas({ searchParams }: { searchParams: Promise<{ mes?: string }> }) {
  const user = await requireUser("schedule:read");
  const { mes } = await searchParams;
  const month = mes && /^\d{4}-\d{2}$/.test(mes) ? mes : todaySP().slice(0, 7);
  const [y, m] = month.split("-").map(Number);
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
  const appts = await db.appointment.findMany({
    where: { status: "FALTOU", startsAt: { gte: spDateTime(`${month}-01`, "00:00"), lt: spDateTime(`${next}-01`, "00:00") }, ...appointmentScope(user) },
    include: { patient: true, professional: true, compensatedBy: true },
    orderBy: { startsAt: "asc" },
  });
  const s = summarizeAbsences(appts);
  const money = can(user.role, "absences:financial");
  const cards = [
    { label: "Faltas no mês", value: String(s.total) },
    { label: "Compensadas", value: String(s.compensated) },
    { label: "Compensação agendada", value: String(s.pendingCompensation) },
    { label: "Não compensadas", value: String(s.notCompensated) },
    ...(money ? [{ label: "Impacto financeiro", value: brl(s.lostCents) }] : []),
  ];
  return (
    <div className="space-y-4">
      <SectionTabs tabs={agendaTabs(user.role)} active="faltas" />
      <div className="flex items-center gap-3">
        <h1 className="h1 mb-0">Faltas</h1>
        <form className="flex gap-2"><input className="input w-40" type="month" name="mes" defaultValue={month} /><button className="btn-ghost">Ver</button></form>
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        {cards.map((c) => <div key={c.label} className="card"><p className="text-xs text-gray-500">{c.label}</p><p className="text-xl font-semibold">{c.value}</p></div>)}
      </div>
      <div className="card">
        <table className="table">
          <thead><tr><th>Data</th><th>Paciente</th><th>Profissional</th><th>Situação</th>{money && <th>Valor</th>}<th></th></tr></thead>
          <tbody>
            {appts.map((a) => (
              <tr key={a.id}>
                <td>{fmtDateTime(a.startsAt)}</td>
                <td><Link className="hover:underline" href={`/pacientes/${a.patientId}`}>{a.patient.name}</Link></td>
                <td>{a.professional.name}</td>
                <td>{absenceLabel(a)}</td>
                {money && <td>{brl(a.priceCents)}</td>}
                <td>{!a.compensatedBy && can(user.role, "schedule:write") && <Link className="btn-ghost" href={`/agenda?paciente=${a.patientId}&compensa=${a.id}`}>Agendar encaixe</Link>}</td>
              </tr>
            ))}
            {appts.length === 0 && <tr><td colSpan={6} className="py-6 text-center text-gray-500">Nenhuma falta neste mês.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
