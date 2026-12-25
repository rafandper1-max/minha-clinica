"use client";
import { useActionState, useCallback, useState } from "react";
import { keepValues } from "@/lib/keep-form";
import { fmtHM } from "@/lib/calendar";
import { BlockDialog } from "../agenda/block-dialog";
import type { CalBlock, Resource } from "../agenda/types";
import { saveWorkingHours, type BlockState } from "../actions/blocks";

export function BlockList(props: { blocks: (CalBlock & { period: string; editable: boolean })[]; professionals: Resource[]; rooms: Resource[]; ownOnly: boolean; today: string }) {
  const [open, setOpen] = useState<null | "new" | CalBlock>(null);
  const close = useCallback(() => setOpen(null), []);
  return (
    <section className="card">
      <div className="mb-3 flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-semibold">Bloqueios de agenda</h2>
          <p className="text-xs text-gray-500">Almoço, férias, reunião, feriado ou manutenção de sala. Horário bloqueado não recebe agendamento (só encaixe autorizado) nem aparece nas sugestões.</p>
        </div>
        <button type="button" className="btn" onClick={() => setOpen("new")}>+ Bloquear</button>
      </div>
      <div className="overflow-x-auto">
        <table className="table">
          <thead><tr><th>Quando</th><th>O que</th><th>Motivo</th><th>Registrado por</th><th></th></tr></thead>
          <tbody>
            {props.blocks.map((b) => (
              <tr key={b.id}>
                <td>{b.period}{b.series && <span className="ml-1 text-xs text-gray-400" title="Repete toda semana">↻</span>}</td>
                <td>{b.who}</td>
                <td>{b.reason}</td>
                <td className="text-xs text-gray-500">{b.createdBy}{b.updatedBy && <><br />alterado por {b.updatedBy}</>}</td>
                <td>{b.editable && <button type="button" className="btn-ghost" onClick={() => setOpen(b)}>Editar</button>}</td>
              </tr>
            ))}
            {props.blocks.length === 0 && <tr><td colSpan={5} className="py-6 text-center text-gray-500">Nenhum bloqueio de hoje em diante.</td></tr>}
          </tbody>
        </table>
      </div>
      {open && (
        <BlockDialog
          block={open === "new" ? undefined : open} draft={open === "new" ? { date: props.today } : undefined}
          professionals={props.professionals} rooms={props.rooms} ownOnly={props.ownOnly} onClose={close}
        />
      )}
    </section>
  );
}

const DAYS: [number, string][] = [[1, "Segunda"], [2, "Terça"], [3, "Quarta"], [4, "Quinta"], [5, "Sexta"], [6, "Sábado"], [0, "Domingo"]];

export function HoursForm(props: { id: string; name: string; clinicHours: string; hours: { weekday: number; startMin: number; endMin: number }[] }) {
  const [state, action, pending] = useActionState<BlockState, FormData>(saveWorkingHours, null);
  return (
    <details className="card">
      <summary className="cursor-pointer text-sm font-medium">
        {props.name}
        <span className="ml-2 text-xs font-normal text-gray-500">
          {props.hours.length ? DAYS.filter(([d]) => props.hours.some((h) => h.weekday === d)).map(([, l]) => l.slice(0, 3).toLowerCase()).join(", ") : `horário da clínica (${props.clinicHours})`}
        </span>
      </summary>
      <form onSubmit={keepValues(action)} className="mt-3 space-y-2">
        <input type="hidden" name="professionalId" value={props.id} />
        {DAYS.map(([d, label]) => {
          const h = props.hours.filter((x) => x.weekday === d).sort((a, b) => a.startMin - b.startMin);
          return (
            <div key={d} className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
              <span className="w-20">{label}</span>
              {[1, 2].map((n) => (
                <span key={n} className="flex items-center gap-1">
                  <input className="input-inline" type="time" step={300} name={`d${d}-${n}-i`} aria-label={`${label}, início do ${n}º período`} defaultValue={h[n - 1] ? fmtHM(h[n - 1].startMin) : ""} />
                  às
                  <input className="input-inline" type="time" step={300} name={`d${d}-${n}-f`} aria-label={`${label}, fim do ${n}º período`} defaultValue={h[n - 1] ? fmtHM(h[n - 1].endMin) : ""} />
                </span>
              ))}
            </div>
          );
        })}
        <p className="text-xs text-gray-500">Dois períodos por dia (antes e depois do almoço). Dia vazio = não atende. Tudo vazio = segue o horário da clínica.</p>
        {state && <p className={`text-sm ${state.ok ? "text-lime-700" : "text-red-600"}`}>{state.message}</p>}
        <button className="btn" disabled={pending}>{pending ? "Salvando…" : "Salvar horário"}</button>
      </form>
    </details>
  );
}
