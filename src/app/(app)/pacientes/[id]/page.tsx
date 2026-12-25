import { confirmLinkBuilder } from "@/lib/confirm-link";
import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { patientScope, requireUser } from "@/lib/auth";
import { can, canSchedule as canScheduleRole } from "@/lib/permissions";
import { getOperationSettings } from "@/lib/settings";
import { LightDot } from "@/components/package-light";
import { audit } from "@/lib/audit";
import { absenceLabel, attendanceRates, summarizeAbsences } from "@/lib/absences";
import { brl, fmtDate, fmtDateTime, fmtDay } from "@/lib/format";
import { formatPhone } from "@/lib/contacts";
import { formatCpf } from "@/lib/cpf";
import { StatusBadge } from "@/components/status";
import { togglePatient } from "../../actions/patients";
import { WhatsAppButton, type WaTemplate } from "@/components/whatsapp-button";
import { pickWhatsApp } from "@/lib/whatsapp";
import { getClient } from "@/lib/branding";
import { spDateOf, spMinutesOf, fmtHM } from "@/lib/calendar";
import { ConfirmButton } from "@/components/confirm-button";
import { ORIGIN_LABEL, PACKAGE_APPTS, LIGHT_LABEL, packageBalance, packageLight, packageSituation, SITUATION_LABEL } from "@/lib/packages";
import { todaySP } from "@/lib/format";
import { centsToInput } from "@/lib/money";
import { OpenPackageButton, PackageActions } from "./packages";
import { PRIORITY_LABEL, PERIODS, PERIOD_LABEL, WEEKDAY_OPTIONS } from "@/lib/growth";
import { addToWaitlist, updateWaitlist } from "../../actions/growth";
import { canWriteClinical, clinicalViewer, currentDiagnoses, sharedWhere } from "@/lib/clinical";
import { RecordingConsentForm } from "./recording-consent";
import { revokeRecordingConsent } from "../../actions/recording";
import { getRecordingSettings } from "@/lib/recording/settings";
import { latestConsent } from "@/lib/recording/service";
import { isMinor } from "@/lib/recording/policy";

export const metadata = { title: "Ficha do paciente" };

const CONTACT_LABEL = { TELEFONE: "Telefone", WHATSAPP: "WhatsApp", INSTAGRAM: "Instagram", FACEBOOK: "Facebook", EMAIL: "E-mail" };

