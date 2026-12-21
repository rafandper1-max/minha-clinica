"use client";
import { keepValues } from "@/lib/keep-form";
import { useActionState, useState } from "react";
import { saveClinicalNote } from "../../../actions/clinical";
import { KIND_LABEL } from "@/lib/clinical";

export type NoteFormInitial = {
  id?: string;
  appointmentId?: string;
  date: string;
  kind: keyof typeof KIND_LABEL;
  content?: string;
  diagnosis?: string;
  cid?: string;
  plan?: string;
};

/** Formulário do registro clínico: evolução, diagnóstico (com CID) e conduta. */
export function NoteForm({
  patientId,
  today,
  appointments,
  initial,
  confidential,
}: {
  patientId: string;
  today: string;
  appointments: { id: string; label: string; date: string }[];
  initial: NoteFormInitial;
  confidential: boolean;
}) {
  const [state, action, pending] = useActionState(saveClinicalNote, null);
  const [appt, setAppt] = useState(initial.appointmentId ?? "");
  const chosen = appointments.find((a) => a.id === appt);
  return (
    <form onSubmit={keepValues(action)} className="space-y-3">
      <input type="hidden" name="patientId" value={patientId} />
      {initial.id && <input type="hidden" name="id" value={initial.id} />}
      <div className="grid gap-3 md:grid-cols-3">
        <div className="md:col-span-2">
          <label className="label" htmlFor="appointmentId">Atendimento</label>
          <select className="input" id="appointmentId" name="appointmentId" value={appt} onChange={(e) => setAppt(e.target.value)}>
            <option value="">Sem atendimento da agenda (registro avulso)</option>
            {appointments.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="date">Data</label>
          {chosen ? (
            <input className="input bg-gray-50" id="date" value={chosen.date.split("-").reverse().join("/")} readOnly />
          ) : (
            <input className="input" id="date" name="date" type="date" max={today} defaultValue={initial.date} required />
          )}
          {chosen && <input type="hidden" name="date" value={chosen.date} />}
        </div>
      </div>
      <div>
        <span className="label">Tipo de registro</span>
        <div className="flex flex-wrap gap-3 text-sm">
          {(Object.keys(KIND_LABEL) as (keyof typeof KIND_LABEL)[]).map((k) => (
            <label key={k} className="flex items-center gap-1">
              <input type="radio" name="kind" value={k} defaultChecked={initial.kind === k} /> {KIND_LABEL[k]}
            </label>
          ))}
        </div>
      </div>
      <div>
        <label className="label" htmlFor="content">Anotações do atendimento / evolução: o que foi feito e observado *</label>
        <textarea className="input min-h-36" id="content" name="content" defaultValue={initial.content} required />
      </div>
      <div className="grid gap-3 md:grid-cols-4">
        <div className="md:col-span-3">
          <label className="label" htmlFor="diagnosis">Diagnóstico / hipótese diagnóstica</label>
          <textarea className="input min-h-16" id="diagnosis" name="diagnosis" defaultValue={initial.diagnosis} placeholder="Deixe como está se não mudou" />
        </div>
        <div>
          <label className="label" htmlFor="cid">CID</label>
          <input className="input" id="cid" name="cid" defaultValue={initial.cid} placeholder="ex.: F80.1" />
        </div>
      </div>
      <div>
        <label className="label" htmlFor="plan">Conduta, orientações e próximos passos</label>
        <textarea className="input min-h-16" id="plan" name="plan" defaultValue={initial.plan} />
      </div>
      <p className="text-xs text-gray-500">
        Rascunho: só você vê e pode alterar. Assinado: entra no histórico do paciente e não pode mais ser alterado (correções por adendo).
        {confidential ? " As anotações e a conduta de psicologia são sigilosas (só psicólogos e o proprietário leem); o diagnóstico/CID fica visível para os profissionais do paciente." : " Os profissionais que atendem o paciente leem os registros assinados; diagnóstico e exames ficam disponíveis para todos eles."}
      </p>
      {state && !state.ok && <p className="rounded bg-red-50 p-2 text-sm text-red-700">{state.message}</p>}
      <div className="flex flex-wrap gap-2">
        <button className="btn-ghost px-3 py-1.5 text-sm" disabled={pending}>Salvar rascunho</button>
        <button
          className="btn"
          name="sign"
          value="1"
          disabled={pending}
          onClick={(e) => { if (!window.confirm("Assinar este registro? Depois de assinado ele não pode ser alterado, só complementado por adendo.")) e.preventDefault(); }}
        >
          Salvar e assinar
        </button>
      </div>
    </form>
  );
}
