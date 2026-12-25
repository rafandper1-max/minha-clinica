"use client";
import { useActionState, useState } from "react";
import { keepValues } from "@/lib/keep-form";
import type { RecordingMode, RecordingSettings } from "@/lib/recording/policy";
import { saveRecordingConfig } from "../actions/recording";

const MODES: [RecordingMode, string, string][] = [
  ["desligado", "Desligado", "O botão de gravar não aparece."],
  ["teste", "Teste", "Grava e mostra um rascunho de exemplo. O áudio não sai do sistema e o rascunho não pode ser assinado."],
  ["ligado", "Ligado", "Transcreve na Amazon e prepara o rascunho com o Claude."],
];

export function RecordingForm({ settings, missing, usedMinutes }: { settings: RecordingSettings; missing: string[]; usedMinutes: number }) {
  const [state, action, pending] = useActionState(saveRecordingConfig, null);
  const [mode, setMode] = useState(settings.mode);
  return (
    <form onSubmit={keepValues(action)} className="card space-y-4">
      <div>
        <h2 className="h2">Gravação da sessão com IA</h2>
        <p className="text-sm text-gray-600">A sessão vira um rascunho no prontuário, que o profissional revisa e assina. Só grava com o termo do paciente registrado na ficha.</p>
      </div>
      <div className="grid gap-2 md:grid-cols-3">
        {MODES.map(([v, title, text]) => (
          <label key={v} className={`flex cursor-pointer gap-3 rounded-lg border p-3 ${mode === v ? "border-green-600 bg-green-50" : "border-gray-200"}`}>
            <input type="radio" name="mode" value={v} checked={mode === v} onChange={() => setMode(v)} className="mt-1" />
            <span><span className="block text-sm font-medium">{title}</span><span className="block text-xs text-gray-600">{text}</span></span>
          </label>
        ))}
      </div>
      {missing.length > 0 && <p className="rounded bg-amber-50 p-2 text-sm text-amber-800">Para ligar, faltam no servidor: {missing.join(", ")}. O modo teste já funciona.</p>}
      <div className="flex flex-wrap items-end gap-6">
        <fieldset className="space-y-1 text-sm">
          <legend className="label">Áreas que podem gravar</legend>
          <label className="flex items-center gap-2"><input type="checkbox" name="fono" value="1" defaultChecked={settings.fono} /> Fonoaudiologia</label>
          <label className="flex items-center gap-2"><input type="checkbox" name="psico" value="1" defaultChecked={settings.psico} /> Psicologia</label>
        </fieldset>
        <div>
          <label className="label" htmlFor="monthlyMinutes">Limite de minutos por mês</label>
          <input className="input" id="monthlyMinutes" name="monthlyMinutes" type="number" min={1} max={100000} defaultValue={settings.monthlyMinutes} required />
          <p className="mt-1 text-xs text-gray-500">Usados neste mês: {usedMinutes}. No limite, novas gravações não começam.</p>
        </div>
      </div>
      <div>
        <label className="label" htmlFor="term">Termo que o paciente assina (versão {settings.termVersion})</label>
        <textarea className="input min-h-72" id="term" name="term" defaultValue={settings.term} required />
        <p className="mt-1 text-xs text-gray-500">O sistema preenche {"{paciente}"} e {"{clinica}"}. Quem já assinou continua com o texto da versão que assinou.</p>
      </div>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" name="termApproved" value="1" defaultChecked={settings.termApproved} className="mt-1" />
        <span>O advogado da clínica revisou este texto<span className="block text-xs text-gray-500">Obrigatório para ligar. O texto inicial é uma sugestão.</span></span>
      </label>
      <div className="flex items-center gap-3">
        <button className="btn" disabled={pending}>{pending ? "Salvando…" : "Salvar"}</button>
        {state && <span className={`text-sm ${state.ok ? "text-green-700" : "text-red-700"}`}>{state.message}</span>}
      </div>
    </form>
  );
}
