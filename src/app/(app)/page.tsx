import Link from "next/link";
import { db } from "@/lib/db";
import { appointmentScope, requireUser } from "@/lib/auth";
import { brl, dayRangeSP, fmtDay, fmtTime, todaySP } from "@/lib/format";
import { spDateOf } from "@/lib/calendar";
import { StatusBadge } from "@/components/status";
import { AttendanceButtons } from "@/components/attendance-buttons";
import { can } from "@/lib/permissions";
import { isPrivateCharge } from "@/lib/cashier-rules";
import { renewalQueue } from "@/lib/renewal-queue";
import { REPLY_LABEL } from "@/lib/patient-reply";
import { markReplyHandled } from "./actions/appointments";

export default async function Hoje({ searchParams }: { searchParams: Promise<{ negado?: string }> }) {
  const user = await requireUser();
  const { negado } = await searchParams;
  const today = todaySP();
  const { start, end } = dayRangeSP(today);
  const canCash = can(user.role, "cashier:receive");
  const canSchedule = can(user.role, "schedule:write");
  const canPackages = can(user.role, "packages:write");
  const [appts, reschedule, renewals] = await Promise.all([
    db.appointment.findMany({
      where: { startsAt: { gte: start, lt: end }, ...appointmentScope(user) },
      include: {
        patient: true, professional: true, room: true, service: true,
        cashEntries: { where: { status: "REALIZADO", type: "ENTRADA" }, select: { amountCents: true } },
      },
      orderBy: { startsAt: "asc" },
    }),
    canSchedule
      ? db.appointment.findMany({
          where: { patientReply: "REMARCAR", replyHandledAt: null, status: { in: ["AGENDADO", "CONFIRMADO"] }, startsAt: { gte: start } },
          include: { patient: { select: { name: true } }, professional: { select: { name: true } } },
          orderBy: { startsAt: "asc" },
          take: 20,
        })
      : Promise.resolve([]),
    canPackages ? renewalQueue(today) : Promise.resolve(null),
  ]);
  const active = appts.filter((a) => a.status !== "CANCELADO" && a.status !== "REAGENDADO");
  const toReceive = active.filter((a) => isPrivateCharge(a) && a.status !== "FALTOU" && a.cashEntries.reduce((s, e) => s + e.amountCents, 0) < a.priceCents);
  const renewPending = renewals?.packages.filter((p) => !p.notifiedAt).length ?? 0;
  const stats = [
    { label: "Atendimentos hoje", value: active.length },
    { label: "Confirmados", value: active.filter((a) => a.status === "CONFIRMADO" || a.arrivedAt).length },
    { label: "Realizados", value: active.filter((a) => a.status === "REALIZADO").length },
    { label: "Faltas", value: active.filter((a) => a.status === "FALTOU").length },
  ];
  return (
    <div className="space-y-4">
      {negado && <p className="rounded bg-amber-50 p-2 text-sm text-amber-800">Seu perfil não tem acesso àquela página.</p>}
      <h1 className="h1 mb-0">Hoje</h1>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {stats.map((s) => (
          <div key={s.label} className="card">
            <p className="text-xs text-gray-500">{s.label}</p>
            <p className="text-2xl font-semibold">{s.value}</p>
          </div>
        ))}
      </div>

      {(reschedule.length > 0 || renewPending > 0 || (canCash && toReceive.length > 0)) && (
        <div className="grid gap-3 md:grid-cols-3">
          {reschedule.length > 0 && (
            <div className="card md:col-span-2" style={{ borderColor: "#f59e0b" }}>
              <h2 className="h2">Pediram para remarcar pelo link ({reschedule.length})</h2>
              <ul className="divide-y divide-gray-100 text-sm">
                {reschedule.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center gap-2 py-1.5">
                    <Link className="font-medium hover:underline" href={`/pacientes/${r.patientId}`}>{r.patient.name}</Link>
                    <span className="text-gray-600">{fmtDay(new Date(spDateOf(r.startsAt)))} {fmtTime(r.startsAt)} · {r.professional.name}</span>
                    <span className="ml-auto flex gap-1">
                      <Link className="btn-ghost" href={`/agenda?data=${spDateOf(r.startsAt)}`}>Abrir na agenda</Link>
                      <form action={markReplyHandled}><input type="hidden" name="id" value={r.id} /><button className="btn-ghost">Resolvido</button></form>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="space-y-3">
            {canCash && toReceive.length > 0 && (
              <Link href="/caixa" className="card block hover:bg-gray-50">
                <p className="text-xs text-gray-500">A receber no caixa hoje</p>
                <p className="text-xl font-semibold">{brl(toReceive.reduce((s, a) => s + a.priceCents - a.cashEntries.reduce((x, e) => x + e.amountCents, 0), 0))}</p>
                <p className="text-[11px] text-gray-500">{toReceive.length} atendimento(s) particular(es)</p>
              </Link>
            )}
            {renewPending > 0 && (
              <Link href="/renovacoes" className="card block hover:bg-gray-50">
                <p className="text-xs text-gray-500">Pacotes para renovar</p>
                <p className="text-xl font-semibold">{renewPending}</p>
                <p className="text-[11px] text-gray-500">acabando, vencendo ou esgotados, sem aviso ao paciente</p>
              </Link>
            )}
          </div>
        </div>
      )}

      <div className="card overflow-x-auto">
        <table className="table">
          <thead><tr><th>Hora</th><th>Paciente</th><th>Profissional</th><th>Sala</th><th>Status</th><th>Jornada</th><th></th></tr></thead>
          <tbody>
            {appts.map((a) => {
              const due = isPrivateCharge(a) && a.status !== "FALTOU" && a.status !== "CANCELADO" && a.status !== "REAGENDADO" ? a.priceCents - a.cashEntries.reduce((s, e) => s + e.amountCents, 0) : 0;
              const reply = a.patientReply === "REMARCAR" && a.replyHandledAt ? null : a.patientReply;
              return (
                <tr key={a.id}>
                  <td>{fmtTime(a.startsAt)}</td>
                  <td>
                    <Link className="hover:underline" href={`/pacientes/${a.patientId}`}>{a.patient.name}</Link>
                    {a.kind === "ENCAIXE" && <span className="ml-1 text-xs text-amber-700">encaixe</span>}
                    {reply && <span className={`block text-[11px] ${reply === "REMARCAR" ? "font-medium text-amber-700" : "text-green-700"}`}>{REPLY_LABEL[reply]}</span>}
                  </td>
                  <td>{a.professional.name}</td>
                  <td>{a.room.name}</td>
                  <td><StatusBadge status={a.status} /></td>
                  <td className="text-xs text-gray-500">
                    {a.arrivedAt && <>chegou {fmtTime(a.arrivedAt)} </>}
                    {a.startedAt && <>· iniciou {fmtTime(a.startedAt)} </>}
                    {a.finishedAt && <>· terminou {fmtTime(a.finishedAt)}</>}
                  </td>
                  <td>
                    <div className="flex flex-wrap items-center gap-1">
                      {can(user.role, "attendance:update") && <AttendanceButtons appt={a} canCancel={canSchedule} />}
                      {canCash && due > 0 && <Link className="btn-ghost border-green-600 text-green-700" href={`/caixa#at-${a.id}`}>Receber {brl(due)}</Link>}
                      {canCash && isPrivateCharge(a) && due <= 0 && a.cashEntries.length > 0 && <span className="text-[11px] text-green-700">pago</span>}
                    </div>
                  </td>
                </tr>
              );
            })}
            {appts.length === 0 && <tr><td colSpan={7} className="py-6 text-center text-gray-500">Nenhum atendimento hoje.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
