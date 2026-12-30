import Link from "next/link";
import { db } from "@/lib/db";
import { appointmentScope, requireUser } from "@/lib/auth";
import { brl, dayRangeSP, fmtDay, fmtTime, todaySP } from "@/lib/format";
import { spDateOf } from "@/lib/calendar";
import { StatusBadge } from "@/components/status";
import { AttendanceButtons } from "@/components/attendance-buttons";
import { can, canSchedule as canScheduleRole } from "@/lib/permissions";
import { registerLateAbsences } from "@/lib/attendance";
import { getOperationSettings } from "@/lib/settings";
import { arrivalLink } from "@/lib/whatsapp";
import { PACKAGE_APPTS, packageBalance, packageLight } from "@/lib/packages";
import { LightDot } from "@/components/package-light";
import { isPrivateCharge } from "@/lib/cashier-rules";
import { renewalQueue } from "@/lib/renewal-queue";
import { REPLY_LABEL } from "@/lib/patient-reply";
import { markReplyHandled } from "./actions/appointments";
import { clinicalViewer, needsNote } from "@/lib/clinical";
import { addDays } from "@/lib/format";
import { AgentsStrip } from "@/components/agents-strip";

export const metadata = { title: "Hoje" };

export default async function Hoje({ searchParams }: { searchParams: Promise<{ negado?: string }> }) {
  const user = await requireUser();
  const { negado } = await searchParams;
  const today = todaySP();
  const { start, end } = dayRangeSP(today);
  const canCash = can(user.role, "cashier:receive");
  const canSchedule = can(user.role, "schedule:write");
  const canBook = canScheduleRole(user.role);
  const limits = await getOperationSettings();
  await registerLateAbsences(limits.autoAbsenceHours);
  const canPackages = can(user.role, "packages:write");
  const viewer = clinicalViewer(user);
  const proId = viewer?.professionalId ?? null;
  const [appts, reschedule, renewals, noNote] = await Promise.all([
    db.appointment.findMany({
      where: { startsAt: { gte: start, lt: end }, ...appointmentScope(user) },
      include: {
        patient: true, professional: true, room: true, service: true,
        cashEntries: { where: { status: "REALIZADO", type: "ENTRADA" }, select: { amountCents: true } },
        clinicalNote: { select: { id: true, signedAt: true } },
        package: { include: PACKAGE_APPTS },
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
    // Painel do profissional: atendimentos dele nos últimos 30 dias ainda sem evolução no prontuário
    proId
      ? db.appointment.findMany({
          where: {
            professionalId: proId, clinicalNote: null, startsAt: { gte: dayRangeSP(addDays(today, -30)).start, lt: end },
            OR: [{ status: "REALIZADO" }, { startedAt: { not: null }, status: { notIn: ["CANCELADO", "FALTOU", "REAGENDADO"] } }],
          },
          include: { patient: { select: { name: true } }, service: { select: { name: true } } },
          orderBy: { startsAt: "desc" },
        })
      : Promise.resolve([]),
  ]);
  // Dia sem atendimentos (domingo, feriado): mostra quando é o próximo dia com agenda
  const next = appts.length
    ? null
    : await db.appointment.findFirst({
        where: { startsAt: { gte: end }, status: { notIn: ["CANCELADO", "REAGENDADO"] }, ...appointmentScope(user) },
        orderBy: { startsAt: "asc" },
        select: { startsAt: true },
      });
  const nextDay = next ? spDateOf(next.startsAt) : null;
  const nextCount = nextDay
    ? await db.appointment.count({
        where: { startsAt: { gte: dayRangeSP(nextDay).start, lt: dayRangeSP(nextDay).end }, status: { notIn: ["CANCELADO", "REAGENDADO"] }, ...appointmentScope(user) },
      })
    : 0;
  const longDay = (d: string) => {
    const s = new Date(`${d}T12:00:00Z`).toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
    return s.charAt(0).toUpperCase() + s.slice(1);
  };
  const canNewPatient = can(user.role, "patients:write");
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
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="h1 mb-0">Hoje</h1>
          <p className="text-sm text-gray-500">{longDay(today)}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canBook && <Link className="btn" href="/agenda?novo=1">+ Agendar</Link>}
          {canNewPatient && <Link className="btn-ghost px-3 py-1.5 text-sm" href="/pacientes/novo">Novo paciente</Link>}
          {can(user.role, "schedule:read") && <Link className="btn-ghost px-3 py-1.5 text-sm" href="/agenda">Ver agenda</Link>}
          {canCash && <Link className="btn-ghost px-3 py-1.5 text-sm" href="/caixa">Caixa</Link>}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {stats.map((s) => (
          <div key={s.label} className="card">
            <p className="text-xs text-gray-500">{s.label}</p>
            <p className="text-2xl font-semibold">{s.value}</p>
          </div>
        ))}
      </div>

      <AgentsStrip role={user.role} />

      {proId && noNote.length > 0 && (
        <div className="card" style={{ borderColor: "#f59e0b" }}>
          <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
            <h2 className="h2 mb-0">Atendimentos sem evolução no prontuário ({noNote.length})</h2>
            <Link className="btn-ghost" href="/meus-pacientes">Meus pacientes</Link>
          </div>
          <ul className="divide-y divide-gray-100 text-sm">
            {noNote.slice(0, 8).map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-2 py-1.5">
                <span className="font-medium">{a.patient.name}</span>
                <span className="text-gray-600">{fmtDay(new Date(spDateOf(a.startsAt)))} {fmtTime(a.startsAt)} · {a.service.name}</span>
                <Link className="btn-ghost ml-auto" href={`/pacientes/${a.patientId}/prontuario?atendimento=${a.id}#novo`}>Registrar evolução</Link>
              </li>
            ))}
          </ul>
          {noNote.length > 8 && <p className="mt-1 text-xs text-gray-500">e mais {noNote.length - 8}. Veja todos em Meus pacientes.</p>}
        </div>
      )}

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

      {(() => {
        const rows = appts.map((a) => {
          const due = isPrivateCharge(a) && a.status !== "FALTOU" && a.status !== "CANCELADO" && a.status !== "REAGENDADO" ? a.priceCents - a.cashEntries.reduce((s, e) => s + e.amountCents, 0) : 0;
          const reply = a.patientReply === "REMARCAR" && a.replyHandledAt ? null : a.patientReply;
          const journey = (
            <>
              {a.arrivedAt && <>chegou {fmtTime(a.arrivedAt)} </>}
              {a.startedAt && <>· iniciou {fmtTime(a.startedAt)} </>}
              {a.finishedAt && <>· terminou {fmtTime(a.finishedAt)}</>}
            </>
          );
          const patient = (
            <>
              {a.package && <><LightDot light={packageLight(packageBalance(a.package.sessionsTotal, a.package.noShowConsumes, a.package.appointments), limits, !!a.package.expiresOn && a.package.expiresOn.toISOString().slice(0, 10) < today)} /> </>}
              <Link className="font-medium hover:underline" href={`/pacientes/${a.patientId}`}>{a.patient.name}</Link>
              {a.patient.incomplete && canNewPatient && <Link className="ml-1 rounded bg-amber-50 px-1 text-[10px] text-amber-800" href={`/pacientes/${a.patientId}/editar`}>completar cadastro</Link>}
              {a.kind === "ENCAIXE" && <span className="ml-1 text-xs text-amber-700">encaixe</span>}
              {reply && <span className={`block text-[11px] ${reply === "REMARCAR" ? "font-medium text-amber-700" : "text-green-700"}`}>{REPLY_LABEL[reply]}</span>}
            </>
          );
          const actions = (
            <div className="flex flex-wrap items-center gap-1">
              {can(user.role, "attendance:update") && <AttendanceButtons appt={a} canCancel={canBook} />}
              {canSchedule && a.arrivedAt && !a.startedAt && a.professional.phone && ["AGENDADO", "CONFIRMADO"].includes(a.status) && (
                <a className="btn-ghost border-green-600 text-green-700" target="_blank" rel="noreferrer" href={arrivalLink(a.professional.phone, { paciente: a.patient.name, hora: fmtTime(a.startsAt), sala: a.room.name })}>Avisar profissional</a>
              )}
              {proId && a.professionalId === proId ? (
                a.clinicalNote ? (
                  <Link className="btn-ghost" href={`/pacientes/${a.patientId}/prontuario#r-${a.clinicalNote.id}`}>{a.clinicalNote.signedAt ? "Evolução ✓" : "Evolução (rascunho)"}</Link>
                ) : needsNote(a) ? (
                  <Link className="btn-ghost border-amber-500 text-amber-800" href={`/pacientes/${a.patientId}/prontuario?atendimento=${a.id}#novo`}>Registrar evolução</Link>
                ) : (
                  <Link className="btn-ghost" href={`/pacientes/${a.patientId}/prontuario`} title="Histórico e diagnóstico do paciente">Prontuário</Link>
                )
              ) : viewer ? (
                <Link className="btn-ghost" href={`/pacientes/${a.patientId}/prontuario`} title="Histórico e diagnóstico do paciente">Prontuário</Link>
              ) : null}
              {canCash && due > 0 && <Link className="btn-ghost border-green-600 text-green-700" href={`/caixa#at-${a.id}`}>Receber {brl(due)}</Link>}
              {canCash && isPrivateCharge(a) && due <= 0 && a.cashEntries.length > 0 && <span className="text-[11px] text-green-700">pago</span>}
            </div>
          );
          return { a, journey, patient, actions };
        });
        const empty = (
          <div className="py-8 text-center text-gray-500">
            <p className="font-medium text-gray-700">Nenhum atendimento hoje.</p>
            {nextDay && (
              <p className="mt-1 text-sm">
                Próximo dia com agenda: {longDay(nextDay).toLowerCase()}, {nextCount} atendimento(s).{" "}
                <Link className="underline" href={`/agenda?data=${nextDay}`}>Abrir na agenda</Link>
              </p>
            )}
          </div>
        );
        return (
          <>
            {/* Celular: um cartão por atendimento, com os botões grandes o bastante para o dedo */}
            <ul className="space-y-2 md:hidden">
              {rows.map(({ a, journey, patient, actions }) => (
                <li key={a.id} className="card p-3">
                  <div className="flex items-start gap-3">
                    <span className="w-12 shrink-0 text-base font-semibold tabular-nums">{fmtTime(a.startsAt)}</span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">{patient}</div>
                        <StatusBadge status={a.status} />
                      </div>
                      <p className="text-xs text-gray-600">{a.professional.name} · {a.room.name}</p>
                      {a.arrivedAt && <p className="text-[11px] text-gray-500">{journey}</p>}
                    </div>
                  </div>
                  <div className="mobile-actions mt-2">{actions}</div>
                </li>
              ))}
              {appts.length === 0 && <li className="card">{empty}</li>}
            </ul>
            <div className="card hidden overflow-x-auto md:block">
              <table className="table">
                <thead><tr><th>Hora</th><th>Paciente</th><th>Profissional</th><th>Sala</th><th>Status</th><th>Jornada</th><th></th></tr></thead>
                <tbody>
                  {rows.map(({ a, journey, patient, actions }) => (
                    <tr key={a.id}>
                      <td>{fmtTime(a.startsAt)}</td>
                      <td>{patient}</td>
                      <td>{a.professional.name}</td>
                      <td>{a.room.name}</td>
                      <td><StatusBadge status={a.status} /></td>
                      <td className="text-xs text-gray-500">{journey}</td>
                      <td>{actions}</td>
                    </tr>
                  ))}
                  {appts.length === 0 && <tr><td colSpan={7}>{empty}</td></tr>}
                </tbody>
              </table>
            </div>
          </>
        );
      })()}
    </div>
  );
}
