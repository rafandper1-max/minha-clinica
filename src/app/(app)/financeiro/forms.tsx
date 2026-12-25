"use client";
import Link from "next/link";
import { keepValues } from "@/lib/keep-form";
import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { Modal } from "../agenda/dialogs";
import {
  addWorkLog, approvePayout, cancelCashEntry, cancelPayout, createPayout, payPayout, removeWorkLog, saveCashEntry, settleCashEntry,
  type FinanceState,
} from "../actions/finance";

const METHODS = ["PIX", "Transferência", "Dinheiro", "Cartão de crédito", "Cartão de débito", "Boleto"];

function Notice({ s }: { s: FinanceState }) {
  if (!s) return null;
  return <p className={`text-sm ${s.ok ? "text-lime-700" : "text-red-600"}`}>{s.message}</p>;
}

function useCloseOnOk(state: FinanceState, onClose: () => void, ms = 1000) {
  useEffect(() => {
    if (state?.ok) {
      const t = setTimeout(onClose, ms);
      return () => clearTimeout(t);
    }
  }, [state, onClose, ms]);
}

function MethodInput({ id }: { id: string }) {
  return (
    <>
      <input className="input" id={id} name="method" list={`${id}-list`} placeholder="PIX, dinheiro…" />
      <datalist id={`${id}-list`}>{METHODS.map((m) => <option key={m} value={m} />)}</datalist>
    </>
  );
}

/* ---------------- Novo lançamento ---------------- */

export function NewEntryButton(props: { today: string; categories: { ENTRADA: readonly string[]; SAIDA: readonly string[] } }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="btn" onClick={() => setOpen(true)}>+ Novo lançamento</button>
      {open && <NewEntryDialog {...props} onClose={() => setOpen(false)} />}
    </>
  );
}

function NewEntryDialog(props: { today: string; categories: { ENTRADA: readonly string[]; SAIDA: readonly string[] }; onClose: () => void }) {
  const [state, action, pending] = useActionState<FinanceState, FormData>(saveCashEntry, null);
  const [type, setType] = useState<"ENTRADA" | "SAIDA">("SAIDA");
  const [paid, setPaid] = useState(false);
  useCloseOnOk(state, props.onClose);
  return (
    <Modal title="Novo lançamento" onClose={props.onClose} wide>
      <form onSubmit={keepValues(action)} className="grid gap-3 sm:grid-cols-2">
        <div className="flex gap-4 text-sm sm:col-span-2">
          <label className="flex items-center gap-1"><input type="radio" name="type" value="SAIDA" checked={type === "SAIDA"} onChange={() => setType("SAIDA")} /> Despesa (a pagar)</label>
          <label className="flex items-center gap-1"><input type="radio" name="type" value="ENTRADA" checked={type === "ENTRADA"} onChange={() => setType("ENTRADA")} /> Receita (a receber)</label>
        </div>
        <div className="sm:col-span-2">
          <label className="label" htmlFor="ce-desc">Descrição *</label>
          <input className="input" id="ce-desc" name="description" required placeholder={type === "SAIDA" ? "Ex.: Aluguel dezembro" : "Ex.: Recebimento convênio X"} />
        </div>
        <div>
          <label className="label" htmlFor="ce-cat">Categoria *</label>
          <select className="input" id="ce-cat" name="category" required key={type}>
            {props.categories[type].filter((c) => c !== "Repasse a profissionais").map((c) => <option key={c}>{c}</option>)}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="ce-amount">Valor (R$) *</label>
          <input className="input" id="ce-amount" name="amount" inputMode="decimal" placeholder="0,00" required />
        </div>
        <div>
          <label className="label" htmlFor="ce-due">Vencimento *</label>
          <input className="input" id="ce-due" name="dueDate" type="date" defaultValue={props.today} required />
        </div>
        <div>
          <label className="label" htmlFor="ce-rep">Repetir todo mês (vezes)</label>
          <input className="input" id="ce-rep" name="repeat" type="number" min={1} max={36} defaultValue={1} />
        </div>
        <label className="flex items-center gap-2 text-sm sm:col-span-2">
          <input type="checkbox" name="paid" checked={paid} onChange={(e) => setPaid(e.target.checked)} /> Já foi {type === "SAIDA" ? "pago" : "recebido"}
        </label>
        {paid && (
          <>
            <div>
              <label className="label" htmlFor="ce-paid">Data</label>
              <input className="input" id="ce-paid" name="paidAt" type="date" defaultValue={props.today} />
            </div>
            <div>
              <label className="label" htmlFor="ce-method">Forma</label>
              <MethodInput id="ce-method" />
            </div>
          </>
        )}
        <div className="sm:col-span-2"><Notice s={state} /></div>
        <div className="flex gap-2 sm:col-span-2">
          <button className="btn" disabled={pending}>{pending ? "Salvando…" : "Salvar"}</button>
          <button type="button" className="btn-ghost px-3 text-sm" onClick={props.onClose}>Cancelar</button>
        </div>
      </form>
    </Modal>
  );
}

