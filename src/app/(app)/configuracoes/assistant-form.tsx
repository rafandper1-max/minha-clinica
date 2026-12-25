"use client";
import { useActionState, useState } from "react";
import { keepValues } from "@/lib/keep-form";
import type { AssistantSettings } from "@/lib/assistant/policy";
import { saveAssistant } from "../actions/assistant";

type Item = { id: string; name: string };
const MODES: [AssistantSettings["mode"], string, string][] = [
  ["desligada", "Desligada", "As mensagens dos pacientes vão para a recepção. O simulador abaixo funciona."],
  ["ligada", "Ligada", "Responde aos pacientes no WhatsApp da clínica, a qualquer hora."],
];

function Checks({ name, items, selected }: { name: string; items: Item[]; selected: string[] }) {
  return (
    <div className="grid max-h-56 gap-1 overflow-y-auto rounded border border-gray-200 p-2 text-sm sm:grid-cols-2">
      {items.map((i) => <label key={i.id} className="flex items-center gap-2"><input type="checkbox" name={name} value={i.id} defaultChecked={selected.includes(i.id)} /> {i.name}</label>)}
      {!items.length && <p className="text-gray-500">Nenhum cadastrado.</p>}
    </div>
  );
}

export function AssistantForm({ settings: s, services, insurances, missingAi, whatsappOn }: { settings: AssistantSettings; services: Item[]; insurances: Item[]; missingAi: boolean; whatsappOn: boolean }) {
  const [state, action, pending] = useActionState(saveAssistant, null);
  const [mode, setMode] = useState(s.mode);
  return (
    <form onSubmit={keepValues(action)} className="card space-y-4">
      <div>
        <h2 className="h2">Secretária virtual</h2>
        <p className="text-sm text-gray-600">Marca, remarca, confirma e informa horários usando a agenda real. Cancelamentos, dúvidas, áudios e pedidos de orientação vão para a recepção.</p>
      </div>
      <div className="grid gap-2 md:grid-cols-2">
        {MODES.map(([v, title, text]) => (
          <label key={v} className={`flex cursor-pointer gap-3 rounded-lg border p-3 ${mode === v ? "border-green-600 bg-green-50" : "border-gray-200"}`}>
            <input type="radio" name="mode" value={v} checked={mode === v} onChange={() => setMode(v)} className="mt-1" />
            <span><span className="block text-sm font-medium">{title}</span><span className="block text-xs text-gray-600">{text}</span></span>
          </label>
        ))}
      </div>
      {!whatsappOn && <p className="rounded bg-amber-50 p-2 text-sm text-amber-800">Para ligar, primeiro ligue as mensagens automáticas em Mensagens WhatsApp. Ela responde pelo mesmo número.</p>}
      <fieldset className="space-y-2">
        <legend className="label">O que ela pode fazer sozinha</legend>
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="remarcar" defaultChecked={s.remarcar} className="mt-1" /><span>Remarcar<span className="block text-xs text-gray-500">Com o mesmo profissional. O horário antigo vale até o paciente escolher outro.</span></span></label>
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="marcar" defaultChecked={s.marcar} className="mt-1" /><span>Marcar horários novos<span className="block text-xs text-gray-500">Paciente novo ganha uma ficha básica para a recepção completar.</span></span></label>
      </fieldset>
      <div className="grid gap-4 lg:grid-cols-2">
        <div><p className="label">Serviços que ela pode marcar</p><Checks name="serviceIds" items={services} selected={s.serviceIds} /></div>
        <div>
          <p className="label">Convênios que ela pode marcar</p>
          <Checks name="insuranceIds" items={insurances} selected={s.insuranceIds} />
          <p className="mt-1 text-xs text-gray-500">Escolha só os que não exigem autorização antes. Os outros vão para a recepção com os dados já anotados.</p>
        </div>
      </div>
      <div className="flex flex-wrap gap-4">
        <div><label className="label" htmlFor="minLeadHours">Antecedência mínima (horas)</label><input className="input" id="minLeadHours" name="minLeadHours" type="number" min={1} max={168} defaultValue={s.minLeadHours} required /></div>
        <div><label className="label" htmlFor="maxDays">Procurar horário até (dias)</label><input className="input" id="maxDays" name="maxDays" type="number" min={3} max={60} defaultValue={s.maxDays} required /></div>
      </div>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" name="ai" defaultChecked={s.ai} className="mt-1" />
        <span>
          Usar o Claude para entender frases livres (pago por uso)
          <span className="block text-xs text-gray-500">
            Opcional. Sem ele, a conversa segue por opções numeradas e o que não ficar claro vai para a recepção. Com ele, o texto da mensagem é enviado à Anthropic sem telefone, CPF ou e-mail.
            {missingAi && " Falta a ANTHROPIC_API_KEY no servidor."}
          </span>
        </span>
      </label>
      <div className="flex items-center gap-3">
        <button className="btn" disabled={pending}>{pending ? "Salvando…" : "Salvar"}</button>
        {state && <span className={`text-sm ${state.ok ? "text-green-700" : "text-red-700"}`}>{state.message}</span>}
      </div>
    </form>
  );
}
