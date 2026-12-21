import Link from "next/link";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { canWriteClinical, clinicalViewer, currentDiagnoses, needsNote, sharedWhere } from "@/lib/clinical";
import { fmtDateTime, fmtDay, todaySP } from "@/lib/format";
import { spDateOf } from "@/lib/calendar";

export const metadata = { title: "Meus pacientes" };

/** Painel do profissional: seus pacientes, último e próximo atendimento, diagnóstico atual e evoluções pendentes. */
export default async function MeusPacientes({ searchParams }: { searchParams: Promise<{ q?: string; inativos?: string }> }) {
  const user = await requireUser("patients:read");
  const viewer = clinicalViewer(user);
  const { q, inativos } = await searchParams;
  if (!canWriteClinical(viewer)) {
    return (
      <div className="space-y-4">
        <h1 className="h1">Meus pacientes</h1>
        <p className="card text-sm text-gray-600">Esta tela é dos profissionais de saúde. Ligue seu usuário a um cadastro de profissional em Configurações › Profissionais.</p>
      </div>
    );
  }
  const today = todaySP();
  const now = new Date();
  const term = q?.trim();
  const patients = await db.patient.findMany({
    where: {
      careTeam: { some: { professionalId: viewer.professionalId } },
      ...(inativos ? {} : { active: true }),
      ...(term ? { name: { contains: term, mode: "insensitive" as const } } : {}),
    },
    select: { id: true, name: true, birthDate: true, alerts: true, active: true },
    orderBy: { name: "asc" },
    take: 500,
  });
  const ids = patients.map((p) => p.id);
  const [appts, notes] = await Promise.all([
    db.appointment.findMany({
      where: { patientId: { in: ids }, professionalId: viewer.professionalId },
      select: { id: true, patientId: true, startsAt: true, status: true, startedAt: true, service: { select: { name: true } }, clinicalNote: { select: { id: true } } },
      orderBy: { startsAt: "desc" },
    }),
    db.clinicalNote.findMany({
      where: { patientId: { in: ids }, ...sharedWhere(viewer) },
      select: { id: true, patientId: true, professionalId: true, date: true, createdAt: true, diagnosis: true, cid: true, signedAt: true, professional: { select: { name: true } } },
    }),
  ]);

  const rows = patients.map((p) => {
    const mine = appts.filter((a) => a.patientId === p.id);
    const done = mine.filter((a) => a.status === "REALIZADO");
    const next = mine.filter((a) => a.startsAt >= now && ["AGENDADO", "CONFIRMADO"].includes(a.status)).at(-1);
    const pending = mine.filter((a) => !a.clinicalNote && needsNote(a) && spDateOf(a.startsAt) <= today);
    const diags = currentDiagnoses(notes.filter((n) => n.patientId === p.id));
    const diag = diags.find((d) => d.professionalId === viewer.professionalId) ?? diags[0];
    const drafts = notes.filter((n) => n.patientId === p.id && !n.signedAt && n.professionalId === viewer.professionalId).length;
    return { p, done: done.length, last: done[0], next, pending, diag, otherDiags: diags.length - (diag ? 1 : 0), drafts };
  });
  rows.sort((a, b) => (b.pending.length > 0 ? 1 : 0) - (a.pending.length > 0 ? 1 : 0) || (b.last?.startsAt.getTime() ?? 0) - (a.last?.startsAt.getTime() ?? 0));
  const totalPending = rows.reduce((s, r) => s + r.pending.length, 0);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="h1 mb-1">Meus pacientes</h1>
          <p className="text-sm text-gray-500">{user.professional?.name} · {rows.length} paciente(s){totalPending > 0 && <> · <span className="font-medium text-amber-700">{totalPending} atendimento(s) sem evolução</span></>}</p>
        </div>
        <form className="flex gap-2">
          <input className="input" name="q" defaultValue={q} placeholder="Buscar paciente" />
          <label className="flex items-center gap-1 whitespace-nowrap text-xs text-gray-600"><input type="checkbox" name="inativos" value="1" defaultChecked={!!inativos} /> inativos</label>
          <button className="btn-ghost px-3">Buscar</button>
        </form>
      </div>
      <div className="card overflow-x-auto">
        <table className="table">
          <thead><tr><th>Paciente</th><th>Diagnóstico atual</th><th>Atendimentos</th><th>Último</th><th>Próximo</th><th></th></tr></thead>
          <tbody>
            {rows.map(({ p, done, last, next, pending, diag, otherDiags, drafts }) => (
              <tr key={p.id} className={p.active ? "" : "text-gray-400"}>
                <td>
                  <Link className="font-medium hover:underline" href={`/pacientes/${p.id}/prontuario`}>{p.name}</Link>
                  {p.birthDate && <span className="block text-[11px] text-gray-500">nasc. {fmtDay(p.birthDate)}</span>}
                  {p.alerts && <span className="block text-[11px] text-orange-700" title={p.alerts}>⚠ {p.alerts.slice(0, 60)}{p.alerts.length > 60 && "…"}</span>}
                </td>
                <td className="max-w-xs">
                  {diag ? (
                    <>
                      {diag.cid && <span className="mr-1 rounded bg-sky-50 px-1 font-mono text-xs text-sky-800">{diag.cid}</span>}
                      <span className="line-clamp-2">{diag.diagnosis}</span>
                      <span className="block text-[11px] text-gray-500">{diag.professionalId === viewer.professionalId ? "seu" : diag.professional.name}, {fmtDay(diag.date)}{otherDiags > 0 && ` · +${otherDiags} de outro(s) profissional(is)`}</span>
                    </>
                  ) : <span className="text-xs text-gray-400">sem diagnóstico registrado</span>}
                </td>
                <td>{done}</td>
                <td className="whitespace-nowrap">{last ? <>{fmtDay(new Date(spDateOf(last.startsAt)))}<span className="block text-[11px] text-gray-500">{last.service.name}</span></> : "—"}</td>
                <td className="whitespace-nowrap">{next ? fmtDateTime(next.startsAt) : "—"}</td>
                <td className="whitespace-nowrap">
                  <div className="flex flex-wrap items-center gap-1">
                    {pending.length > 0 ? (
                      <Link className="btn-ghost border-amber-500 text-amber-800" href={`/pacientes/${p.id}/prontuario?atendimento=${pending[0].id}#novo`}>Registrar evolução ({pending.length})</Link>
                    ) : (
                      <Link className="btn-ghost" href={`/pacientes/${p.id}/prontuario`}>Prontuário</Link>
                    )}
                    {drafts > 0 && <span className="text-[11px] text-amber-700">{drafts} rascunho(s)</span>}
                  </div>
                </td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={6} className="py-6 text-center text-gray-500">Nenhum paciente vinculado a você{term && " com esse nome"}.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
