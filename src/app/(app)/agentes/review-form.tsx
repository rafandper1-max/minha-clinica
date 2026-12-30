"use client";
import { useActionState, useState } from "react";
import { keepValues } from "@/lib/keep-form";
import { reviewAgentItem } from "../actions/agents";

/** "Conferido": pede o motivo antes de tirar o item da lista. */
export function ReviewForm({ agent, check, item, label }: { agent: string; check: string; item: string; label: string }) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState(reviewAgentItem, null);
  if (!open) return <button type="button" className="btn-ghost" onClick={() => setOpen(true)} aria-label={`Marcar como conferido: ${label}`}>Conferido</button>;
  return (
    <form onSubmit={keepValues(action)} className="mt-1 flex w-full flex-wrap items-center gap-2">
      <input type="hidden" name="agent" value={agent} />
      <input type="hidden" name="check" value={check} />
      <input type="hidden" name="item" value={item} />
      <input className="input-inline min-w-0 flex-1" name="note" required minLength={5} maxLength={500} autoFocus placeholder="O que foi conferido ou feito?" aria-label={`Motivo: ${label}`} />
      <button className="btn" disabled={pending}>{pending ? "Salvando…" : "Tirar da lista"}</button>
      <button type="button" className="btn-ghost" onClick={() => setOpen(false)}>Cancelar</button>
      {state && !state.ok && <span className="w-full text-xs text-red-700">{state.message}</span>}
    </form>
  );
}
