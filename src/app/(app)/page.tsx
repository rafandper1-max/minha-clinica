import Link from "next/link";
import { db } from "@/lib/db";
import { appointmentScope, requireUser } from "@/lib/auth";
import { dayRangeSP, fmtTime, todaySP } from "@/lib/format";
import { StatusBadge } from "@/components/status";
import { AttendanceButtons } from "@/components/attendance-buttons";
import { can } from "@/lib/permissions";

export default async function Hoje({ searchParams }: { searchParams: Promise<{ negado?: string }> }) {
  const user = await requireUser();
  const { negado } = await searchParams;
  const today = todaySP();
  const { start, end } = dayRangeSP(today);
  const appts = await db.appointment.findMany({
    where: { startsAt: { gte: start, lt: end }, ...appointmentScope(user) },
    include: { patient: true, professional: true, room: true, service: true },
    orderBy: { startsAt: "asc" },
  });
  const active = appts.filter((a) => a.status !== "CANCELADO" && a.status !== "REAGENDADO");
  const stats = [
    { label: "Atendimentos hoje", value: active.length },
    { label: "Chegaram", value: active.filter((a) => a.arrivedAt).length },
    { label: "Realizados", value: active.filter((a) => a.status === "REALIZADO").length },
    { label: "Faltas", value: active.filter((a) => a.status === "FALTOU").length },
  ];
  return (
    <div>
      {negado && <p className="mb-3 rounded bg-amber-50 p-2 text-sm text-amber-800">Seu perfil não tem acesso àquela página.</p>}
      <h1 className="h1">Hoje</h1>
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        {stats.map((s) => (
          <div key={s.label} className="card">
            <p className="text-xs text-gray-500">{s.label}</p>
            <p className="text-2xl font-semibold">{s.value}</p>
          </div>
        ))}
      </div>
      <div className="card">
        <table className="table">
          <thead><tr><th>Hora</th><th>Paciente</th><th>Profissional</th><th>Sala</th><th>Status</th><th>Jornada</th><th></th></tr></thead>
          <tbody>
            {appts.map((a) => (
              <tr key={a.id}>
                <td>{fmtTime(a.startsAt)}</td>
                <td><Link className="hover:underline" href={`/pacientes/${a.patientId}`}>{a.patient.name}</Link>{a.kind === "ENCAIXE" && <span className="ml-1 text-xs text-amber-700">encaixe</span>}</td>
                <td>{a.professional.name}</td>
                <td>{a.room.name}</td>
                <td><StatusBadge status={a.status} /></td>
                <td className="text-xs text-gray-500">
                  {a.arrivedAt && <>chegou {fmtTime(a.arrivedAt)} </>}
                  {a.startedAt && <>· iniciou {fmtTime(a.startedAt)} </>}
                  {a.finishedAt && <>· terminou {fmtTime(a.finishedAt)}</>}
                </td>
                <td>{can(user.role, "attendance:update") && <AttendanceButtons appt={a} canCancel={can(user.role, "schedule:write")} />}</td>
              </tr>
            ))}
            {appts.length === 0 && <tr><td colSpan={7} className="py-6 text-center text-gray-500">Nenhum atendimento hoje.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
