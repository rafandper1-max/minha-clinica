"use client";
import { useActionState, useState } from "react";
import { keepValues } from "@/lib/keep-form";
import { saveRecordingConsent } from "../../actions/recording";

/** Registro do termo de gravação assinado em papel (ou da recusa). */
export function RecordingConsentForm({ patientId, today, signer, minor }: { patientId: string; today: string; signer: string; minor: boolean }) {
  const [state, action, pending] = useActionState(saveRecordingConsent, null);
  const [granted, setGranted] = useState(true);
  return (
    <form onSubmit={keepValues(action)} className="mt-3 space-y-3 text-sm">
      <input type="hidden" name="patientId" value={patientId} />
      <div className="flex flex-wrap gap-4">
        <label className="flex items-center gap-2"><input type="radio" name="granted" value="sim" checked={granted} onChange={() => setGranted(true)} /> Autorizou</label>
        <label className="flex items-center gap-2"><input type="radio" name="granted" value="nao" checked={!granted} onChange={() => setGranted(false)} /> Recusou</label>
      </div>
      {granted && (
        <fieldset className="flex flex-wrap gap-4">
          <legend className="label">Áreas marcadas no termo</legend>
          <label className="flex items-center gap-2"><input type="checkbox" name="fono" value="1" /> Fonoaudiologia</label>
          <label className="flex items-center gap-2"><input type="checkbox" name="psico" value="1" /> Psicologia</label>
        </fieldset>
      )}
      <div className="grid gap-3 md:grid-cols-3">
        <div>
          <label className="label" htmlFor="signerName">{granted ? "Quem assinou" : "Quem recusou"}</label>
          <input className="input" id="signerName" name="signerName" defaultValue={signer} required minLength={3} />
        </div>
        <div>
          <label className="label" htmlFor="signerRole">Vínculo</label>
          <select className="input" id="signerRole" name="signerRole" defaultValue={minor ? "RESPONSAVEL" : "PACIENTE"}>
            <option value="PACIENTE">Paciente</option>
            <option value="RESPONSAVEL">Responsável legal</option>
          </select>
        </div>
        <div>
          <label className="label" htmlFor="signedOn">Data</label>
          <input className="input" id="signedOn" name="signedOn" type="date" max={today} defaultValue={today} required />
        </div>
      </div>
      {granted && <label className="flex items-center gap-2"><input type="checkbox" name="filed" value="1" /> O termo assinado está arquivado na clínica</label>}
      <div className="flex items-center gap-3">
        <button className="btn" disabled={pending}>{pending ? "Salvando…" : "Registrar"}</button>
        {state && <span className={state.ok ? "text-green-700" : "text-red-700"}>{state.message}</span>}
      </div>
    </form>
  );
}
