"use client";
import { useActionState, useState } from "react";
import { keepValues } from "@/lib/keep-form";
import { centsToInput, parseMoney } from "@/lib/money";
import { savePriceTable } from "../actions/setup";

type Row = {
  id: string; name: string; specialty: string; isProduct: boolean; basePrice: string; baseDuration: number; tussCode: string;
  price: string; duration: string; code: string; auth: string; max: string;
};

/** Tabela de preços de um convênio (ou do particular): todos os serviços numa tela só. */
export function PriceTableForm(props: { insuranceId: string; name: string; contractAuth: boolean; rows: Row[] }) {
  const insured = !!props.insuranceId;
  const [state, action, pending] = useActionState(savePriceTable, null);
  const [prices, setPrices] = useState<Record<string, string>>(() => Object.fromEntries(props.rows.map((r) => [r.id, r.price])));
  const [pct, setPct] = useState("");
  const adjust = () => {
    const p = Number(pct.replace(",", "."));
    if (!pct.trim() || !Number.isFinite(p) || p <= -100) return;
    setPrices((v) => Object.fromEntries(Object.entries(v).map(([id, x]) => {
      const n = parseMoney(x);
      return [id, x.trim() && Number.isFinite(n) ? centsToInput(Math.round(n * (100 + p))) : x];
    })));
    setPct("");
  };
  return (
    <form onSubmit={keepValues(action)} className="card space-y-3">
      <input type="hidden" name="insuranceId" value={props.insuranceId} />
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-semibold">Tabela de preços: {props.name}</h2>
          <p className="text-xs text-gray-500">
            {insured
              ? "Valor e duração que o sistema aplica sozinho ao agendar por este convênio. Preço vazio = serviço fora da tabela. Duração vazia = a mesma do particular."
              : "Valor e duração do atendimento particular. É também o padrão quando o convênio não tem o serviço na tabela."}
            {" "}Atendimentos já marcados mantêm o valor original.
          </p>
        </div>
        <div className="flex items-end gap-1">
          <div>
            <label className="label" htmlFor="pct">Reajuste (%)</label>
            <input id="pct" className="input w-24" inputMode="decimal" placeholder="5,5" value={pct} onChange={(e) => setPct(e.target.value)} />
          </div>
          <button type="button" className="btn-ghost px-3 py-1.5 text-sm" onClick={adjust}>Aplicar a todos</button>
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="table">
          <thead>
            <tr>
              <th>Serviço</th>{insured && <th>Particular</th>}<th>Preço (R$)</th><th>Duração (min)</th>
              {insured && <><th>Código no convênio</th><th>Autorização</th><th>Máx. sessões por autorização</th></>}
            </tr>
          </thead>
          <tbody>
            {props.rows.map((r) => (
              <tr key={r.id}>
                <td><div className="font-medium">{r.name}</div><div className="text-xs text-gray-500">{r.specialty}</div></td>
                {insured && <td className="whitespace-nowrap text-xs text-gray-500">R$ {r.basePrice}<br />{r.baseDuration} min</td>}
                <td><input className="input w-28" name={`preco-${r.id}`} aria-label={`Preço de ${r.name}`} inputMode="decimal" placeholder={insured ? "fora da tabela" : "0,00"} value={prices[r.id]} onChange={(e) => setPrices({ ...prices, [r.id]: e.target.value })} /></td>
                <td>{r.isProduct ? "—" : <input className="input w-20" name={`duracao-${r.id}`} aria-label={`Duração de ${r.name}`} type="number" min={5} max={480} placeholder={String(r.baseDuration)} defaultValue={r.duration} />}</td>
                {insured && (
                  <>
                    <td><input className="input w-32" name={`codigo-${r.id}`} aria-label={`Código de ${r.name}`} placeholder={r.tussCode || "TUSS"} defaultValue={r.code} /></td>
                    <td>
                      <select className="input w-44" name={`autorizacao-${r.id}`} aria-label={`Autorização de ${r.name}`} defaultValue={r.auth}>
                        <option value="">Contrato ({props.contractAuth ? "exige" : "não exige"})</option>
                        <option value="sim">Exige</option>
                        <option value="nao">Não exige</option>
                      </select>
                    </td>
                    <td><input className="input w-20" name={`maximo-${r.id}`} aria-label={`Máximo de sessões de ${r.name}`} type="number" min={1} defaultValue={r.max} /></td>
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {state && <p className={`text-sm ${state.ok ? "text-lime-700" : "text-red-600"}`}>{state.message}</p>}
      <button className="btn" disabled={pending}>{pending ? "Salvando…" : "Salvar tabela"}</button>
    </form>
  );
}
