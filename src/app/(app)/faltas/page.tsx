import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { SectionTabs } from "@/components/section-tabs";
import { agendaTabs } from "@/lib/navigation";
import { db } from "@/lib/db";
import { appointmentScope, requireUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { absenceLabel, attendanceRates, summarizeAbsences } from "@/lib/absences";
import { registerLateAbsences } from "@/lib/attendance";
import { getOperationSettings } from "@/lib/settings";
import { AttendanceButtons } from "@/components/attendance-buttons";
import { brl, fmtDateTime, spDateTime, todaySP } from "@/lib/format";

export const metadata = { title: "Faltas" };

const pct = (v: number | null) => (v === null ? "—" : `${v.toLocaleString("pt-BR")}%`);

export default async function Faltas({ searchParams }: { searchParams: Promise<{ mes?: string }> }) {
  const user = await requireUser("schedule:read");
  const { mes } = await searchParams;
  const month = mes && /^\d{4}-\d{2}$/.test(mes) ? mes : todaySP().slice(0, 7);
  const [y, m] = month.split("-").map(Number);
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
  const limits = await getOperationSettings();
  await registerLateAbsences(limits.autoAbsenceHours);
  const now = new Date();
  const scope = appointmentScope(user);
  const inMonth: Prisma.AppointmentWhereInput = { startsAt: { gte: spDateTime(`${month}-01`, "00:00"), lt: spDateTime(`${next}-01`, "00:00") }, ...scope };
  const canAttend = can(user.role, "attendance:update");
  const [all, appts, recent, open] = await Promise.all([
    db.appointment.findMany({ where: inMonth, select: { status: true, professionalId: true, professional: { select: { name: true } } } }),
    db.appointment.findMany({
      where: { ...inMonth, status: "FALTOU" },
      include: { patient: true, professional: true, compensatedBy: true },
      orderBy: { startsAt: "asc" },
    }),
    db.appointment.groupBy({
      by: ["patientId"],
      where: { status: "FALTOU", startsAt: { gte: new Date(now.getTime() - limits.absenceDays * 86_400_000) }, ...scope },
      _count: { _all: true }, _max: { startsAt: true },
      having: { patientId: { _count: { gte: limits.absenceLimit } } },
    }),
    // Terminaram e ninguém registrou nada: compareceu ou faltou?
    db.appointment.findMany({
      where: { status: { in: ["AGENDADO", "CONFIRMADO"] }, arrivedAt: null, startedAt: null, endsAt: { lt: now, gte: new Date(now.getTime() - 30 * 86_400_000) }, ...scope },
      include: { patient: { select: { name: true } }, professional: { select: { name: true } } },
      orderBy: { startsAt: "desc" }, take: 50,
    }),
  ]);
  const names = new Map((await db.patient.findMany({ where: { id: { in: recent.map((r) => r.patientId) } }, select: { id: true, name: true } })).map((p) => [p.id, p.name]));
  const s = summarizeAbsences(appts);
  const rates = attendanceRates(all);
  const byPro = [...new Map(all.map((a) => [a.professionalId, a.professional.name]))]
    .map(([id, name]) => ({ id, name, r: attendanceRates(all.filter((a) => a.professionalId === id)) }))
    .filter((p) => p.r.total > 0)
    .sort((a, b) => a.name.localeCompare(b.name));
  const money = can(user.role, "absences:financial");
  const cards = [
    { label: "Comparecimento", value: pct(rates.attendedPct), sub: `${rates.attended} realizado(s)` },
    { label: "Ausência", value: pct(rates.missedPct), sub: `${rates.missed} falta(s)` },
    { label: "Cancelamento", value: pct(rates.cancelledPct), sub: `${rates.cancelled} cancelado(s)` },
    { label: "Faltas compensadas", value: `${s.compensated} de ${s.total}`, sub: `${s.pendingCompensation} com encaixe marcado` },
    ...(money ? [{ label: "Impacto financeiro", value: brl(s.lostCents), sub: "faltas sem reposição" }] : []),
  ];
  return (
    <div className="space-y-4">
      <SectionTabs tabs={agendaTabs(user.role)} active="faltas" />
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="h1 mb-0">Faltas e comparecimento</h1>
        <form className="flex gap-2"><input className="input w-40" type="month" name="mes" defaultValue={month} aria-label="Mês" /><button className="btn-ghost">Ver</button></form>
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        {cards.map((c) => (
          <div key={c.label} className="card"><p className="text-xs text-gray-500">{c.label}</p><p className="text-xl font-semibold">{c.value}</p><p className="text-[11px] text-gray-500">{c.sub}</p></div>
        ))}
      </div>

      {canAttend && open.length > 0 && (
        <div className="card" style={{ borderColor: "#f59e0b" }}>
          <h2 className="h2">Sem registro: compareceu ou faltou? ({open.length})</h2>
          <p className="mb-2 text-xs text-gray-500">Atendimentos dos últimos 30 dias que já terminaram e não têm chegada, realização nem falta.</p>
          <ul className="divide-y divide-gray-100 text-sm">
            {open.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-2 py-1.5">
                <Link className="font-medium hover:underline" href={`/pacientes/${a.patientId}`}>{a.patient.name}</Link>
                <span className="text-gray-600">{fmtDateTime(a.startsAt)} · {a.professional.name}</span>
                <span className="ml-auto"><AttendanceButtons appt={a} canCancel={false} only={["finalizar", "faltou"]} /></span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        <div className="card">
          <h2 className="h2">Faltas recorrentes</h2>
          <p className="mb-2 text-xs text-gray-500">{limits.absenceLimit} ou mais faltas nos últimos {limits.absenceDays} dias.</p>
          <table className="table">
            <thead><tr><th>Paciente</th><th>Faltas</th><th>Última</th></tr></thead>
            <tbody>
              {recent.sort((a, b) => b._count._all - a._count._all).map((r) => (
                <tr key={r.patientId}>
                  <td><Link className="font-medium hover:underline" href={`/pacientes/${r.patientId}`}>{names.get(r.patientId)}</Link></td>
                  <td>{r._count._all}</td>
                  <td>{r._max.startsAt && fmtDateTime(r._max.startsAt)}</td>
                </tr>
              ))}
              {recent.length === 0 && <tr><td colSpan={3} className="py-4 text-center text-gray-500">Nenhum paciente nesta situação.</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="card">
          <h2 className="h2">Por profissional no mês</h2>
          <table className="table">
            <thead><tr><th>Profissional</th><th>Comparecimento</th><th>Ausência</th><th>Cancelamento</th></tr></thead>
            <tbody>
              {byPro.map((p) => <tr key={p.id}><td>{p.name}</td><td>{pct(p.r.attendedPct)}</td><td>{pct(p.r.missedPct)}</td><td>{pct(p.r.cancelledPct)}</td></tr>)}
              {byPro.length === 0 && <tr><td colSpan={4} className="py-4 text-center text-gray-500">Nenhum atendimento encerrado neste mês.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card">
        <h2 className="h2">Faltas do mês</h2>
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