export default async function Ficha({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ salvo?: string }> }) {
  const { salvo } = await searchParams;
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
  const canPackages = can(user.role, "packages:write");
  const packages = await db.sessionPackage.findMany({
    where: { patientId: patient.id },
    include: { ...PACKAGE_APPTS, service: true, plan: true, insurance: true, professional: true },
    orderBy: [{ status: "asc" }, { startsOn: "desc" }],
  });
  const today = todaySP();
  const pkgForm = canPackages
    ? await Promise.all([
        db.packagePlan.findMany({ where: { active: true }, orderBy: { name: "asc" } }),
        db.service.findMany({ where: { active: true, kind: { not: "PRODUTO" } }, orderBy: { name: "asc" } }),
        db.professional.findMany({ where: { active: true }, orderBy: { name: "asc" } }),
        db.insuranceProvider.findMany({ where: { active: true }, orderBy: { name: "asc" } }),
      ])
    : null;

  const now = new Date();
  const upcoming = patient.appointments.filter((a) => a.startsAt >= now && ["AGENDADO", "CONFIRMADO"].includes(a.status)).reverse();
  const history = patient.appointments.filter((a) => !upcoming.includes(a));
  const abs = summarizeAbsences(patient.appointments);
  const showMoney = can(user.role, "absences:financial");
  const canSchedule = canScheduleRole(user.role);
  // Profissional só remarca e repõe os próprios atendimentos
  const ownId = can(user.role, "schedule:write") ? null : (user.professional?.id ?? "__nenhum__");
  const limits = await getOperationSettings();
  const recentAbsences = patient.appointments.filter((a) => a.status === "FALTOU" && a.startsAt.getTime() >= now.getTime() - limits.absenceDays * 86_400_000).length;
  const rates = attendanceRates(patient.appointments);
  const canEdit = can(user.role, "patients:write");
  const viewer = clinicalViewer(user);
  const diagnoses = viewer
    ? currentDiagnoses(await db.clinicalNote.findMany({
        where: { patientId: patient.id, ...sharedWhere(viewer) },
        select: { id: true, professionalId: true, date: true, createdAt: true, diagnosis: true, cid: true, signedAt: true, professional: { select: { name: true } } },
      }))
    : [];
  const showConsent = (canEdit || canWriteClinical(viewer)) && (await getRecordingSettings()).mode !== "desligado";
  const consent = showConsent ? await latestConsent(patient.id) : null;
  const consentOn = !!consent?.granted && !consent.revokedAt;
  const minor = isMinor(patient.birthDate, today);
  const confirmLink = await confirmLinkBuilder();
  const canGrowth = can(user.role, "growth:work");
  const [waitlist, waitPros, waitServices] = canGrowth
    ? await Promise.all([
        db.waitlistEntry.findMany({ where: { patientId: patient.id, status: "AGUARDANDO" }, include: { professional: true, service: true }, orderBy: { createdAt: "asc" } }),
        db.professional.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
        db.service.findMany({ where: { active: true, kind: { not: "PRODUTO" } }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
      ])
    : [[], [], []];
  const wa = {
    contact: pickWhatsApp(patient.contacts, patient.guardians),
    clinic: getClient().nomeCurto,
    templates: (await db.messageTemplate.findMany({ where: { active: true }, orderBy: { name: "asc" } })).map((t) => ({ key: t.key, name: t.name, body: t.body })),
    patientName: patient.name,
    links: Object.fromEntries(patient.appointments.map((a) => [a.id, confirmLink(a.id)])) as Record<string, string>,
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="h1 mb-1">{patient.name}</h1>
          <p className="text-sm text-gray-500">
            {patient.cpf && <>CPF {formatCpf(patient.cpf)} · </>}
            {patient.birthDate && <>Nascimento {fmtDay(patient.birthDate)} · </>}
            {patient.source && <>Conheceu por: {patient.source} · </>}
            {patient.consentLgpdAt ? "Consentimento LGPD registrado" : <span className="text-amber-700">Sem consentimento LGPD</span>}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {viewer && <Link className="btn" href={`/pacientes/${patient.id}/prontuario`}>Prontuário</Link>}
          {canSchedule && patient.active && <Link className="btn" href={`/agenda?paciente=${patient.id}`}>Agendar</Link>}
          {canEdit && <Link className="btn-ghost px-3 py-1.5 text-sm" href={`/pacientes/${patient.id}/editar`}>Editar cadastro</Link>}
          {canEdit && (
            <form action={togglePatient}>
              <input type="hidden" name="id" value={patient.id} />
              <ConfirmButton
                className="btn-ghost px-3 py-1.5 text-sm"
                message={patient.active ? "Desativar este paciente? Ele some das buscas e do agendamento, mas a ficha e o histórico são mantidos." : "Reativar este paciente?"}
              >
                {patient.active ? "Desativar" : "Reativar"}
              </ConfirmButton>
            </form>
          )}
        </div>
      </div>

      {salvo && <p className="rounded bg-lime-50 p-2 text-sm text-lime-800">Cadastro atualizado.</p>}
      {!patient.active && <p className="rounded bg-gray-100 p-2 text-sm text-gray-700">Paciente <strong>inativo</strong>: não aparece nas buscas nem no agendamento.</p>}
      {patient.incomplete && (
        <p className="rounded bg-amber-50 p-2 text-sm text-amber-800">
          Cadastro iniciado no agendamento: faltam dados.{canEdit && <> <Link className="font-medium underline" href={`/pacientes/${patient.id}/editar`}>Completar a ficha</Link></>}
        </p>
      )}
      {patient.alerts && (
        <div className="rounded-md border-l-4 p-3 text-sm" style={{ borderColor: "var(--cor-destaque2)", background: "#fff7ed" }}>
          <strong>Importante:</strong> {patient.alerts}
        </div>
      )}

      {viewer && (
        <Link href={`/pacientes/${patient.id}/prontuario#diagnostico`} className="card block hover:bg-gray-50">
          <h2 className="h2">Diagnóstico atual</h2>
          {diagnoses.length === 0 ? (
            <p className="text-sm text-gray-500">Nenhum diagnóstico registrado. Abra o prontuário para registrar evolução e diagnóstico.</p>
          ) : (
            <ul className="space-y-1 text-sm">
              {diagnoses.map((n) => (
                <li key={n.id}>
                  {n.cid && <span className="mr-1 rounded bg-sky-50 px-1 font-mono text-xs text-sky-800">{n.cid}</span>}
                  {n.diagnosis} <span className="text-xs text-gray-500">· {n.professional.name}, {fmtDay(n.date)}</span>
                </li>
              ))}
            </ul>
          )}
        </Link>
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
                  {i.validUntil && <span className={expired ? " font-medium text-red-600" : " text-gray-500"}> · validade {fmtDay(i.validUntil)}{expired && " (vencida)"}</span>}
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
            {recentAbsences >= limits.absenceLimit && <dd className="col-span-2 rounded bg-rose-50 px-2 py-1 text-xs text-rose-800">Faltas recorrentes: {recentAbsences} nos últimos {limits.absenceDays} dias</dd>}
            {rates.attendedPct !== null && <><dt className="text-gray-500">Comparecimento</dt><dd>{rates.attendedPct.toLocaleString("pt-BR")}%</dd></>}
            <dt className="text-gray-500">Total</dt><dd>{abs.total}</dd>
            <dt className="text-gray-500">Compensadas</dt><dd>{abs.compensated}</dd>
            <dt className="text-gray-500">Compensação agendada</dt><dd>{abs.pendingCompensation}</dd>
            <dt className="text-gray-500">Não compensadas</dt><dd>{abs.notCompensated}</dd>
            {showMoney && <><dt className="text-gray-500">Impacto</dt><dd className="font-medium">{brl(abs.lostCents)}</dd></>}
          </dl>
        </div>
      </div>

      {showConsent && (
        <div className="card" id="gravacao">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="h2 mb-0">Termo de gravação das sessões</h2>
            <a className="text-xs underline" href={`/termo-gravacao/${patient.id}`} target="_blank">Imprimir termo</a>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-sm">
            {!consent ? <p className="text-gray-500">Nenhuma decisão registrada. Sem o termo, as sessões não são gravadas.</p>
              : consent.revokedAt ? <p className="text-gray-700">Autorização revogada em {fmtDateTime(consent.revokedAt)}, registrada por {consent.revokedBy}.</p>
              : !consent.granted ? <p className="text-gray-700">{consent.signerName} recusou a gravação em {fmtDay(consent.signedOn)}.</p>
              : (
                <>
                  <p>Autorizado para <strong>{[consent.fono && "fonoaudiologia", consent.psico && "psicologia"].filter(Boolean).join(" e ")}</strong>. {consent.signerName} assinou em {fmtDay(consent.signedOn)} (termo versão {consent.termVersion}).</p>
                  <form action={revokeRecordingConsent}>
                    <input type="hidden" name="id" value={consent.id} />
                    <ConfirmButton className="btn-ghost text-red-700" message="Revogar a autorização? As próximas sessões não serão gravadas e as transcrições ainda guardadas são apagadas agora.">Revogar</ConfirmButton>
                  </form>
                </>
              )}
          </div>
          <details className="mt-2" open={!consent}>
            <summary className="cursor-pointer text-sm text-gray-600">{consentOn ? "Registrar um termo novo" : "Registrar decisão"}</summary>
            <RecordingConsentForm key={consent?.id ?? "novo"} patientId={patient.id} today={today} minor={minor} signer={minor ? patient.guardians.find((g) => g.isLegal)?.name ?? "" : patient.name} />
          </details>
        </div>
      )}

      {canGrowth && patient.active && (
        <div className="card" id="espera">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="h2 mb-0">Lista de espera</h2>
            <Link className="text-xs underline" href="/oportunidades#horarios">Ver horários liberados</Link>
          </div>
          {waitlist.length > 0 ? (
            <ul className="mt-2 space-y-1 text-sm">
              {waitlist.map((w) => (
                <li key={w.id} className="flex flex-wrap items-center gap-2">
                  <span>
                    Aguardando {w.professional?.name ?? "qualquer profissional"}{w.service ? ` · ${w.service.name}` : ""} ·{" "}
                    {w.weekdays.length ? w.weekdays.map((d) => WEEKDAY_OPTIONS.find(([n]) => n === d)?.[1]).join(", ") : "qualquer dia"} ·{" "}
                    {w.periods.length ? w.periods.map((p) => PERIOD_LABEL[p]).join(", ") : "qualquer turno"}
                    <span className="text-xs text-gray-500"> · desde {fmtDate(w.createdAt)}</span>
                  </span>
                  <form action={updateWaitlist}><input type="hidden" name="id" value={w.id} /><input type="hidden" name="acao" value="encaixado" /><button className="btn-ghost">Encaixado</button></form>
                  <form action={updateWaitlist}><input type="hidden" name="id" value={w.id} /><input type="hidden" name="acao" value="desistiu" /><button className="btn-ghost">Desistiu</button></form>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-1 text-xs text-gray-500">Quer um horário que está cheio, ou um horário melhor? Coloque na lista: quando alguém cancelar, ele aparece em Oportunidades.</p>
          )}
          <details className="mt-2">
            <summary className="cursor-pointer text-sm font-medium" style={{ color: "var(--cor-primaria)" }}>+ Colocar na lista de espera</summary>
            <form action={addToWaitlist} className="mt-2 grid gap-3 md:grid-cols-2">
              <input type="hidden" name="patientId" value={patient.id} />
              <div>
                <label className="label" htmlFor="w-prof">Profissional</label>
                <select className="input" id="w-prof" name="professionalId" defaultValue="">
                  <option value="">Qualquer profissional</option>
                  {waitPros.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </div>
              <div>
                <label className="label" htmlFor="w-serv">Serviço</label>
                <select className="input" id="w-serv" name="serviceId" defaultValue="">
                  <option value="">Não definido</option>
                  {waitServices.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </div>
              <fieldset>
                <legend className="label">Dias (nenhum = qualquer)</legend>
                <div className="flex flex-wrap gap-3 text-sm">
                  {WEEKDAY_OPTIONS.map(([n, l]) => <label key={n} className="flex items-center gap-1"><input type="checkbox" name="weekdays" value={n} />{l}</label>)}
                </div>
              </fieldset>
              <fieldset>
                <legend className="label">Turnos (nenhum = qualquer)</legend>
                <div className="flex flex-wrap gap-3 text-sm">
                  {PERIODS.map(([v, l]) => <label key={v} className="flex items-center gap-1"><input type="checkbox" name="periods" value={v} />{l}</label>)}
                </div>
              </fieldset>
              <div>
                <label className="label" htmlFor="w-priority">Prioridade</label>
                <select className="input" id="w-priority" name="priority" defaultValue="0">
                  {PRIORITY_LABEL.map((l, i) => <option key={l} value={i}>{l}</option>)}
                </select>
              </div>
              <div className="md:col-span-2">
                <label className="label" htmlFor="w-notes">Observação</label>
                <input className="input" id="w-notes" name="notes" maxLength={300} placeholder="Ex.: só depois das 16h; prefere a sala 2" />
              </div>
              <div><button className="btn">Incluir na lista</button></div>
            </form>
          </details>
        </div>
      )}

      <div className="card" id="pacotes">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h2 className="h2 mb-0">Pacotes e autorizações de sessões</h2>
          {pkgForm && patient.active && (
            <OpenPackageButton
              patientId={patient.id}
              today={today}
              plans={pkgForm[0].map((p) => ({ id: p.id, name: `${p.name} · ${brl(p.priceCents)}`, serviceId: p.serviceId, sessions: p.sessions, price: centsToInput(p.priceCents), validityDays: p.validityDays }))}
              services={pkgForm[1].map((s) => ({ id: s.id, name: s.name }))}
              professionals={pkgForm[2].map((p) => ({ id: p.id, name: p.name }))}
              providers={pkgForm[3].map((p) => ({ id: p.id, name: p.name }))}
            />
          )}
        </div>
        {packages.length === 0 ? (
          <p className="text-sm text-gray-500">Nenhum pacote. Abra um pacote (particular) ou registre as sessões autorizadas pelo convênio para controlar o saldo.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="table">
              <thead><tr><th>Pacote</th><th>Origem</th><th>Liberadas</th><th>Usadas</th><th>Agendadas</th><th>Saldo</th><th>Validade</th><th>Situação</th><th></th></tr></thead>
              <tbody>
                {packages.map((p) => {
                  const b = packageBalance(p.sessionsTotal, p.noShowConsumes, p.appointments);
                  const sit = packageSituation(p, b, today);
                  const light = packageLight(b, limits, sit === "vencido");
                  const pct = Math.round((b.used / b.total) * 100);
                  return (
                    <tr key={p.id} className={sit === "cancelado" ? "text-gray-400" : ""}>
                      <td>
                        <div className="font-medium">{p.plan?.name ?? p.service.name}</div>
                        <div className="text-xs text-gray-500">
                          {p.plan && `${p.service.name} · `}desde {fmtDay(p.startsOn)}{p.professional && ` · ${p.professional.name}`}
                          {showMoney && p.priceCents > 0 && ` · ${brl(p.priceCents)}`}
                        </div>
                        <div className="mt-1 h-1.5 w-32 rounded bg-gray-100"><div className="h-1.5 rounded" style={{ width: `${pct}%`, background: "var(--cor-primaria)" }} /></div>
                      </td>
                      <td>{ORIGIN_LABEL[p.origin]}{p.insurance && <div className="text-xs text-gray-500">{p.insurance.name}{p.authorization && ` · nº ${p.authorization}`}</div>}</td>
                      <td>{b.total}</td>
                      <td>{b.used}</td>
                      <td>{b.scheduled}</td>
                      <td className="font-semibold">{sit !== "cancelado" && <span className="mr-1.5" title={LIGHT_LABEL[light]}><LightDot light={light} /></span>}{b.available}<span className="text-xs font-normal text-gray-500"> livre(s)</span></td>
                      <td>{p.expiresOn ? fmtDay(p.expiresOn) : "—"}</td>
                      <td>
                        <span className={`rounded px-1.5 py-0.5 text-xs ${sit === "ativo" ? "bg-lime-50 text-lime-800" : sit === "vencido" ? "bg-red-50 text-red-700" : "bg-gray-100 text-gray-600"}`}>{SITUATION_LABEL[sit]}</span>
                      </td>
                      <td className="whitespace-nowrap">
                        {canSchedule && sit === "ativo" && b.available > 0 && <Link className="btn-ghost" href={`/agenda?paciente=${patient.id}&pacote=${p.id}`}>Agendar sessões</Link>}
                        {canPackages && p.status === "ATIVO" && (
                          <PackageActions
                            canCancel
                            pkg={{
                              id: p.id, sessionsTotal: p.sessionsTotal, expiresOn: p.expiresOn ? p.expiresOn.toISOString().slice(0, 10) : "",
                              authorization: p.authorization ?? "", noShowConsumes: p.noShowConsumes, notes: p.notes ?? "",
                            }}
                          />
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="card">
        <h2 className="h2">Próximos atendimentos</h2>
        <AppointmentTable ownId={ownId} rows={upcoming} canSchedule={canSchedule} patientId={patient.id} wa={wa} />
      </div>
      <div className="card">
        <h2 className="h2">Histórico</h2>
        <AppointmentTable ownId={ownId} rows={history} canSchedule={canSchedule} patientId={patient.id} wa={wa} />
      </div>
      {patient.notes && <div className="card text-sm"><h2 className="h2">Observações</h2>{patient.notes}</div>}
    </div>
  );
}

type Row = Awaited<ReturnType<typeof db.appointment.findMany<{ include: { professional: true; room: true; service: true; compensatedBy: true; compensates: true } }>>>[number];

type Wa = { contact: { phone: string; to: string | null } | null; clinic: string; templates: WaTemplate[]; patientName: string; links: Record<string, string> };

function AppointmentTable({ ownId, rows, canSchedule: mayBook, patientId, wa }: { ownId: string | null; rows: Row[]; canSchedule: boolean; patientId: string; wa: Wa }) {
  if (rows.length === 0) return <p className="text-sm text-gray-500">Nenhum.</p>;
  return (
    <table className="table">
      <thead><tr><th>Data</th><th>Serviço</th><th>Profissional</th><th>Sala</th><th>Status</th><th></th></tr></thead>
      <tbody>
        {rows.map((a) => {
          const canSchedule = mayBook && (!ownId || a.professionalId === ownId);
          return (
          <tr key={a.id}>
            <td>{fmtDateTime(a.startsAt)}</td>
            <td>{a.service.name}{a.packageId && <span className="ml-1 rounded bg-sky-50 px-1 text-[10px] text-sky-800">pacote</span>}{a.seriesId && <span className="ml-1 text-[10px] text-gray-400" title="Agendamento recorrente">↻</span>}{a.kind === "ENCAIXE" && <span className="ml-1 text-xs text-amber-700">encaixe{a.compensates && ` (repõe falta de ${fmtDate(a.compensates.startsAt)})`}</span>}</td>
            <td>{a.professional.name}</td>
            <td>{a.room.name}</td>
            <td><StatusBadge status={a.status} /> <span className="text-xs text-gray-500">{absenceLabel(a)}</span></td>
            <td className="space-x-1 whitespace-nowrap">
              {wa.templates.length > 0 && ["AGENDADO", "CONFIRMADO", "FALTOU"].includes(a.status) && (
                <WhatsAppButton
                  appointmentId={a.id}
                  phone={wa.contact?.phone ?? null}
                  to={wa.contact?.to}
                  templates={wa.templates}
                  suggested={a.status === "FALTOU" ? "falta" : a.status === "AGENDADO" ? "confirmacao" : "lembrete"}
                  vars={{ paciente: wa.patientName, responsavel: wa.contact?.to, data: spDateOf(a.startsAt), hora: fmtHM(spMinutesOf(a.startsAt)), profissional: a.professional.name, servico: a.service.name, sala: a.room.name, clinica: wa.clinic, link: wa.links[a.id] }}
                />
              )}
              {canSchedule && a.status === "FALTOU" && !a.compensatedBy && (
                <Link className="btn-ghost" href={`/agenda?paciente=${patientId}&compensa=${a.id}`}>Agendar encaixe</Link>
              )}
              {canSchedule && ["AGENDADO", "CONFIRMADO"].includes(a.status) && (
                <Link className="btn-ghost" href={`/agenda?paciente=${patientId}&reagenda=${a.id}`}>Reagendar</Link>
              )}
            </td>
          </tr>
          );
        })}
      </tbody>
    </table>
  );
}
