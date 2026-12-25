"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionState, useEffect, useState, useTransition } from "react";
import { Modal } from "../../agenda/dialogs";
import { applyTablePrice, dropClaim, markBatchSent, mountBatch, saveBillingCheck, saveGlosa, saveReceipt, undoBatch, undoReceipt, type BillingState } from "../../actions/billing";
import { BILLING_LIGHT_LABEL, DEADLINE_CODE, type Issue, type Light } from "@/lib/antiglosa";
import { GLOSA_REASONS, GLOSA_STATUS_LABEL } from "@/lib/conciliation";
import { keepValues } from "@/lib/keep-form";
import { centsToInput, parseMoney } from "@/lib/money";

const brl = (c: number) => (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const br = (d: string) => d.split("-").reverse().join("/");
const toCents = (v: string) => Math.round((parseMoney(v) || 0) * 100);

export function Notice({ s }: { s: BillingState }) {
  if (!s) return null;
  return <p role="status" className={`text-sm ${s.ok ? "text-lime-700" : "text-red-600"}`}>{s.message}</p>;
}

function useCloseOnOk(state: BillingState, onClose: () => void, ms = 1400) {
  useEffect(() => {
    if (!state?.ok) return;
    const t = setTimeout(onClose, ms);
    return () => clearTimeout(t);
  }, [state, onClose, ms]);
}

const LIGHT_CLASS: Record<Light, string> = {
  verde: "bg-lime-50 text-lime-800 ring-lime-200", amarelo: "bg-amber-50 text-amber-800 ring-amber-200", vermelho: "bg-red-50 text-red-700 ring-red-200",
};
const DOT_CLASS: Record<Light, string> = { verde: "bg-lime-500", amarelo: "bg-amber-400", vermelho: "bg-red-500" };

export function LightBadge({ light }: { light: Light }) {
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded px-1.5 py-0.5 text-xs ring-1 ring-inset ${LIGHT_CLASS[light]}`}>
      <span className={`h-2 w-2 rounded-full ${DOT_CLASS[light]}`} aria-hidden /> {BILLING_LIGHT_LABEL[light]}
    </span>
  );
}

/* ---------------- A faturar ---------------- */

export type BillRow = {
  id: string; date: string; patientId: string; patient: string; professional: string; service: string;
  billedCents: number; contractedCents: number | null; guideNumber: string; authorizationNumber: string; authorizedOn: string; authorizedUntil: string;
  documents: string[]; requiredDocuments: string[]; reviewNote: string; reviewedByName: string; issues: Issue[]; light: Light;
};

/** Atendimentos de um convênio: sinal, pendências e montagem do lote. */
export function BillingGroup(props: { insuranceId: string; name: string; rows: BillRow[]; canWrite: boolean; isOwner: boolean; show: Light | "" }) {
  const router = useRouter();
  const ready = props.rows.filter((r) => r.light === "verde");
  // Guarda o que foi desmarcado: um atendimento que fica pronto depois já entra marcado
  const [off, setOff] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<string | null>(null);
  const [notice, setNotice] = useState<BillingState>(null);
  const [pending, start] = useTransition();
  const chosen = ready.filter((r) => !off.has(r.id));
  const rows = props.rows.filter((r) => !props.show || r.light === props.show);
  const priceDiff = props.rows.filter((r) => r.contractedCents != null && r.contractedCents !== r.billedCents);
  const count = (l: Light) => props.rows.filter((r) => r.light === l).length;
  const current = props.rows.find((r) => r.id === editing);
  const toggle = (id: string) => setOff((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const mount = () => start(async () => {
    const r = await mountBatch(props.insuranceId, chosen.map((c) => c.id));
    setNotice(r);
    if (r?.ok && r.batchId) router.push(`/financeiro/convenios/lote/${r.batchId}`);
  });
  return (
    <section className="card">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h2 className="h2 mb-0">{props.name}</h2>
        <span className="text-xs text-gray-500">{count("verde")} pronto(s) · {count("amarelo")} a conferir · {count("vermelho")} impedido(s)</span>
        {props.canWrite && (
          <span className="ml-auto flex flex-wrap items-center gap-2">
            {priceDiff.length > 0 && (
              <button className="btn-ghost" disabled={pending} onClick={() => window.confirm(`Faturar ${priceDiff.length} atendimento(s) pelo valor da tabela do convênio?`) && start(async () => setNotice(await applyTablePrice(priceDiff.map((r) => r.id))))}>
                Usar valor da tabela em {priceDiff.length}
              </button>
            )}
            <button className="btn" disabled={pending || !chosen.length} onClick={mount}>
              {pending ? "Aguarde…" : chosen.length ? `Montar lote com ${chosen.length} (${brl(chosen.reduce((s, r) => s + r.billedCents, 0))})` : "Nada pronto para o lote"}
            </button>
          </span>
        )}
      </div>
      <Notice s={notice} />
      <div className="overflow-x-auto">
        <table className="table">
          <thead><tr><th className="w-8"><span className="sr-only">Incluir no lote</span></th><th>Data</th><th>Paciente</th><th>Serviço</th><th className="text-right">Valor</th><th>Sinal</th><th>Pendências</th><th></th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>{props.canWrite && r.light === "verde" && <input type="checkbox" aria-label={`Incluir ${r.patient} de ${br(r.date)} no lote`} checked={!off.has(r.id)} onChange={() => toggle(r.id)} />}</td>
                <td className="whitespace-nowrap">{br(r.date)}</td>
                <td><Link href={`/pacientes/${r.patientId}`} className="font-medium hover:underline">{r.patient}</Link></td>
                <td>{r.service}<div className="text-[11px] text-gray-500">{r.professional}</div></td>
                <td className="whitespace-nowrap text-right">{brl(r.billedCents)}</td>
                <td><LightBadge light={r.light} /></td>
                <td className="text-xs"><IssueList issues={r.issues} /></td>
                <td>{props.canWrite && <button className="btn-ghost" onClick={() => setEditing(r.id)}>Conferir</button>}</td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={8} className="py-4 text-center text-gray-500">Nenhum atendimento com este sinal.</td></tr>}
          </tbody>
        </table>
      </div>
      {current && <CheckDialog key={current.id} row={current} isOwner={props.isOwner} onClose={() => setEditing(null)} />}
    </section>
  );
}

function IssueList({ issues }: { issues: Issue[] }) {
  if (!issues.length) return <span className="text-gray-400">nenhuma</span>;
  return (
    <ul className="space-y-0.5">
      {issues.map((i) => (
        <li key={i.code} className={i.level === "aviso" ? "text-gray-600" : i.reviewed ? "text-gray-400" : i.level === "vermelho" ? "text-red-700" : "text-amber-800"}>
          {i.message}{i.reviewed && i.level !== "aviso" && " (conferido)"}
        </li>
      ))}
    </ul>
  );
}

function CheckDialog({ row, isOwner, onClose }: { row: BillRow; isOwner: boolean; onClose: () => void }) {
  const [state, action, pending] = useActionState<BillingState, FormData>(saveBillingCheck, null);
  const [billed, setBilled] = useState(centsToInput(row.billedCents));
  const releasable = row.issues.filter((i) => !i.reviewed && (i.level === "amarelo" || (i.code === DEADLINE_CODE && isOwner)));
  const late = row.issues.some((i) => i.code === DEADLINE_CODE && !i.reviewed);
  return (
    <Modal title={`Conferir: ${row.patient}, ${br(row.date)}`} onClose={onClose} wide>
      <form onSubmit={keepValues(action)} className="grid gap-3 sm:grid-cols-2">
        <input type="hidden" name="id" value={row.id} />
        {row.issues.map((i) => <input key={i.code} type="hidden" name="codes" value={i.code} />)}
        <div className="flex flex-wrap items-start gap-2 rounded bg-gray-50 p-2 text-sm sm:col-span-2">
          <LightBadge light={row.light} />
          <div className="text-xs"><IssueList issues={row.issues} /></div>
        </div>
        <div>
          <label className="label" htmlFor="bc-guide">Nº da guia</label>
          <input className="input" id="bc-guide" name="guideNumber" defaultValue={row.guideNumber} />
        </div>
        <div>
          <label className="label" htmlFor="bc-auth">Nº da autorização (senha)</label>
          <input className="input" id="bc-auth" name="authorizationNumber" defaultValue={row.authorizationNumber} />
        </div>
        <div>
          <label className="label" htmlFor="bc-on">Autorizado em</label>
          <input className="input" id="bc-on" name="authorizedOn" type="date" defaultValue={row.authorizedOn} />
        </div>
        <div>
          <label className="label" htmlFor="bc-until">Autorização vale até</label>
          <input className="input" id="bc-until" name="authorizedUntil" type="date" defaultValue={row.authorizedUntil} />
        </div>
        <div>
          <label className="label" htmlFor="bc-billed">Valor a faturar (R$)</label>
          <input className="input" id="bc-billed" name="billed" inputMode="decimal" value={billed} onChange={(e) => setBilled(e.target.value)} />
          {row.contractedCents != null && toCents(billed) !== row.contractedCents && (
            <button type="button" className="mt-1 text-xs underline" onClick={() => setBilled(centsToInput(row.contractedCents))}>Usar o valor da tabela ({brl(row.contractedCents)})</button>
          )}
        </div>
        {row.requiredDocuments.length > 0 && (
          <fieldset>
            <legend className="label">Documentos exigidos em mãos</legend>
            {row.requiredDocuments.map((d) => (
              <label key={d} className="flex items-center gap-2 text-sm"><input type="checkbox" name="documents" value={d} defaultChecked={row.documents.includes(d)} /> {d}</label>
            ))}
          </fieldset>
        )}
        <label className="flex items-start gap-2 text-sm sm:col-span-2">
          <input className="mt-1" type="checkbox" name="applyAll" /> <span>Aplicar a autorização e os documentos aos outros atendimentos deste serviço que o paciente tem a faturar</span>
        </label>
        {releasable.length > 0 && (
          <div className="rounded border border-amber-200 bg-amber-50 p-2 text-sm sm:col-span-2">
            <label className="flex items-start gap-2"><input className="mt-1" type="checkbox" name="confirm" /> <span>Conferi e assumo: {releasable.map((i) => i.message).join("; ")}</span></label>
            <label className="label mt-2" htmlFor="bc-note">O que foi conferido</label>
            <input className="input" id="bc-note" name="reviewNote" defaultValue={row.reviewNote} placeholder="Ex.: confirmado por telefone com o convênio" />
          </div>
        )}
        {late && !isOwner && <p className="text-xs text-red-700 sm:col-span-2">Prazo vencido: só o proprietário pode liberar.</p>}
        {row.reviewedByName && <p className="text-xs text-gray-500 sm:col-span-2">Última conferência: {row.reviewedByName}{row.reviewNote && ` (${row.reviewNote})`}</p>}
        <p className="text-xs text-gray-500 sm:col-span-2">
          Carteirinha se corrige na <Link className="underline" href={`/pacientes/${row.patientId}/editar`}>ficha do paciente</Link>; preço e regras, em <Link className="underline" href="/configuracoes?aba=convenios">Configurações</Link>.
        </p>
        <div className="sm:col-span-2"><Notice s={state} /></div>
        <div className="flex gap-2 sm:col-span-2">
          <button className="btn" disabled={pending}>{pending ? "Salvando…" : "Salvar conferência"}</button>
          <button type="button" className="btn-ghost px-3 text-sm" onClick={onClose}>Fechar</button>
        </div>
      </form>
    </Modal>
  );
}

/* ---------------- Lote ---------------- */

export function BatchActions(props: { batchId: string; status: "ABERTO" | "ENVIADO" | "CANCELADO"; today: string; dueDate: string; items: ReceiptRow[]; hasReceipts: boolean }) {
  const [dialog, setDialog] = useState<"send" | "receive" | null>(null);
  const [notice, setNotice] = useState<BillingState>(null);
  const [pending, start] = useTransition();
  const close = () => setDialog(null);
  if (props.status === "CANCELADO") return null;
  return (
    <span className="flex flex-wrap items-center gap-2 print:hidden">
      {props.status === "ABERTO" && <button className="btn" onClick={() => setDialog("send")}>Registrar envio</button>}
      {props.status === "ENVIADO" && props.items.length > 0 && <button className="btn" onClick={() => setDialog("receive")}>Registrar recebimento</button>}
      {!props.hasReceipts && (
        <button className="btn-ghost" disabled={pending} onClick={() => window.confirm("Cancelar este lote? Os atendimentos voltam para A faturar.") && start(async () => setNotice(await undoBatch(props.batchId)))}>Cancelar lote</button>
      )}
      <Notice s={notice} />
      {dialog === "send" && <SendDialog {...props} onClose={close} />}
      {dialog === "receive" && <ReceiptDialog {...props} onClose={close} />}
    </span>
  );
}

function SendDialog(props: { batchId: string; today: string; dueDate: string; onClose: () => void }) {
  const [state, action, pending] = useActionState<BillingState, FormData>(markBatchSent, null);
  useCloseOnOk(state, props.onClose);
  return (
    <Modal title="Registrar envio ao convênio" onClose={props.onClose}>
      <form onSubmit={keepValues(action)} className="grid gap-3 sm:grid-cols-2">
        <input type="hidden" name="batchId" value={props.batchId} />
        <p className="rounded bg-gray-50 p-2 text-xs text-gray-600 sm:col-span-2">O envio é feito por você no portal do convênio. Aqui o sistema confere tudo de novo, trava o lote e lança o valor em contas a receber.</p>
        <div><label className="label" htmlFor="sb-at">Enviado em</label><input className="input" id="sb-at" name="sentAt" type="date" max={props.today} defaultValue={props.today} required /></div>
        <div><label className="label" htmlFor="sb-due">Previsão de pagamento</label><input className="input" id="sb-due" name="dueDate" type="date" defaultValue={props.dueDate} /></div>
        <div className="sm:col-span-2"><label className="label" htmlFor="sb-prot">Protocolo do convênio</label><input className="input" id="sb-prot" name="protocol" /></div>
        <div className="sm:col-span-2"><Notice s={state} /></div>
        <div className="flex gap-2 sm:col-span-2">
          <button className="btn" disabled={pending}>{pending ? "Conferindo…" : "Registrar envio"}</button>
          <button type="button" className="btn-ghost px-3 text-sm" onClick={props.onClose}>Voltar</button>
        </div>
      </form>
    </Modal>
  );
}

export type ReceiptRow = { claimId: string; patient: string; date: string; service: string; openCents: number };

function ReceiptDialog(props: { batchId: string; today: string; items: ReceiptRow[]; onClose: () => void }) {
  const [state, action, pending] = useActionState<BillingState, FormData>(saveReceipt, null);
  const [paid, setPaid] = useState<Record<string, string>>(() => Object.fromEntries(props.items.map((i) => [i.claimId, centsToInput(i.openCents)])));
  const [glosa, setGlosa] = useState<Record<string, string>>({});
  useCloseOnOk(state, props.onClose);
  const total = props.items.reduce((s, i) => s + toCents(paid[i.claimId] ?? ""), 0);
  const fill = (f: (i: ReceiptRow) => string) => setPaid(Object.fromEntries(props.items.map((i) => [i.claimId, f(i)])));
  return (
    <Modal title="Registrar recebimento do convênio" onClose={props.onClose} wide>
      <form onSubmit={keepValues(action)} className="grid gap-3 sm:grid-cols-3">
        <input type="hidden" name="batchId" value={props.batchId} />
        <div><label className="label" htmlFor="rc-at">Recebido em</label><input className="input" id="rc-at" name="receivedAt" type="date" max={props.today} defaultValue={props.today} required /></div>
        <div><label className="label" htmlFor="rc-m">Forma</label><input className="input" id="rc-m" name="method" defaultValue="Transferência" /></div>
        <div><label className="label" htmlFor="rc-r">Nº do demonstrativo</label><input className="input" id="rc-r" name="reference" /></div>
        <p className="text-xs text-gray-600 sm:col-span-3">
          Copie do demonstrativo o que o convênio pagou em cada atendimento. O que ficar menor e sem glosa informada aparece como pago parcial.{" "}
          <button type="button" className="underline" onClick={() => fill((i) => centsToInput(i.openCents))}>Pagou tudo</button>{" · "}
          <button type="button" className="underline" onClick={() => fill(() => "")}>Limpar valores</button>
        </p>
        <div className="space-y-2 sm:col-span-3">
          {props.items.map((i) => {
            const left = i.openCents - toCents(paid[i.claimId] ?? "");
            return (
              <div key={i.claimId} className="grid grid-cols-2 items-end gap-2 border-b border-gray-100 pb-2 sm:grid-cols-[1fr_7rem_7rem_11rem]">
                <input type="hidden" name="claimId" value={i.claimId} />
                <div className="col-span-2 text-sm sm:col-span-1"><span className="font-medium">{i.patient}</span><div className="text-xs text-gray-500">{br(i.date)} · {i.service} · em aberto {brl(i.openCents)}</div></div>
                <div><label className="label" htmlFor={`p-${i.claimId}`}>Pago (R$)</label><input className="input" id={`p-${i.claimId}`} name={`paid_${i.claimId}`} inputMode="decimal" value={paid[i.claimId] ?? ""} onChange={(e) => setPaid({ ...paid, [i.claimId]: e.target.value })} /></div>
                {left > 0 && (
                  <>
                    <div>
                      <label className="label" htmlFor={`g-${i.claimId}`}>Glosa (R$)</label>
                      <input className="input" id={`g-${i.claimId}`} name={`glosa_${i.claimId}`} inputMode="decimal" placeholder={centsToInput(left)} value={glosa[i.claimId] ?? ""} onChange={(e) => setGlosa({ ...glosa, [i.claimId]: e.target.value })} />
                    </div>
                    <div className="col-span-2 sm:col-span-1">
                      <label className="label" htmlFor={`m-${i.claimId}`}>Motivo da glosa</label>
                      <select className="input" id={`m-${i.claimId}`} name={`reason_${i.claimId}`} defaultValue=""><option value="">Sem glosa</option>{GLOSA_REASONS.map((r) => <option key={r}>{r}</option>)}</select>
                    </div>
                  </>
                )}
              </div>
            );
          })}
        </div>
        <p className="text-sm sm:col-span-3">Total recebido: <strong>{brl(total)}</strong>. Confira se é igual ao depósito.</p>
        <div className="sm:col-span-3"><Notice s={state} /></div>
        <div className="flex gap-2 sm:col-span-3">
          <button className="btn" disabled={pending}>{pending ? "Salvando…" : "Registrar recebimento"}</button>
          <button type="button" className="btn-ghost px-3 text-sm" onClick={props.onClose}>Voltar</button>
        </div>
      </form>
    </Modal>
  );
}

export function DropClaimButton({ claimId }: { claimId: string }) {
  return <ActionButton label="Retirar" confirm="Retirar este atendimento do lote?" run={() => dropClaim(claimId)} />;
}
export function UndoReceiptButton({ receiptId }: { receiptId: string }) {
  return <ActionButton label="Estornar" confirm="Estornar este recebimento? O valor sai do caixa e volta a ficar em aberto." run={() => undoReceipt(receiptId)} />;
}
function ActionButton(props: { label: string; confirm: string; run: () => Promise<BillingState> }) {
  const [notice, setNotice] = useState<BillingState>(null);
  const [pending, start] = useTransition();
  return (
    <>
      <button className="btn-ghost print:hidden" disabled={pending} onClick={() => window.confirm(props.confirm) && start(async () => setNotice(await props.run()))}>{props.label}</button>
      {notice && !notice.ok && <Notice s={notice} />}
    </>
  );
}

/* ---------------- Glosa ---------------- */

export type GlosaRow = { claimId: string; patient: string; date: string; leftCents: number; openCents: number; reason: string | null; status: "IDENTIFICADA" | "EM_RECURSO" | "ACEITA" | null; note: string | null };

export function GlosaButton({ row }: { row: GlosaRow }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="btn-ghost print:hidden" onClick={() => setOpen(true)}>{row.status ? "Tratar glosa" : "Informar glosa"}</button>
      {open && <GlosaDialog row={row} onClose={() => setOpen(false)} />}
    </>
  );
}

function GlosaDialog({ row, onClose }: { row: GlosaRow; onClose: () => void }) {
  const [state, action, pending] = useActionState<BillingState, FormData>(saveGlosa, null);
  useCloseOnOk(state, onClose);
  return (
    <Modal title={`Glosa: ${row.patient}, ${br(row.date)}`} onClose={onClose}>
      <form onSubmit={keepValues(action)} className="grid gap-3 sm:grid-cols-2">
        <input type="hidden" name="claimId" value={row.claimId} />
        <div>
          <label className="label" htmlFor="gl-v">Valor glosado (R$)</label>
          <input className="input" id="gl-v" name="amount" inputMode="decimal" defaultValue={centsToInput(row.openCents || row.leftCents)} />
          <p className="mt-0.5 text-[11px] text-gray-500">Em aberto: {brl(row.leftCents)}. Zero retira a glosa.</p>
        </div>
        <div>
          <label className="label" htmlFor="gl-r">Motivo</label>
          <select className="input" id="gl-r" name="reason" defaultValue={row.reason ?? ""}><option value="">Selecione…</option>{GLOSA_REASONS.map((r) => <option key={r}>{r}</option>)}</select>
        </div>
        <fieldset className="sm:col-span-2">
          <legend className="label">Andamento</legend>
          <div className="flex flex-wrap gap-3 text-sm">
            {Object.entries(GLOSA_STATUS_LABEL).map(([k, l]) => <label key={k} className="flex items-center gap-1"><input type="radio" name="status" value={k} defaultChecked={(row.status ?? "IDENTIFICADA") === k} /> {l}</label>)}
          </div>
          <p className="mt-1 text-[11px] text-gray-500">Glosa aceita sai de contas a receber. Se o convênio pagar depois, registre como recebimento do lote.</p>
        </fieldset>
        <div className="sm:col-span-2"><label className="label" htmlFor="gl-n">Observações do recurso</label><textarea className="input" id="gl-n" name="note" rows={2} maxLength={500} defaultValue={row.note ?? ""} /></div>
        <div className="sm:col-span-2"><Notice s={state} /></div>
        <div className="flex gap-2 sm:col-span-2">
          <button className="btn" disabled={pending}>{pending ? "Salvando…" : "Salvar"}</button>
          <button type="button" className="btn-ghost px-3 text-sm" onClick={onClose}>Fechar</button>
        </div>
      </form>
    </Modal>
  );
}
