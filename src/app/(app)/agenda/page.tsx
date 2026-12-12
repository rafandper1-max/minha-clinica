import Link from "next/link";
import { db } from "@/lib/db";
import { appointmentScope, patientScope, requireUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { addDays, dayRangeSP, fmtDate, fmtTime, todaySP } from "@/lib/format";
import { StatusBadge } from "@/components/status";
import { AttendanceButtons } from "@/components/attendance-buttons";
import { ScheduleForm } from "./schedule-form";

type Search = { data?: string; prof?: string; paciente?: string; compensa?: string; reagenda?: string };

export default async function Agenda({ searchParams }: { searchParams: Promise<Search> }) {
  const user = await requireUser("schedule:read");
  const sp = await searchParams;
  const date = sp.data && /^\d{4}-\d{2}-\d{2}$/.test(sp.data) ? sp.data : todaySP();
  const { start, end } = dayRangeSP(date);
  const [rooms, professionals, appts] = await Promise.all([
    db.room.findMany({ where: { active: true }, orderBy: { name: "asc" } }),
    db.professional.findMany({ where: { active: true }, include: { specialty: true }, orderBy: { name: "asc" } }),
    db.appointment.findMany({
      where: {
        startsAt: { gte: start, lt: end },
        status: { notIn: ["CANCELADO", "REAGENDADO"] },
        ...(sp.prof ? { professionalId: sp.prof } : {}),
        ...appointmentScope(user),
      },
      include: { patient: true, professional: true, service: true },
      orderBy: { startsAt: "asc" },
    }),
  ]);
  const canWrite = can(user.role, "schedule:write");
  const nav = (d: string) => `/agenda?data=${d}${sp.prof ? `&prof=${sp.prof}` : ""}`;

  let formProps = null;
  if (canWrite) {
    const [patients, services, providers] = await Promise.all([
      db.patient.findMany({ where: patientScope(user), select: { id: true, name: true }, orderBy: { name: "asc" } }),
      db.service.findMany({ where: { active: true }, include: { specialty: true }, orderBy: { name: "asc" } }),
      db.insuranceProvider.findMany({ orderBy: { name: "asc" } }),
    ]);
    const ref = sp.compensa ?? sp.reagenda;
    const refAppt = ref ? await db.appointment.findUnique({ where: { id: ref } }) : null;
    formProps = {
      date,
      patients,
      professionals: professionals.map((p) => ({ id: p.id, name: `${p.name} · ${p.specialty.name}` })),
      rooms: rooms.map((r) => ({ id: r.id, name: r.name })),
      services: services.map((s) => ({ id: s.id, name: `${s.name} (${s.durationMin} min)` })),
      providers: providers.map((p) => ({ id: p.id, name: p.name })),
      defaults: {
        patientId: sp.paciente ?? refAppt?.patientId ?? "",
        professionalId: refAppt?.professionalId ?? sp.prof ?? "",
        roomId: refAppt?.roomId ?? "",
        serviceId: refAppt?.serviceId ?? "",
        insuranceId: refAppt?.insuranceId ?? "",
      },
      compensatesId: sp.compensa,
      rescheduledFromId: sp.reagenda,
      refLabel: refAppt ? `${sp.compensa ? "Encaixe para repor a falta" : "Reagendando o atendimento"} de ${fmtDate(refAppt.startsAt)} ${fmtTime(refAppt.startsAt)}` : undefined,
    };
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="h1 mb-0">Agenda</h1>
        <Link className="btn-ghost" href={nav(addDays(date, -1))}>◀</Link>
        <form className="flex items-center gap-2">
          <input className="input w-40" type="date" name="data" defaultValue={date} />
          <select className="input w-56" name="prof" defaultValue={sp.prof ?? ""}>
            <option value="">Todos os profissionais</option>
            {professionals.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <button className="btn-ghost">Ver</button>
        </form>
        <Link className="btn-ghost" href={nav(addDays(date, 1))}>▶</Link>
        <span className="text-sm text-gray-500">{fmtDate(start)}</span>
      </div>

      <div className="grid gap-3" style={{ gridTemplateColumns: `repeat(${Math.max(rooms.length, 1)}, minmax(0, 1fr))` }}>
        {rooms.map((room) => {
          const list = appts.filter((a) => a.roomId === room.id);
          return (
            <div key={room.id} className="card p-3">
              <h2 className="h2">{room.name}</h2>
              <div className="space-y-2">
                {list.map((a) => (
                  <div key={a.id} className="rounded border-l-4 bg-gray-50 p-2 text-sm" style={{ borderColor: a.professional.color }}>
                    <div className="flex items-center justify-between">
                      <span className="font-medium">{fmtTime(a.startsAt)}–{fmtTime(a.endsAt)}</span>
                      <StatusBadge status={a.status} />
                    </div>
                    <Link className="block hover:underline" href={`/pacientes/${a.patientId}`}>{a.patient.name}</Link>
                    <p className="text-xs text-gray-500">{a.service.name} · {a.professional.name}{a.kind === "ENCAIXE" && " · encaixe"}</p>
                    {can(user.role, "attendance:update") && <div className="mt-1"><AttendanceButtons appt={a} canCancel={canWrite} /></div>}
                  </div>
                ))}
                {list.length === 0 && <p className="text-xs text-gray-400">Livre</p>}
              </div>
            </div>
          );
        })}
      </div>

      {formProps && (
        <div className="card max-w-3xl">
          <h2 className="h2">Novo agendamento</h2>
          <ScheduleForm {...formProps} />
        </div>
      )}
    </div>
  );
}
