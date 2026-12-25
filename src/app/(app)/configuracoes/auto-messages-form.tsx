"use client";
import { useActionState, useState } from "react";
import { keepValues } from "@/lib/keep-form";
import { fmtHM } from "@/lib/calendar";
import type { AutoMode, AutoSettings } from "@/lib/messaging/policy";
import { saveAutoMessages } from "../actions/messaging";

const MODES: [AutoMode, string, string][] = [
  ["desligado", "Desligado", "Só a recepção envia, uma a uma, pela tela Lembretes."],
  ["teste", "Teste", "O sistema mostra o que enviaria e para quem. Nada sai."],
  ["ligado", "Ligado", "Envia pelo número da clínica na API oficial da Meta."],
];
const STAGES = [
  ["h48", "48 horas antes", "Pede a confirmação"],
  ["h24", "24 horas antes", "Pede de novo a quem não respondeu; quem confirmou recebe só o lembrete"],
  ["dia", "No dia", "Só para quem ainda não respondeu"],
  ["chegada", "Chegada do paciente", "Avisa o profissional no WhatsApp dele"],
] as const;

export function AutoMessagesForm({ settings, missing, templates }: {
  settings: AutoSettings;
  missing: string[];
  templates: { name: string; body: string; footer: string | null; buttons: string[] }[];
}) {
  const [state, action, pending] = useActionState(saveAutoMessages, null);
  const [mode, setMode] = useState(settings.mode);
  return (
    <form onSubmit={keepValues(action)} className="card space-y-4">
      <div>
        <h2 className="h2">Mensagens automáticas</h2>
        <p className="text-sm text-gray-600">Confirmação de consulta para o paciente e aviso de chegada para o profissional.</p>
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
      <fieldset className="space-y-2">
        <legend className="label">O que enviar</legend>
        {STAGES.map(([name, title, text]) => (
          <label key={name} className="flex items-start gap-2 text-sm">
            <input type="checkbox" name={name} defaultChecked={settings[name]} className="mt-1" />
            <span>{title}<span className="block text-xs text-gray-500">{text}</span></span>
          </label>
        ))}
      </fieldset>
      <div className="flex flex-wrap gap-4">
        <div><label className="label" htmlFor="inicio">Enviar a pacientes a partir de</label><input className="input" id="inicio" name="inicio" type="time" defaultValue={fmtHM(settings.startMin)} required /></div>
        <div><label className="label" htmlFor="fim">até</label><input className="input" id="fim" name="fim" type="time" defaultValue={fmtHM(settings.endMin)} required /></div>
      </div>
      <details className="text-sm">
        <summary className="cursor-pointer text-gray-700">Modelos para aprovar na Meta</summary>
        <p className="mt-1 text-xs text-gray-500">Cadastre no Gerenciador do WhatsApp com estes nomes, idioma português (BR), categoria Utilidade.</p>
        {templates.map((t) => (
          <div key={t.name} className="mt-2 rounded border border-gray-200 p-3">
            <code className="text-xs font-semibold">{t.name}</code>
            <p>{t.body}</p>
            {t.footer && <p className="text-xs text-gray-500">Rodapé: {t.footer}</p>}
            {t.buttons.length > 0 && <p className="text-xs text-gray-500">Botões de resposta rápida: {t.buttons.join(" · ")}</p>}
          </div>
        ))}
      </details>
      <div className="flex items-center gap-3">
        <button className="btn" disabled={pending}>{pending ? "Salvando…" : "Salvar"}</button>
        {state && <span className={`text-sm ${state.ok ? "text-green-700" : "text-red-700"}`}>{state.message}</span>}
      </div>
    </form>
  );
}
