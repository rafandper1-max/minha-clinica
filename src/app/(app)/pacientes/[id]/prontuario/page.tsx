import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { patientScope, requireUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { canAddendum, canEditNote, clinicalViewer, currentDiagnoses, isConfidential, KIND_LABEL, needsNote, noteWhere } from "@/lib/clinical";
import { fmtDateTime, fmtDay, todaySP } from "@/lib/format";
import { spDateOf } from "@/lib/calendar";
import { ConfirmButton } from "@/components/confirm-button";
import { StatusBadge } from "@/components/status";
import { addClinicalAddendum, discardClinicalDraft, signClinicalNote } from "../../../actions/clinical";
import { NoteForm, type NoteFormInitial } from "./note-form";

function age(birth: Date | null, today: string): string | null {
  if (!birth) return null;
  const b = birth.toISOString().slice(0, 10);
  let years = Number(today.slice(0, 4)) - Number(b.slice(0, 4));
  if (today.slice(5) < b.slice(5)) years--;
  return years >= 0 ? `${years} ano${years === 1 ? "" : "s"}` : null;
}

export default async function Prontuario({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ atendimento?: string; editar?: string; salvo?: string; profissional?: string }>;
}) {
  const user = await requireUser("patients:read");
  const { id } = await params;
  const sp = await searchParams;
  const patient = await db.patient.findFirst({ where: { id, ...patientScope(user) } });
  if (!patient) notFound();
  const viewer = clinicalViewer(user);
  const today = todaySP();

  if (!viewer) {
    return (
      <div className="space-y-4">
        <Link href={`/pacientes/${patient.id}`} className="text-sm text-gray-500 hover:underline">← {patient.name}</Link>
        <h1 className="h1">Prontuário</h1>
        <p className="card text-sm text-gray-600">
          O prontuário (evoluções e diagnósticos) é restrito aos profissionais de saúde. Para ler e escrever, seu usuário precisa estar ligado a um
          cadastro de profissional ativo em Configurações › Profissionais.
        </p>
      </div>
    );
  }
  await audit(user.id, "visualizar_prontuario", "Patient", patient.id);

  const [notes, hiddenCount, appts] = await Promise.all([
    db.clinicalNote.findMany({
      where: { patientId: patient.id, ...noteWhere(viewer) },
      include: {
        professional: { include: { specialty: true } },
        appointment: { include: { service: true } },
        addenda: { include: { author: { select: { name: true } } }, orderBy: { createdAt: "asc" } },
      },
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    }),
    db.clinicalNote.count({ where: { patientId: patient.id, signedAt: { not: null }, NOT: noteWhere(viewer) } }),
    db.appointment.findMany({
      where: { patientId: patient.id },
      include: { professional: true, service: true, clinicalNote: { select: { id: true, professionalId: true, confidential: true, signedAt: true } } },
      orderBy: { startsAt: "desc" },
    }),
  ]);

  const proFilter = sp.profissional;
  const shown = proFilter ? notes.filter((n) => n.professionalId === proFilter) : notes;
  const diagnoses = currentDiagnoses(notes);
  const now = new Date();
  const done = appts.filter((a) => a.status === "REALIZADO");
  const next = appts.filter((a) => a.startsAt >= now && ["AGENDADO", "CONFIRMADO"].includes(a.status)).at(-1);
  const pending = appts.filter((a) => a.professionalId === viewer.professionalId && !a.clinicalNote && needsNote(a) && spDateOf(a.startsAt) <= today);
  const authors = [...new Map(notes.map((n) => [n.professionalId, n.professional.name])).entries()];

  const editing = sp.editar ? notes.find((n) => n.id === sp.editar && canEditNote(viewer, n)) : undefined;
  const ownLastDiag = diagnoses.find((n) => n.professionalId === viewer.professionalId);
  const preAppt = sp.atendimento && pending.some((a) => a.id === sp.atendimento) ? sp.atendimento : undefined;
  const formAppts = pending.map((a) => ({ id: a.id, date: spDateOf(a.startsAt), label: `${fmtDateTime(a.startsAt)} · ${a.service.name}` }));
  if (editing?.appointment && !formAppts.some((a) => a.id === editing.appointmentId)) {
    formAppts.unshift({ id: editing.appointment.id, date: spDateOf(editing.appointment.startsAt), label: `${fmtDateTime(editing.appointment.startsAt)} · ${editing.appointment.service.name}` });
  }
  const initial: NoteFormInitial = editing
    ? {
        id: editing.id, appointmentId: editing.appointmentId ?? undefined, date: editing.date.toISOString().slice(0, 10), kind: editing.kind,
        content: editing.content, diagnosis: editing.diagnosis ?? "", cid: editing.cid ?? "", plan: editing.plan ?? "",
      }
    : {
        appointmentId: preAppt ?? (formAppts[0]?.date === today ? formAppts[0].id : undefined),
        date: today,
        kind: notes.some((n) => n.professionalId === viewer.professionalId) ? "EVOLUCAO" : "AVALIACAO",
        diagnosis: ownLastDiag?.diagnosis ?? "",
        cid: ownLastDiag?.cid ?? "",
      };

  return (
    <div className="space-y-4">
      <Link href={`/pacientes/${patient.id}`} className="text-sm text-gray-500 hover:underline">← Ficha de {patient.name}</Link>
      <div>
        <h1 className="h1 mb-1">Prontuário · {patient.name}</h1>
        <p className="text-sm text-gray-500">
          {patient.birthDate && <>{age(patient.birthDate, today)} (nasc. {fmtDay(patient.birthDate)}) · </>}
          {done.length} atendimento(s) realizado(s)
          {done.length > 0 && <> · desde {fmtDay(new Date(spDateOf(done.at(-1)!.startsAt)))} · último {fmtDay(new Date(spDateOf(done[0].startsAt)))}</>}
          {next && <> · próximo {fmtDateTime(next.startsAt)} com {next.professional.name}</>}
        </p>
      </div>
      {patient.alerts && (
        <div className="rounded-md border-l-4 p-3 text-sm" style={{ borderColor: "var(--cor-destaque2)", background: "#fff7ed" }}>
          <strong>Importante:</strong> {patient.alerts}
        </div>
      )}
      {sp.salvo && (
        <p className="rounded bg-lime-50 p-2 text-sm text-lime-800">{sp.salvo === "assinado" ? "Registro assinado e incluído no histórico." : "Rascunho salvo. Só você vê até assinar."}</p>
      )}

      <div className="grid gap-4 md:grid-cols-3">
        <div className="card md:col-span-2" id="diagnostico">
          <h2 className="h2">Diagnóstico atual</h2>
          {diagnoses.length === 0 ? (
            <p className="text-sm text-gray-500">Nenhum diagnóstico registrado ainda. Ele aparece aqui quando um registro assinado traz diagnóstico ou CID.</p>
          ) : (
            <ul className="space-y-2 text-sm">
              {diagnoses.map((n) => (
                <li key={n.id} className="rounded border border-gray-100 p-2">
                  <div className="flex flex-wrap items-baseline gap-2">
                    {n.cid && <span className="rounded bg-sky-50 px-1.5 py-0.5 font-mono text-xs text-sky-800">{n.cid}</span>}
                    <span className="whitespace-pre-line font-medium">{n.diagnosis}</span>
                  </div>
                  <p className="text-xs text-gray-500">{n.professional.name} · {n.professional.specialty.name} · em {fmtDay(n.date)}{n.confidential && " · sigiloso"}</p>
                </li>
              ))}
            </ul>
          )}
          {hiddenCount > 0 && (
            <p className="mt-2 text-xs text-gray-500">{hiddenCount} registro(s) de psicologia sigiloso(s) não exibido(s) para o seu conselho.</p>
          )}
        </div>
        <div className="card">
          <h2 className="h2">Sem evolução ({pending.length})</h2>
          {pending.length === 0 ? (
            <p className="text-sm text-gray-500">Todos os seus atendimentos com este paciente têm registro.</p>
          ) : (
            <ul className="space-y-1 text-sm">
              {pending.slice(0, 8).map((a) => (
                <li key={a.id} className="flex items-center justify-between gap-2">
                  <span>{fmtDateTime(a.startsAt)} <span className="text-xs text-gray-500">{a.service.name}</span></span>
                  <Link className="btn-ghost" href={`/pacientes/${patient.id}/prontuario?atendimento=${a.id}#novo`}>Registrar</Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div className="card" id="novo">
        <h2 className="h2">{editing ? `Editar rascunho de ${fmtDay(editing.date)}` : "Novo registro"}</h2>
        <NoteForm
          key={editing?.id ?? preAppt ?? "novo"}
          patientId={patient.id}
          today={today}
          appointments={formAppts}
          initial={initial}
          confidential={isConfidential(viewer.council)}
        />
        {editing && <Link className="mt-2 inline-block text-xs text-gray-500 hover:underline" href={`/pacientes/${patient.id}/prontuario`}>Cancelar edição</Link>}
      </div>

      <div className="card">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h2 className="h2 mb-0">Histórico de atendimentos ({shown.length})</h2>
          {authors.length > 1 && (
            <div className="flex flex-wrap gap-1 text-xs">
              <Link className={`btn-ghost ${!proFilter ? "bg-gray-100" : ""}`} href={`/pacientes/${patient.id}/prontuario`}>Todos</Link>
              {authors.map(([pid, name]) => (
                <Link key={pid} className={`btn-ghost ${proFilter === pid ? "bg-gray-100" : ""}`} href={`/pacientes/${patient.id}/prontuario?profissional=${pid}`}>{name}</Link>
              ))}
            </div>
          )}
        </div>
        {shown.length === 0 ? (
          <p className="text-sm text-gray-500">Nenhum registro ainda.</p>
        ) : (
          <ol className="space-y-3">
            {shown.map((n) => (
              <li key={n.id} id={`r-${n.id}`} className="rounded-md border-l-4 bg-white p-3 shadow-sm" style={{ borderColor: n.professional.color }}>
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <strong>{fmtDay(n.date)}</strong>
                  <span className="rounded bg-gray-100 px-1.5 py-0.5 text-xs">{KIND_LABEL[n.kind]}</span>
                  <span className="text-gray-600">{n.professional.name} · {n.professional.specialty.name}</span>
                  {n.appointment && <span className="text-xs text-gray-500">{n.appointment.service.name} · <StatusBadge status={n.appointment.status} /></span>}
                  {n.confidential && <span className="rounded bg-violet-50 px-1.5 py-0.5 text-[11px] text-violet-800">sigiloso</span>}
                  {!n.signedAt && <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[11px] text-amber-800">rascunho</span>}
                </div>
                <p className="mt-2 whitespace-pre-line text-sm">{n.content}</p>
                {(n.diagnosis || n.cid) && (
                  <p className="mt-2 text-sm">
                    <span className="text-xs font-medium text-gray-500">Diagnóstico: </span>
                    {n.cid && <span className="mr-1 rounded bg-sky-50 px-1 font-mono text-xs text-sky-800">{n.cid}</span>}
                    <span className="whitespace-pre-line">{n.diagnosis}</span>
                  </p>
                )}
                {n.plan && (
                  <p className="mt-1 text-sm"><span className="text-xs font-medium text-gray-500">Conduta: </span><span className="whitespace-pre-line">{n.plan}</span></p>
                )}
                {n.addenda.map((ad) => (
                  <div key={ad.id} className="mt-2 rounded bg-gray-50 p-2 text-sm">
                    <span className="text-xs font-medium text-gray-500">Adendo de {ad.author.name} em {fmtDateTime(ad.createdAt)}: </span>
                    <span className="whitespace-pre-line">{ad.text}</span>
                  </div>
                ))}
                <p className="mt-2 text-[11px] text-gray-400">
                  {n.signedAt ? `Assinado em ${fmtDateTime(n.signedAt)}` : `Rascunho salvo em ${fmtDateTime(n.updatedAt)}`}
                </p>
                {canEditNote(viewer, n) && (
                  <div className="mt-2 flex flex-wrap gap-1">
                    <Link className="btn-ghost" href={`/pacientes/${patient.id}/prontuario?editar=${n.id}#novo`}>Editar</Link>
                    <form action={signClinicalNote}>
                      <input type="hidden" name="id" value={n.id} />
                      <ConfirmButton className="btn-ghost" message="Assinar este registro? Depois ele não pode ser alterado.">Assinar</ConfirmButton>
                    </form>
                    <form action={discardClinicalDraft}>
                      <input type="hidden" name="id" value={n.id} />
                      <ConfirmButton className="btn-ghost text-red-700" message="Descartar este rascunho?">Descartar</ConfirmButton>
                    </form>
                  </div>
                )}
                {canAddendum(viewer, n) && (
                  <details className="mt-2 text-sm">
                    <summary className="cursor-pointer text-xs text-gray-500">Adicionar adendo (correção ou complemento)</summary>
                    <form action={addClinicalAddendum} className="mt-1 flex flex-col gap-1">
                      <input type="hidden" name="id" value={n.id} />
                      <textarea className="input min-h-16" name="text" required minLength={3} />
                      <button className="btn-ghost self-start">Salvar adendo</button>
                    </form>
                  </details>
                )}
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}
