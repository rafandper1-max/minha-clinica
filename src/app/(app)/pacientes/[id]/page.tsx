import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { patientScope, requireUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { audit } from "@/lib/audit";
import { absenceLabel, summarizeAbsences } from "@/lib/absences";
import { brl, fmtDate, fmtDateTime } from "@/lib/format";
import { formatPhone } from "@/lib/contacts";
import { formatCpf } from "@/lib/cpf";
import { StatusBadge } from "@/components/status";

const CONTACT_LABEL = { TELEFONE: "Telefone", WHATSAPP: "WhatsApp", INSTAGRAM: "Instagram", FACEBOOK: "Facebook", EMAIL: "E-mail" };

export default async function Ficha({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser("patients:read");
  const { id } = await params;
  const patient = await db.patient.findFirst({
    where: { id, ...patientScope(user) },
    include: {
      contacts: true,
      guardians: true,
      insurances: { include: { provider: true } },
      careTeam: { include: { professional: { include: { specialty: true } } } },
      appointments: {
        include: { professional: true, room: true, service: true, compensatedBy: true, compensates: true },
        orderBy: { startsAt: "desc" },
      },
    },
  });
  if (!patient) notFound();
  await audit(user.id, "visualizar", "Patient", patient.id);

  const now = new Date();
  const upcoming = patient.appointments.filter((a) => a.startsAt >= now && ["AGENDADO", "CONFIRMADO"].includes(a.status)).reverse();
  const history = patient.appointments.filter((a) => !upcoming.includes(a));
  const abs = summarizeAbsences(patient.appointments);
  const showMoney = can(user.role, "absences:financial");
  const canSchedule = can(user.role, "schedule:write");

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between">
        <div>
          <h1 className="h1 mb-1">{patient.name}</h1>
          <p className="text-sm text-gray-500">
            {patient.cpf && <>CPF {formatCpf(patient.cpf)} · </>}
            {patient.birthDate && <>Nascimento {fmtDate(patient.birthDate)} · </>}
            {patient.consentLgpdAt ? "Consentimento LGPD registrado" : <span className="text-amber-700">Sem consentimento LGPD</span>}
          </p>
        </div>
        {canSchedule && <Link className="btn" href={`/agenda?paciente=${patient.id}`}>Agendar</Link>}
      </div>

      {patient.alerts && (
        <div className="rounded-md border-l-4 p-3 text-sm" style={{ borderColor: "var(--cor-destaque2)", background: "#fff7ed" }}>
          <strong>Importante:</strong> {patient.alerts}
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-3">
        <div className="card">
          <h2 className="h2">Contatos e responsáveis</h2>
          <ul className="space-y-1 text-sm">
            {patient.contacts.map((c) => (
              <li key={c.id}>{CONTACT_LABEL[c.kind]}: {c.kind === "TELEFONE" || c.kind === "WHATSAPP" ? formatPhone(c.value) : c.value}</li>
            ))}
            {patient.guardians.map((g) => (
              <li key={g.id}>
                {g.name}{g.relation && ` (${g.relation})`}{g.phone && ` · ${formatPhone(g.phone)}`}
                <span className="text-xs text-gray-500">{g.isLegal && " · legal"}{g.isFinancial && " · financeiro"}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="card">
          <h2 className="h2">Convênio e equipe</h2>
          <ul className="space-y-1 text-sm">
            {patient.insurances.map((i) => {
              const expired = i.validUntil && i.validUntil < now;
              return (
                <li key={i.id}>
                  {i.provider.name} {i.plan && `· ${i.plan}`} · {i.cardNumber}
                  {i.validUntil && <span className={expired ? " font-medium text-red-600" : " text-gray-500"}> · validade {fmtDate(i.validUntil)}{expired && " (vencida)"}</span>}
                </li>
              );
            })}
            {patient.insurances.length === 0 && <li className="text-gray-500">Particular</li>}
            {patient.careTeam.map((c) => <li key={c.professionalId}>{c.professional.name} · {c.professional.specialty.name}</li>)}
          </ul>
        </div>
        <div className="card">
          <h2 className="h2">Faltas</h2>
          <dl className="grid grid-cols-2 gap-1 text-sm">
            <dt className="text-gray-500">Total</dt><dd>{abs.total}</dd>
            <dt className="text-gray-500">Compensadas</dt><dd>{abs.compensated}</dd>
            <dt className="text-gray-500">Compensação agendada</dt><dd>{abs.pendingCompensation}</dd>
            <dt className="text-gray-500">Não compensadas</dt><dd>{abs.notCompensated}</dd>
            {showMoney && <><dt className="text-gray-500">Impacto</dt><dd className="font-medium">{brl(abs.lostCents)}</dd></>}
          </dl>
        </div>
      </div>

      <div className="card">
        <h2 className="h2">Próximos atendimentos</h2>
        <AppointmentTable rows={upcoming} canSchedule={canSchedule} patientId={patient.id} />
      </div>
      <div className="card">
        <h2 className="h2">Histórico</h2>
        <AppointmentTable rows={history} canSchedule={canSchedule} patientId={patient.id} />
      </div>
      {patient.notes && <div className="card text-sm"><h2 className="h2">Observações</h2>{patient.notes}</div>}
    </div>
  );
}

type Row = Awaited<ReturnType<typeof db.appointment.findMany<{ include: { professional: true; room: true; service: true; compensatedBy: true; compensates: true } }>>>[number];

function AppointmentTable({ rows, canSchedule, patientId }: { rows: Row[]; canSchedule: boolean; patientId: string }) {
  if (rows.length === 0) return <p className="text-sm text-gray-500">Nenhum.</p>;
  return (
    <table className="table">
      <thead><tr><th>Data</th><th>Serviço</th><th>Profissional</th><th>Sala</th><th>Status</th><th></th></tr></thead>
      <tbody>
        {rows.map((a) => (
          <tr key={a.id}>
            <td>{fmtDateTime(a.startsAt)}</td>
            <td>{a.service.name}{a.kind === "ENCAIXE" && <span className="ml-1 text-xs text-amber-700">encaixe{a.compensates && ` (repõe falta de ${fmtDate(a.compensates.startsAt)})`}</span>}</td>
            <td>{a.professional.name}</td>
            <td>{a.room.name}</td>
            <td><StatusBadge status={a.status} /> <span className="text-xs text-gray-500">{absenceLabel(a)}</span></td>
            <td className="space-x-1 whitespace-nowrap">
              {canSchedule && a.status === "FALTOU" && !a.compensatedBy && (
                <Link className="btn-ghost" href={`/agenda?paciente=${patientId}&compensa=${a.id}`}>Agendar encaixe</Link>
              )}
              {canSchedule && ["AGENDADO", "CONFIRMADO"].includes(a.status) && (
                <Link className="btn-ghost" href={`/agenda?paciente=${patientId}&reagenda=${a.id}`}>Reagendar</Link>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
