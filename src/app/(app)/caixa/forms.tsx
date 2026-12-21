"use client";
import { keepValues } from "@/lib/keep-form";
import Link from "next/link";
import { useActionState, useState } from "react";
import { closeCashier, receiveAppointment, receiveInstallment, type CashierState } from "../actions/cashier";
import { PAY_METHODS } from "@/lib/cashier-rules";

/** Formulário de recebimento do check-out (atendimento avulso ou parcela de pacote). */
export function ReceiveForm(props: { kind: "atendimento" | "parcela"; id: string; amount?: string; payerName: string; payerCpf: string | null }) {
  const [state, action, pending] = useActionState<CashierState, FormData>(props.kind === "atendimento" ? receiveAppointment : receiveInstallment, null);
  const [open, setOpen] = useState(false);
  if (state?.ok && state.receiptId) {
    return (
      <span className="text-xs text-green-700">
        {state.message} {state.receiptId && <Link className="underline" href={`/recibo/${state.receiptId}`} target="_blank">Imprimir recibo</Link>}
      </span>
    );
  }
  if (!open) return <button type="button" className="btn" onClick={() => setOpen(true)}>Receber</button>;
  return (
    <form onSubmit={keepValues(action)} className="grid gap-2 rounded border border-gray-200 bg-gray-50 p-2 text-left sm:grid-cols-2">
      <input type="hidden" name={props.kind === "atendimento" ? "appointmentId" : "entryId"} value={props.id} />
      {props.kind === "atendimento" && (
        <label className="text-xs">Valor (R$)<input className="input" name="amount" defaultValue={props.amount} inputMode="decimal" required /></label>
      )}
      <label className="text-xs">Forma
        <select className="input" name="method" defaultValue="PIX">
          {PAY_METHODS.map((m) => <option key={m}>{m}</option>)}
        </select>
      </label>
      <label className="text-xs">Quem pagou<input className="input" name="payerName" defaultValue={props.payerName} required /></label>
      <label className="text-xs">CPF de quem pagou<input className="input" name="payerCpf" defaultValue={props.payerCpf ?? ""} placeholder="para o recibo e o Receita Saúde" /></label>
      <div className="flex items-center gap-2 sm:col-span-2">
        <button className="btn" disabled={pending}>{pending ? "Registrando…" : "Confirmar recebimento"}</button>
        <button type="button" className="text-xs text-gray-500 underline" onClick={() => setOpen(false)}>Cancelar</button>
        {state && !state.ok && <span className="text-xs text-red-700">{state.message}</span>}
      </div>
    </form>
  );
}

export function CloseCashierForm({ date, cashCents }: { date: string; cashCents: number }) {
  const [state, action, pending] = useActionState<CashierState, FormData>(closeCashier, null);
  if (state?.ok) return <p className="text-sm text-green-700">{state.message}</p>;
  return (
    <form onSubmit={keepValues(action)} className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="date" value={date} />
      <label className="text-xs">Dinheiro contado na gaveta (R$)
        <input className="input" name="counted" inputMode="decimal" placeholder={(cashCents / 100).toFixed(2).replace(".", ",")} />
      </label>
      <label className="flex-1 text-xs">Observação<input className="input" name="notes" /></label>
      <button className="btn" disabled={pending}>Fechar o caixa</button>
      {state && !state.ok && <span className="text-xs text-red-700">{state.message}</span>}
    </form>
  );
}
