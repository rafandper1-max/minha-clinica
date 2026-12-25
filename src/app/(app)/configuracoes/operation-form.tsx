"use client";
import { useActionState } from "react";
import { keepValues } from "@/lib/keep-form";
import type { OperationSettings } from "@/lib/settings";
import { saveOperationSettings } from "../actions/setup";

/** Limites dos alertas da operação diária: cores dos pacotes e faltas. */
export function OperationForm(props: OperationSettings) {
  const [state, action, pending] = useActionState(saveOperationSettings, null);
  const field = (name: keyof OperationSettings, label: string, min: number, max: number, help: string) => (
    <div>
      <label className="label" htmlFor={name}>{label}</label>
      <input className="input max-w-[8rem]" id={name} name={name} type="number" min={min} max={max} defaultValue={props[name]} required />
      <p className="mt-0.5 text-[11px] text-gray-500">{help}</p>
    </div>
  );
  return (
    <form onSubmit={keepValues(action)} className="card max-w-3xl space-y-4">
      <div>
        <h2 className="h2">Cores do saldo dos pacotes</h2>
        <p className="mb-2 text-sm text-gray-600">Verde: saldo suficiente. Amarelo: perto do fim. Vermelho: sem saldo ou vencido.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          {field("yellowAt", "Amarelo com quantas sessões restantes", 1, 50, "Também define quando o pacote entra em Renovações.")}
          {field("redAt", "Vermelho com quantas sessões restantes", 0, 49, "0 = só quando o saldo acaba.")}
        </div>
      </div>
      <div>
        <h2 className="h2">Faltas</h2>
        <div className="grid gap-3 sm:grid-cols-3">
          {field("absenceLimit", "Falta recorrente a partir de", 1, 20, "Quantidade de faltas do mesmo paciente.")}
          {field("absenceDays", "Contando os últimos (dias)", 7, 730, "Período em que as faltas são somadas.")}
          {field("autoAbsenceHours", "Falta automática depois de (horas)", 0, 72, "0 = só manual. Vale para quem não teve a chegada registrada. Atenção: a falta pode consumir sessão do pacote.")}
        </div>
      </div>
      {state && <p className={`text-sm ${state.ok ? "text-lime-700" : "text-red-600"}`}>{state.message}</p>}
      <button className="btn" disabled={pending}>{pending ? "Salvando…" : "Salvar"}</button>
    </form>
  );
}