/* ---------------- Baixa e cancelamento de lançamento ---------------- */

export function EntryActions(props: { id: string; type: "ENTRADA" | "SAIDA"; today: string; fromPayout: boolean; batchId?: string | null }) {
  const [settling, setSettling] = useState(false);
  const [notice, setNotice] = useState<FinanceState>(null);
  const [pending, start] = useTransition();
  if (props.fromPayout) return <span className="text-[11px] text-gray-400">pelo fechamento</span>;
  if (props.batchId) return <Link href={`/financeiro/convenios/lote/${props.batchId}`} className="btn-ghost">Abrir lote</Link>;
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <button className="btn-ghost" onClick={() => setSettling(true)}>{props.type === "ENTRADA" ? "Receber" : "Pagar"}</button>
      <button className="btn-ghost" disabled={pending} onClick={() => window.confirm("Cancelar este lançamento?") && start(async () => setNotice(await cancelCashEntry(props.id)))}>Cancelar</button>
      {notice && <Notice s={notice} />}
      {settling && <SettleDialog {...props} onClose={() => setSettling(false)} />}
    </span>
  );
}

function SettleDialog(props: { id: string; type: "ENTRADA" | "SAIDA"; today: string; onClose: () => void }) {
  const [state, action, pending] = useActionState<FinanceState, FormData>(settleCashEntry, null);
  useCloseOnOk(state, props.onClose, 700);
  return (
    <Modal title={props.type === "ENTRADA" ? "Registrar recebimento" : "Registrar pagamento"} onClose={props.onClose}>
      <form onSubmit={keepValues(action)} className="grid gap-3 sm:grid-cols-2">
        <input type="hidden" name="id" value={props.id} />
        <div>
          <label className="label" htmlFor="st-date">Data</label>
          <input className="input" id="st-date" name="paidAt" type="date" defaultValue={props.today} required />
        </div>
        <div>
          <label className="label" htmlFor="st-method">Forma</label>
          <MethodInput id="st-method" />
        </div>
        <div className="sm:col-span-2"><Notice s={state} /></div>
        <div className="flex gap-2 sm:col-span-2">
          <button className="btn" disabled={pending}>{pending ? "Salvando…" : "Confirmar"}</button>
          <button type="button" className="btn-ghost px-3 text-sm" onClick={props.onClose}>Voltar</button>
        </div>
      </form>
    </Modal>
  );
}

/* ---------------- Horas avulsas ---------------- */

