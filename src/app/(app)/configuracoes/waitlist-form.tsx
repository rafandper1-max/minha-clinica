"use client";
import { useActionState } from "react";
import { keepValues } from "@/lib/keep-form";
import { WAITLIST_RULE_LABEL, type WaitlistRules } from "@/lib/growth";
import { saveWaitlistRules } from "../actions/growth";

export function WaitlistRulesForm({ rules }: { rules: WaitlistRules }) {
  const [state, action, pending] = useActionState(saveWaitlistRules, null);
  return (
    <form onSubmit={keepValues(action)} className="card max-w-3xl space-y-4">
      <div>
        <h2 className="h2">Prioridade na lista de espera</h2>
        <p className="text-sm text-gray-600">Quem soma mais pontos aparece primeiro quando um horário é liberado. Use 0 para ignorar um critério.</p>
      </div>
      <div className="grid gap-3 md:grid-cols-3">
        {(Object.keys(WAITLIST_RULE_LABEL) as (keyof WaitlistRules)[]).map((k) => (
          <div key={k}>
            <label className="label" htmlFor={`espera-${k}`}>{WAITLIST_RULE_LABEL[k]}</label>
            <input className="input" id={`espera-${k}`} name={k} type="number" min={0} max={100} defaultValue={rules[k]} required />
          </div>
        ))}
      </div>
      <div className="flex items-center gap-3">
        <button className="btn" disabled={pending}>{pending ? "Salvando…" : "Salvar"}</button>
        {state && <span className={`text-sm ${state.ok ? "text-green-700" : "text-red-700"}`}>{state.message}</span>}
      </div>
    </form>
  );
}
