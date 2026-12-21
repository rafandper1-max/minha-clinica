"use client";
import { keepValues } from "@/lib/keep-form";
import { useActionState } from "react";
import { saveExam } from "../../../actions/clinical";
import { EXAM_TYPES } from "@/lib/clinical";

export type ExamInitial = { id?: string; date: string; type?: string; result?: string; conclusion?: string; fileUrl?: string; external?: boolean };

/** Lançamento de exame: tipo, data, resultado/achados, conclusão e link do laudo. */
export function ExamForm({ patientId, today, initial }: { patientId: string; today: string; initial: ExamInitial }) {
  const [state, action, pending] = useActionState(saveExam, null);
  return (
    <form onSubmit={keepValues(action)} className="space-y-3">
      <input type="hidden" name="patientId" value={patientId} />
      {initial.id && <input type="hidden" name="id" value={initial.id} />}
      <div className="grid gap-3 md:grid-cols-3">
        <div className="md:col-span-2">
          <label className="label" htmlFor="ex-type">Exame *</label>
          <input className="input" id="ex-type" name="type" list="exam-types" defaultValue={initial.type} required placeholder="Escolha ou escreva" />
          <datalist id="exam-types">{EXAM_TYPES.map((t) => <option key={t} value={t} />)}</datalist>
        </div>
        <div>
          <label className="label" htmlFor="ex-date">Data *</label>
          <input className="input" id="ex-date" name="date" type="date" max={today} defaultValue={initial.date} required />
        </div>
      </div>
      <div>
        <label className="label" htmlFor="ex-result">Resultado / achados *</label>
        <textarea className="input min-h-24" id="ex-result" name="result" defaultValue={initial.result} required placeholder="Ex.: OD limiares 15-20 dB, OE 40-55 dB em agudos; curva timpanométrica tipo A bilateral" />
      </div>
      <div>
        <label className="label" htmlFor="ex-conclusion">Conclusão</label>
        <textarea className="input min-h-16" id="ex-conclusion" name="conclusion" defaultValue={initial.conclusion} />
      </div>
      <div className="grid gap-3 md:grid-cols-3">
        <div className="md:col-span-2">
          <label className="label" htmlFor="ex-file">Link do laudo/arquivo (opcional)</label>
          <input className="input" id="ex-file" name="fileUrl" type="url" defaultValue={initial.fileUrl} placeholder="https://..." />
        </div>
        <label className="flex items-end gap-2 pb-2 text-sm"><input type="checkbox" name="external" value="1" defaultChecked={initial.external} /> Feito fora da clínica (laudo externo)</label>
      </div>
      {state && !state.ok && <p className="rounded bg-red-50 p-2 text-sm text-red-700">{state.message}</p>}
      <button className="btn" disabled={pending}>{initial.id ? "Salvar correção" : "Lançar exame"}</button>
    </form>
  );
}