export function WorkLogForm(props: { professionals: { id: string; name: string }[]; today: string }) {
  const [state, action, pending] = useActionState<FinanceState, FormData>(addWorkLog, null);
  const ref = useRef<HTMLFormElement>(null);
  // Horas lançadas: limpa para o próximo lançamento (num erro, o que foi digitado fica)
  useEffect(() => { if (state?.ok) ref.current?.reset(); }, [state]);
  return (
    <form ref={ref} onSubmit={keepValues(action)} className="grid gap-2 sm:grid-cols-[1fr_9rem_6rem_1fr_auto] sm:items-end">
      <div>
        <label className="label" htmlFor="wl-prof">Profissional</label>
        <select className="input" id="wl-prof" name="professionalId" required>
          <option value="">Selecione…</option>
          {props.professionals.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </div>
      <div>
        <label className="label" htmlFor="wl-date">Data</label>
        <input className="input" id="wl-date" name="date" type="date" defaultValue={props.today} required />
      </div>
      <div>
        <label className="label" htmlFor="wl-hours">Horas</label>
        <input className="input" id="wl-hours" name="hours" placeholder="1:30" required />
      </div>
      <div>
        <label className="label" htmlFor="wl-desc">Descrição</label>
        <input className="input" id="wl-desc" name="description" placeholder="Reunião de equipe" required />
      </div>
      <button className="btn" disabled={pending}>{pending ? "…" : "Lançar horas"}</button>
      <div className="sm:col-span-5"><Notice s={state} /></div>
    </form>
  );
}

export function RemoveWorkLog({ id }: { id: string }) {
  const [notice, setNotice] = useState<FinanceState>(null);
  const [pending, start] = useTransition();
  return (
    <>
      <button className="btn-ghost" disabled={pending} onClick={() => window.confirm("Remover estas horas?") && start(async () => setNotice(await removeWorkLog(id)))}>Remover</button>
      {notice && !notice.ok && <Notice s={notice} />}
    </>
  );
}

/* ---------------- Fechamento ---------------- */

export function ClosePeriodButton(props: { professionalId: string; name: string; from: string; to: string; due: string; amount: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="btn" onClick={() => setOpen(true)}>Fechar período</button>
      {open && <ClosePeriodDialog {...props} onClose={() => setOpen(false)} />}
    </>
  );
}

function ClosePeriodDialog(props: { professionalId: string; name: string; from: string; to: string; due: string; amount: string; onClose: () => void }) {
  const [state, action, pending] = useActionState<FinanceState, FormData>(createPayout, null);
  useCloseOnOk(state, props.onClose, 1500);
  return (
    <Modal title={`Fechamento de ${props.name}`} onClose={props.onClose}>
      <form onSubmit={keepValues(action)} className="grid gap-3 sm:grid-cols-2">
        <input type="hidden" name="professionalId" value={props.professionalId} />
        <p className="rounded bg-gray-50 p-2 text-xs text-gray-600 sm:col-span-2">
          Apurado até hoje: <strong>{props.amount}</strong>. O fechamento congela o valor do período, lança a saída prevista no fluxo de caixa e fica aguardando a aprovação do proprietário.
        </p>
        <div>
          <label className="label" htmlFor="po-start">De</label>
          <input className="input" id="po-start" name="periodStart" type="date" defaultValue={props.from} required />
        </div>
        <div>
          <label className="label" htmlFor="po-end">Até</label>
          <input className="input" id="po-end" name="periodEnd" type="date" defaultValue={props.to} required />
        </div>
        <div>
          <label className="label" htmlFor="po-due">Data prevista do pagamento</label>
          <input className="input" id="po-due" name="dueDate" type="date" defaultValue={props.due} required />
        </div>
        <div>
          <label className="label" htmlFor="po-adj">Ajuste (R$)</label>
          <input className="input" id="po-adj" name="adjustment" inputMode="decimal" placeholder="Ex.: 50,00 ou -100,00" />
          <p className="mt-0.5 text-[11px] text-gray-500">Bônus (+) ou adiantamento/desconto (−).</p>
        </div>
        <div className="sm:col-span-2">
          <label className="label" htmlFor="po-notes">Observações</label>
          <input className="input" id="po-notes" name="notes" />
        </div>
        <div className="sm:col-span-2"><Notice s={state} /></div>
        <div className="flex gap-2 sm:col-span-2">
          <button className="btn" disabled={pending}>{pending ? "Gerando…" : "Gerar fechamento"}</button>
          <button type="button" className="btn-ghost px-3 text-sm" onClick={props.onClose}>Cancelar</button>
        </div>
      </form>
    </Modal>
  );
}

export function PayoutActions(props: { id: string; status: "PREVISTO" | "APROVADO" | "PAGO" | "CANCELADO"; canApprove: boolean; canWrite: boolean; today: string }) {
  const [notice, setNotice] = useState<FinanceState>(null);
  const [paying, setPaying] = useState(false);
  const [pending, start] = useTransition();
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      {props.status === "PREVISTO" && props.canApprove && (
        <button className="btn-ghost font-medium text-lime-800" disabled={pending} onClick={() => window.confirm("Aprovar este pagamento?") && start(async () => setNotice(await approvePayout(props.id)))}>Aprovar</button>
      )}
      {props.status === "PREVISTO" && !props.canApprove && <span className="text-[11px] text-amber-700">aguarda aprovação do proprietário</span>}
      {props.status === "APROVADO" && props.canWrite && <button className="btn-ghost font-medium" onClick={() => setPaying(true)}>Registrar pagamento</button>}
      {(props.status === "PREVISTO" || props.status === "APROVADO") && props.canWrite && (
        <button className="btn-ghost" disabled={pending} onClick={() => window.confirm("Cancelar este fechamento? Os atendimentos voltam para a apuração.") && start(async () => setNotice(await cancelPayout(props.id)))}>Cancelar</button>
      )}
      {notice && <Notice s={notice} />}
      {paying && <PayDialog id={props.id} today={props.today} onClose={() => setPaying(false)} />}
    </span>
  );
}

function PayDialog(props: { id: string; today: string; onClose: () => void }) {
  const [state, action, pending] = useActionState<FinanceState, FormData>(payPayout, null);
  useCloseOnOk(state, props.onClose, 800);
  return (
    <Modal title="Registrar pagamento ao profissional" onClose={props.onClose}>
      <form onSubmit={keepValues(action)} className="grid gap-3 sm:grid-cols-2">
        <input type="hidden" name="id" value={props.id} />
        <div>
          <label className="label" htmlFor="pp-date">Data do pagamento</label>
          <input className="input" id="pp-date" name="paidAt" type="date" defaultValue={props.today} required />
        </div>
        <div>
          <label className="label" htmlFor="pp-method">Forma</label>
          <MethodInput id="pp-method" />
        </div>
        <div className="sm:col-span-2"><Notice s={state} /></div>
        <div className="flex gap-2 sm:col-span-2">
          <button className="btn" disabled={pending}>{pending ? "Salvando…" : "Confirmar pagamento"}</button>
          <button type="button" className="btn-ghost px-3 text-sm" onClick={props.onClose}>Voltar</button>
        </div>
      </form>
    </Modal>
  );
}
