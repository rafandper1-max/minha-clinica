import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { patientScope, requireUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import {
  canAddendum, canEditNote, canSeeDiagnosis, canSeeNote, canWriteClinical, clinicalViewer, currentDiagnoses, isConfidential, KIND_LABEL, needsNote, sharedWhere,
} from "@/lib/clinical";
import { fmtDateTime, fmtDay, fmtTime, todaySP } from "@/lib/format";
import { spDateOf } from "@/lib/calendar";
import { ConfirmButton } from "@/components/confirm-button";
import { StatusBadge } from "@/components/status";
import { addClinicalAddendum, discardClinicalDraft, signClinicalNote } from "../../../actions/clinical";
import { NoteForm, type NoteFormInitial } from "./note-form";
import { ExamForm, type ExamInitial } from "./exam-form";
import { Recorder } from "./recorder";
import { areaEnabled, areaLabel, consentAllows, signBlock } from "@/lib/recording/policy";
import { getRecordingSettings } from "@/lib/recording/settings";
import { latestConsent, purgeOldTranscripts } from "@/lib/recording/service";

export const metadata = { title: "Prontuário" };

function age(birth: Date | null, today: string): string | null {
  if (!birth) return null;
  const b = birth.toISOString().slice(0, 10);
  let years = Number(today.slice(0, 4)) - Number(b.slice(0, 4));
  if (today.slice(5) < b.slice(5)) years--;
  return years >= 0 ? `${years} ano${years === 1 ? "" : "s"}` : null;
}

type Search = { atendimento?: string; editar?: string; exame?: string; salvo?: string; profissional?: string; ver?: string };

export default async function Prontuario({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Search> }) {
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
          O prontuário (anotações dos atendimentos, diagnósticos e exames) é restrito aos profissionais de saúde e ao proprietário. Para ler e escrever,
          seu usuário precisa estar ligado a um cadastro de profissional ativo em Configurações › Profissionais.
        </p>
      </div>
    );
  }
  await audit(user.id, "visualizar_prontuario", "Patient", patient.id);
  const writer = canWriteClinical(viewer);
  const proId = viewer.professionalId;

  const [notes, exams, appts] = await Promise.all([
    db.clinicalNote.findMany({
      where: { patientId: patient.id },
      include: {
        professional: { include: { specialty: true } },
        addenda: { include: { author: { select: { name: true } } }, orderBy: { createdAt: "asc" } },
      },
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    }),
    db.exam.findMany({
      where: { patientId: patient.id, ...sharedWhere(viewer) },
      include: { professional: { select: { name: true } }, author: { select: { name: true } } },
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    }),
    db.appointment.findMany({
      where: { patientId: patient.id },
      include: { professional: { include: { specialty: true } }, service: true, room: true },
      orderBy: { startsAt: "desc" },
    }),
  ]);
  // Registros visíveis para quem está lendo; os demais só contam como "sigiloso"
  const visible = notes.filter((n) => canSeeNote(viewer, n));
  const noteByAppt = new Map(notes.filter((n) => n.appointmentId).map((n) => [n.appointmentId!, n]));
  const hiddenCount = notes.filter((n) => n.signedAt && !canSeeNote(viewer, n)).length;

  // Diagnósticos são compartilhados com todos os profissionais, inclusive os da psicologia
  const diagnoses = currentDiagnoses(notes.filter((n) => canSeeDiagnosis(viewer, n)));
  const now = new Date();
  const done = appts.filter((a) => a.status === "REALIZADO");
  const next = appts.filter((a) => a.startsAt >= now && ["AGENDADO", "CONFIRMADO"].includes(a.status)).at(-1);
  const pending = proId ? appts.filter((a) => a.professionalId === proId && !noteByAppt.has(a.id) && needsNote(a) && spDateOf(a.startsAt) <= today) : [];

  // Linha do tempo: todos os atendimentos (passados) + registros avulsos, do mais recente ao mais antigo
  type Item =
    | { kind: "appt"; at: Date; appt: (typeof appts)[number]; note?: (typeof notes)[number] }
    | { kind: "note"; at: Date; note: (typeof notes)[number] };
  const proFilter = sp.profissional;
  const items: Item[] = [
    ...appts.filter((a) => a.startsAt <= now || noteByAppt.has(a.id)).map((a) => ({ kind: "appt" as const, at: a.startsAt, appt: a, note: noteByAppt.get(a.id) })),
    ...visible.filter((n) => !n.appointmentId).map((n) => ({ kind: "note" as const, at: new Date(n.date.getTime() + 15 * 3600 * 1000), note: n })),
  ]
    .filter((i) => !proFilter || (i.kind === "appt" ? i.appt.professionalId : i.note.professionalId) === proFilter)
    .filter((i) => sp.ver !== "registros" || (i.note && canSeeNote(viewer, i.note)))
    .sort((a, b) => b.at.getTime() - a.at.getTime());
  const pros = [...new Map(appts.map((a) => [a.professionalId, a.professional.name])).entries()];
  const base = `/pacientes/${patient.id}/prontuario`;
  const q = (extra: Record<string, string | undefined>) => {
    const u = new URLSearchParams(Object.entries({ profissional: proFilter, ver: sp.ver, ...extra }).filter(([, v]) => v) as [string, string][]);
    return u.size ? `${base}?${u}` : base;
  };

  const editing = sp.editar ? visible.find((n) => n.id === sp.editar && canEditNote(viewer, n)) : undefined;
  const ownLastDiag = diagnoses.find((n) => n.professionalId === proId);
  const preAppt = sp.atendimento && pending.some((a) => a.id === sp.atendimento) ? sp.atendimento : undefined;
  const formAppts = pending.map((a) => ({ id: a.id, date: spDateOf(a.startsAt), label: `${fmtDateTime(a.startsAt)} · ${a.service.name}` }));
  const editingAppt = editing?.appointmentId ? appts.find((a) => a.id === editing.appointmentId) : undefined;
  if (editingAppt && !formAppts.some((a) => a.id === editingAppt.id)) {
    formAppts.unshift({ id: editingAppt.id, date: spDateOf(editingAppt.startsAt), label: `${fmtDateTime(editingAppt.startsAt)} · ${editingAppt.service.name}` });
  }
  const initial: NoteFormInitial = editing
    ? {
        id: editing.id, appointmentId: editing.appointmentId ?? undefined, date: editing.date.toISOString().slice(0, 10), kind: editing.kind,
        content: editing.content, diagnosis: editing.diagnosis ?? "", cid: editing.cid ?? "", plan: editing.plan ?? "",
      }
    : {
        appointmentId: preAppt ?? (formAppts[0]?.date === today ? formAppts[0].id : undefined),
        date: today,
        kind: visible.some((n) => n.professionalId === proId) ? "EVOLUCAO" : "AVALIACAO",
        diagnosis: ownLastDiag?.diagnosis ?? "",
        cid: ownLastDiag?.cid ?? "",
      };
  const editingExam = sp.exame ? exams.find((e) => e.id === sp.exame && e.authorId === user.id) : undefined;
  const examInitial: ExamInitial = editingExam
    ? {
        id: editingExam.id, date: editingExam.date.toISOString().slice(0, 10), type: editingExam.type, result: editingExam.result,
        conclusion: editingExam.conclusion ?? "", fileUrl: editingExam.fileUrl ?? "", external: editingExam.external,
      }
    : { date: today };
  // Gravação: só atendimentos de hoje do próprio profissional, sem registro assinado
  const recCfg = await getRecordingSettings();
  const council = viewer.council;
  const canRecord = writer && !!council && areaEnabled(recCfg, council);
  await purgeOldTranscripts();
  const recordable = canRecord
    ? appts.filter((a) => a.professionalId === proId && spDateOf(a.startsAt) === today && !["CANCELADO", "FALTOU", "REAGENDADO"].includes(a.status) && !noteByAppt.get(a.id)?.signedAt)
    : [];
  const [consent, recordings] = recordable.length
    ? await Promise.all([
        latestConsent(patient.id),
        db.sessionRecording.findMany({ where: { appointmentId: { in: recordable.map((a) => a.id) } }, include: { _count: { select: { segments: true } } } }),
      ])
    : [null, []];
  const recByAppt = new Map(recordings.map((r) => [r.appointmentId, r]));
  const consented = !!council && consentAllows(consent, council);
  // Texto da sessão, só para o autor enquanto o rascunho não é assinado
  const transcript = editing?.aiAssisted
    ? await db.recordingSegment.findMany({ where: { recording: { noteId: editing.id, authorId: user.id } }, orderBy: { seq: "asc" }, select: { id: true, text: true } })
    : [];
  const showNoteForm = writer && (!!editing || !!preAppt || pending.length > 0);

  const NoteBody = ({ n }: { n: (typeof notes)[number] }) => (
    <div className="mt-2 rounded bg-gray-50 p-2" id={`r-${n.id}`}>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="rounded bg-white px-1.5 py-0.5 font-medium">{KIND_LABEL[n.kind]}</span>
        {n.confidential && <span className="rounded bg-violet-50 px-1.5 py-0.5 text-violet-800">sigiloso</span>}
        {!n.signedAt && <span className="rounded bg-amber-50 px-1.5 py-0.5 text-amber-800">rascunho</span>}
        {n.aiAssisted && <span className="rounded bg-sky-50 px-1.5 py-0.5 text-sky-800">{n.signedAt ? "redigido com IA e revisado" : "redigido com IA: revise"}</span>}
        <span className="text-gray-400">{n.signedAt ? `assinado por ${n.professional.name} em ${fmtDateTime(n.signedAt)}` : `rascunho salvo em ${fmtDateTime(n.updatedAt)}`}</span>
      </div>
      <p className="mt-1 whitespace-pre-line text-sm">{n.content}</p>
      {(n.diagnosis || n.cid) && (
        <p className="mt-1 text-sm">
          <span className="text-xs font-medium text-gray-500">Diagnóstico: </span>
          {n.cid && <span className="mr-1 rounded bg-sky-50 px-1 font-mono text-xs text-sky-800">{n.cid}</span>}
          <span className="whitespace-pre-line">{n.diagnosis}</span>
        </p>
      )}
      {n.plan && <p className="mt-1 text-sm"><span className="text-xs font-medium text-gray-500">Conduta: </span><span className="whitespace-pre-line">{n.plan}</span></p>}
      {n.addenda.map((ad) => (
        <div key={ad.id} className="mt-1 border-l-2 border-gray-300 pl-2 text-sm">
          <span className="text-xs font-medium text-gray-500">Adendo de {ad.author.name} em {fmtDateTime(ad.createdAt)}: </span>
          <span className="whitespace-pre-line">{ad.text}</span>
        </div>
      ))}
      {canEditNote(viewer, n) && (
        <div className="mt-2 flex flex-wrap gap-1">
          <Link className="btn-ghost" href={`${base}?editar=${n.id}#novo`}>Editar</Link>
          {!signBlock(n.content) && (
            <form action={signClinicalNote}>
              <input type="hidden" name="id" value={n.id} />
              <ConfirmButton className="btn-ghost" message="Assinar este registro? Depois ele não pode ser alterado.">Assinar</ConfirmButton>
            </form>
          )}
          <form action={discardClinicalDraft}>
            <input type="hidden" name="id" value={n.id} />
            <ConfirmButton className="btn-ghost text-red-700" message="Descartar este rascunho?">Descartar</ConfirmButton>
          </form>
        </div>
      )}
      {canAddendum(viewer, n) && (
        <details className="mt-1 text-sm">
          <summary className="cursor-pointer text-xs text-gray-500">Adicionar adendo (correção ou complemento)</summary>
          <form action={addClinicalAddendum} className="mt-1 flex flex-col gap-1">
            <input type="hidden" name="id" value={n.id} />
            <textarea className="input min-h-16" name="text" required minLength={3} />
            <button className="btn-ghost self-start">Salvar adendo</button>
          </form>
        </details>
      )}
    </div>
  );

  return (
    <div className="space-y-4">
      <Link href={`/pacientes/${patient.id}`} className="text-sm text-gray-500 hover:underline">← Ficha de {patient.name}</Link>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h1 className="h1 mb-1">Prontuário · {patient.name}</h1>
          <p className="text-sm text-gray-500">
            {patient.birthDate && <>{age(patient.birthDate, today)} (nasc. {fmtDay(patient.birthDate)}) · </>}
            {done.length} atendimento(s) realizado(s)
            {done.length > 0 && <> · desde {fmtDay(new Date(spDateOf(done.at(-1)!.startsAt)))} · último {fmtDay(new Date(spDateOf(done[0].startsAt)))}</>}
            {next && <> · próximo {fmtDateTime(next.startsAt)} com {next.professional.name}</>}
          </p>
        </div>
        <div className="flex gap-2 text-sm">
          <a className="btn-ghost px-3 py-1.5" href="#historico">Atendimentos</a>
          <a className="btn-ghost px-3 py-1.5" href="#exames">Exames ({exams.length})</a>
        </div>
      </div>
      {!writer && <p className="rounded bg-sky-50 p-2 text-sm text-sky-900">Você está vendo como <strong>proprietário</strong>: leitura de todos os registros assinados. Para escrever, ligue seu usuário a um cadastro de profissional.</p>}
      {patient.alerts && (
        <div className="rounded-md border-l-4 p-3 text-sm" style={{ borderColor: "var(--cor-destaque2)", background: "#fff7ed" }}>
          <strong>Importante:</strong> {patient.alerts}
        </div>
      )}
      {sp.salvo && (
        <p className="rounded bg-lime-50 p-2 text-sm text-lime-800">
          {sp.salvo === "assinado" ? "Registro assinado e incluído no histórico." : sp.salvo === "exame" ? "Exame salvo no histórico." : "Rascunho salvo. Só você vê até assinar."}
        </p>
      )}

      <div className="grid gap-4 md:grid-cols-3">
        <div className={`card ${writer ? "md:col-span-2" : "md:col-span-3"}`} id="diagnostico">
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
          {hiddenCount > 0 && <p className="mt-2 text-xs text-gray-500">As anotações de {hiddenCount} sessão(ões) de psicologia são sigilosas; o diagnóstico delas aparece acima.</p>}
        </div>
        {writer && (
          <div className="card">
            <h2 className="h2">Seus atendimentos sem anotação ({pending.length})</h2>
            {pending.length === 0 ? (
              <p className="text-sm text-gray-500">Todos os seus atendimentos com este paciente têm registro.</p>
            ) : (
              <ul className="space-y-1 text-sm">
                {pending.slice(0, 8).map((a) => (
                  <li key={a.id} className="flex items-center justify-between gap-2">
                    <span>{fmtDateTime(a.startsAt)} <span className="text-xs text-gray-500">{a.service.name}</span></span>
                    <Link className="btn-ghost" href={`${base}?atendimento=${a.id}#novo`}>Registrar</Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      {recordable.length > 0 && !consented && (
        <p className="card text-sm text-gray-600">
          Para gravar a sessão de hoje, registre o termo de gravação para {areaLabel(council!)} na{" "}
          <Link className="underline" href={`/pacientes/${patient.id}#gravacao`}>ficha do paciente</Link>.
        </p>
      )}
      {consented && recordable.filter((a) => recByAppt.get(a.id)?.status !== "RASCUNHO").map((a) => {
        const r = recByAppt.get(a.id);
        const openRec = r && ["GRAVANDO", "FALHOU", "GERANDO"].includes(r.status) && r._count.segments > 0 ? r : null;
        return (
          <Recorder key={a.id} appointmentId={a.id} label={`${fmtDateTime(a.startsAt)} · ${a.service.name}`} test={recCfg.mode === "teste"}
            resumeId={openRec?.id ?? null} resumeCount={openRec?._count.segments ?? 0} failed={openRec?.error ?? null} />
        );
      })}

      {writer && (
        <details className="card" id="novo" open={showNoteForm}>
          <summary className="h2 mb-0 cursor-pointer">{editing ? `Editar rascunho de ${fmtDay(editing.date)}` : "Novo registro (anotações do atendimento, diagnóstico e conduta)"}</summary>
          <div className="mt-3">
            {transcript.length > 0 && (
              <details className="mb-3 rounded border border-gray-200 p-2 text-sm">
                <summary className="cursor-pointer text-gray-700">Transcrição da sessão, para conferir (é apagada quando você assina)</summary>
                <div className="mt-2 max-h-80 space-y-2 overflow-y-auto whitespace-pre-line">{transcript.map((t) => <p key={t.id}>{t.text}</p>)}</div>
              </details>
            )}
            <NoteForm
              key={editing?.id ?? preAppt ?? "novo"}
              patientId={patient.id}
              today={today}
              appointments={formAppts}
              initial={initial}
              confidential={!!viewer.council && isConfidential(viewer.council)}
            />
            {editing && <Link className="mt-2 inline-block text-xs text-gray-500 hover:underline" href={base}>Cancelar edição</Link>}
          </div>
        </details>
      )}

      <div className="card" id="exames">
        <h2 className="h2">Histórico de exames ({exams.length})</h2>
        {exams.length === 0 ? (
          <p className="text-sm text-gray-500">Nenhum exame lançado.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="table">
              <thead><tr><th>Data</th><th>Exame</th><th>Resultado / achados</th><th>Conclusão</th><th>Por</th><th></th></tr></thead>
              <tbody>
                {exams.map((e) => (
                  <tr key={e.id} id={`e-${e.id}`}>
                    <td className="whitespace-nowrap">{fmtDay(e.date)}</td>
                    <td className="font-medium">
                      {e.type}
                      {e.external && <span className="block text-[11px] font-normal text-gray-500">externo</span>}
                      {e.confidential && <span className="block text-[11px] font-normal text-violet-700">sigiloso</span>}
                    </td>
                    <td className="max-w-md whitespace-pre-line">{e.result}</td>
                    <td className="max-w-xs whitespace-pre-line">{e.conclusion ?? "—"}</td>
                    <td className="text-xs text-gray-500">{e.professional?.name ?? (e.external ? `lançado por ${e.author.name}` : e.author.name)}</td>
                    <td className="whitespace-nowrap">
                      {e.fileUrl && <a className="btn-ghost" href={e.fileUrl} target="_blank" rel="noopener noreferrer">Laudo</a>}
                      {e.authorId === user.id && <Link className="btn-ghost" href={`${base}?exame=${e.id}#novo-exame`}>Corrigir</Link>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <details className="mt-3" id="novo-exame" open={!!editingExam}>
          <summary className="cursor-pointer text-sm font-medium" style={{ color: "var(--cor-primaria)" }}>{editingExam ? `Corrigir ${editingExam.type}` : "+ Lançar exame"}</summary>
          <div className="mt-2"><ExamForm key={editingExam?.id ?? "novo"} patientId={patient.id} today={today} initial={examInitial} /></div>
        </details>
      </div>

      <div className="card" id="historico">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h2 className="h2 mb-0">Histórico de todos os atendimentos ({items.length})</h2>
          <div className="flex flex-wrap gap-1 text-xs">
            <Link className={`btn-ghost ${sp.ver !== "registros" ? "bg-gray-100" : ""}`} href={q({ ver: undefined })}>Todos</Link>
            <Link className={`btn-ghost ${sp.ver === "registros" ? "bg-gray-100" : ""}`} href={q({ ver: "registros" })}>Só com anotações</Link>
            {pros.length > 1 && <span className="mx-1 text-gray-300">|</span>}
            {pros.length > 1 && <Link className={`btn-ghost ${!proFilter ? "bg-gray-100" : ""}`} href={q({ profissional: undefined })}>Todos os profissionais</Link>}
            {pros.length > 1 && pros.map(([pid, name]) => (
              <Link key={pid} className={`btn-ghost ${proFilter === pid ? "bg-gray-100" : ""}`} href={q({ profissional: pid })}>{name}</Link>
            ))}
          </div>
        </div>
        {items.length === 0 ? (
          <p className="text-sm text-gray-500">Nenhum atendimento ainda.</p>
        ) : (
          <ol className="space-y-3">
            {items.map((i) => {
              if (i.kind === "note") {
                const n = i.note;
                return (
                  <li key={`n-${n.id}`} className="rounded-md border-l-4 bg-white p-3 shadow-sm" style={{ borderColor: n.professional.color }}>
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      <strong>{fmtDay(n.date)}</strong>
                      <span className="text-gray-600">{n.professional.name} · {n.professional.specialty.name}</span>
                      <span className="text-xs text-gray-500">registro avulso</span>
                    </div>
                    <NoteBody n={n} />
                  </li>
                );
              }
              const a = i.appt;
              const n = i.note;
              const seen = n && canSeeNote(viewer, n);
              const mine = proId && a.professionalId === proId;
              return (
                <li key={a.id} className="rounded-md border-l-4 bg-white p-3 shadow-sm" style={{ borderColor: a.professional.color }}>
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <strong>{fmtDay(new Date(spDateOf(a.startsAt)))} {fmtTime(a.startsAt)}</strong>
                    <span>{a.service.name}</span>
                    <span className="text-gray-600">{a.professional.name} · {a.professional.specialty.name}</span>
                    <StatusBadge status={a.status} />
                    <span className="text-xs text-gray-400">
                      {a.room.name}
                      {a.arrivedAt && <> · chegou {fmtTime(a.arrivedAt)}</>}
                      {a.startedAt && <> · iniciou {fmtTime(a.startedAt)}</>}
                      {a.finishedAt && <> · terminou {fmtTime(a.finishedAt)}</>}
                    </span>
                  </div>
                  {a.notes && <p className="mt-1 text-xs text-gray-600"><span className="font-medium">Observação da agenda:</span> {a.notes}</p>}
                  {seen ? (
                    <NoteBody n={n} />
                  ) : n && n.signedAt ? (
                    <div className="mt-2 rounded bg-violet-50 p-2 text-sm">
                      <p className="text-xs text-violet-800">{KIND_LABEL[n.kind]} de psicologia: anotações da sessão sigilosas.</p>
                      {(n.diagnosis || n.cid) && (
                        <p className="mt-1">
                          <span className="text-xs font-medium text-gray-500">Diagnóstico: </span>
                          {n.cid && <span className="mr-1 rounded bg-sky-50 px-1 font-mono text-xs text-sky-800">{n.cid}</span>}
                          <span className="whitespace-pre-line">{n.diagnosis}</span>
                        </p>
                      )}
                    </div>
                  ) : mine && needsNote(a) ? (
                    <Link className="btn-ghost mt-2 inline-block border-amber-500 text-amber-800" href={`${base}?atendimento=${a.id}#novo`}>Registrar anotações deste atendimento</Link>
                  ) : needsNote(a) ? (
                    <p className="mt-1 text-xs text-gray-400">Sem anotação registrada.</p>
                  ) : null}
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </div>
  );
}
