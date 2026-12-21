"use client";
import { keepValues } from "@/lib/keep-form";
import { useActionState } from "react";
import { saveGrowthSettings } from "../actions/growth";

export function GrowthSettingsForm({ inactiveDays, reviewUrl, sources }: { inactiveDays: number; reviewUrl: string | null; sources: string[] }) {
  const [state, action, pending] = useActionState(saveGrowthSettings, null);
  return (
    <form onSubmit={keepValues(action)} className="card max-w-3xl space-y-4">
      <div>
        <h2 className="h2">Oportunidades e satisfação</h2>
        <p className="text-sm text-gray-600">Regras da tela Oportunidades, da pesquisa de satisfação e do campo &quot;Como conheceu a clínica&quot;.</p>
      </div>
      <div>
        <label className="label" htmlFor="diasInativo">Chamar de volta quem não vem há quantos dias</label>
        <input className="input max-w-[10rem]" id="diasInativo" name="diasInativo" type="number" min={15} max={730} defaultValue={inactiveDays} required />
        <p className="mt-1 text-xs text-gray-500">Entre 15 e 730. Padrão: 60.</p>
      </div>
      <div>
        <label className="label" htmlFor="googleUrl">Link para avaliar a clínica no Google</label>
        <input className="input" id="googleUrl" name="googleUrl" type="url" placeholder="https://g.page/r/…/review" defaultValue={reviewUrl ?? ""} />
        <p className="mt-1 text-xs text-gray-500">No Perfil da Empresa no Google, use &quot;Pedir avaliações&quot; e copie o link. Quem der nota 9 ou 10 na pesquisa recebe o convite.</p>
      </div>
      <div>
        <label className="label" htmlFor="origens">Opções de &quot;Como conheceu a clínica&quot; (uma por linha)</label>
        <textarea className="input" id="origens" name="origens" rows={8} defaultValue={sources.join("\n")} />
      </div>
      <div className="flex items-center gap-3">
        <button className="btn" disabled={pending}>{pending ? "Salvando…" : "Salvar"}</button>
        {state && <span className={`text-sm ${state.ok ? "text-green-700" : "text-red-700"}`}>{state.message}</span>}
      </div>
    </form>
  );
}
