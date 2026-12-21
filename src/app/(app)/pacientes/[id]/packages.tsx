"use client";
import { keepValues } from "@/lib/keep-form";
import { useActionState, useEffect, useState, useTransition } from "react";
import { Modal } from "../../agenda/dialogs";
import { cancelPackage, editPackage, openPackage, type PackageState } from "../../actions/packages";

type Opt = { id: string; name: string };
export type PlanOpt = Opt & { serviceId: string; sessions: number; price: string; validityDays: number | null };

/** Botão "Abrir pacote / autorização" com o formulário. */
export function OpenPackageButton(props: {
  patientId: string; today: string; plans: PlanOpt[]; services: Opt[]; professionals: Opt[]; providers: Opt[];
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="btn" onClick={() => setOpen(true)}>+ Abrir pacote / autorização</button>
      {open && <OpenPackageDialog {...props} onClose={() => setOpen(false)} />}
    </>
  );
}

function OpenPackageDialog(props: {
  patientId: string; today: string; plans: PlanOpt[]; services: Opt[]; professionals: Opt[]; providers: Opt[]; onClose: () => void;
}) {
  const [state, action, pending] = useActionState<PackageState, FormData>(openPackage, null);
  const [origin, setOrigin] = useState<"PARTICULAR" | "CONVENIO" | "CORTESIA">("PARTICULAR");
  const [v, setV] = useState({ planId: "", serviceId: "", sessionsTotal: "", price: "", expiresOn: "" });
  const { onClose } = props;
  useEffect(() => {
    if (state?.ok) {
      const t = setTimeout(onClose, 1200);
      return () => clearTimeout(t);
    }
  }, [state, onClose]);
  const choosePlan = (id: string) => {
    const p = props.plans.find((x) => x.id === id);
    if (!p) return setV({ ...v, planId: "" });
    const exp = p.validityDays ? new Date(Date.parse(`${props.today}T12:00:00Z`) + p.validityDays * 86_400_000).toISOString().slice(0, 10) : "";
    setV({ planId: id, serviceId: p.serviceId, sessionsTotal: String(p.sessions), price: p.price, expiresOn: exp });
  };
  return (
    <Modal title="Abrir pacote ou autorização de sessões" onClose={props.onClose} wide>
      <form onSubmit={keepValues(action)} className="grid gap-3 sm:grid-cols-2">
        <input type="hidden" name="patientId" value={props.patientId} />
        <div className="sm:col-span-2">
          <span className="label">Origem</span>
          <div className="flex flex-wrap gap-3 text-sm">
            {([["PARTICULAR", "Pacote particular (pago)"], ["CONVENIO", "Autorização do convênio"], ["CORTESIA", "Cortesia / sem custo"]] as const).map(([k, l]) => (
              <label key={k} className="flex items-center gap-1">
                <input type="radio" name="origin" value={k} checked={origin === k} onChange={() => setOrigin(k)} /> {l}
              </label>
            ))}
          </div>
        </div>
        {origin === "PARTICULAR" && props.plans.length > 0 && (
          <div className="sm:col-span-2">
            <label className="label" htmlFor="pk-plan">Pacote do catálogo</label>
            <select className="input" id="pk-plan" name="planId" value={v.planId} onChange={(e) => choosePlan(e.target.value)}>
              <option value="">Personalizado</option>
              {props.plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </div>
        )}
        <div>
          <label className="label" htmlFor="pk-service">Serviço *</label>
          <select className="input" id="pk-service" name="serviceId" value={v.serviceId} onChange={(e) => setV({ ...v, serviceId: e.target.value })} required>
            <option value="">Selecione…</option>
            {props.services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="pk-sessions">Sessões liberadas *</label>
          <input className="input" id="pk-sessions" name="sessionsTotal" type="number" min={1} max={500} value={v.sessionsTotal} onChange={(e) => setV({ ...v, sessionsTotal: e.target.value })} required />
        </div>
        {origin === "CONVENIO" && (
          <>
            <div>
              <label className="label" htmlFor="pk-ins">Convênio *</label>
              <select className="input" id="pk-ins" name="insuranceId" required>
                <option value="">Selecione…</option>
                {props.providers.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="pk-auth">Nº da guia / senha</label>
              <input className="input" id="pk-auth" name="authorization" />
            </div>
          </>
        )}
        {origin === "PARTICULAR" && (
          <>
            <div>
              <label className="label" htmlFor="pk-price">Valor total (R$)</label>
              <input className="input" id="pk-price" name="price" inputMode="decimal" placeholder="0,00" value={v.price} onChange={(e) => setV({ ...v, price: e.target.value })} />
            </div>
            <div>
              <label className="label" htmlFor="pk-inst">Parcelas</label>
              <input className="input" id="pk-inst" name="installments" type="number" min={1} max={24} defaultValue={1} />
            </div>
            <div>
              <label className="label" htmlFor="pk-due">1º vencimento</label>
              <input className="input" id="pk-due" name="firstDue" type="date" defaultValue={props.today} />
            </div>
            <div>
              <label className="label" htmlFor="pk-method">Forma de pagamento</label>
              <input className="input" id="pk-method" name="method" list="pk-methods" placeholder="PIX, cartão, boleto…" />
              <datalist id="pk-methods"><option value="PIX" /><option value="Cartão de crédito" /><option value="Cartão de débito" /><option value="Dinheiro" /><option value="Boleto" /></datalist>
            </div>
          </>
        )}
        <div>
          <label className="label" htmlFor="pk-start">Início *</label>
          <input className="input" id="pk-start" name="startsOn" type="date" defaultValue={props.today} required />
        </div>
        <div>
          <label className="label" htmlFor="pk-exp">Validade</label>
          <input className="input" id="pk-exp" name="expiresOn" type="date" value={v.expiresOn} onChange={(e) => setV({ ...v, expiresOn: e.target.value })} />
        </div>
        <div>
          <label className="label" htmlFor="pk-prof">Profissional (opcional)</label>
          <select className="input" id="pk-prof" name="professionalId" defaultValue="">
            <option value="">Qualquer</option>
            {props.professionals.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </div>
        <label className="flex items-center gap-2 self-end text-sm">
          <input type="checkbox" name="noShowConsumes" defaultChecked /> Falta não reposta consome sessão
        </label>
        <div className="sm:col-span-2">
          <label className="label" htmlFor="pk-notes">Observações</label>
          <input className="input" id="pk-notes" name="notes" />
        </div>
        {state && <p className={`text-sm sm:col-span-2 ${state.ok ? "text-lime-700" : "text-red-600"}`}>{state.message}</p>}
        <div className="flex gap-2 sm:col-span-2">
          <button className="btn" disabled={pending}>{pending ? "Salvando…" : "Abrir pacote"}</button>
          <button type="button" className="btn-ghost px-3 text-sm" onClick={props.onClose}>Cancelar</button>
        </div>
      </form>
    </Modal>
  );
}

/** Editar (sessões liberadas, validade…) e cancelar um pacote. */
export function PackageActions(props: {
  pkg: { id: string; sessionsTotal: number; expiresOn: string; authorization: string; noShowConsumes: boolean; notes: string };
  canCancel: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [notice, setNotice] = useState<PackageState>(null);
  const [pending, start] = useTransition();
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <button className="btn-ghost" onClick={() => setEditing(true)}>Ajustar</button>
      {props.canCancel && (
        <button
          className="btn-ghost"
          disabled={pending}
          onClick={() => window.confirm("Cancelar este pacote? Parcelas ainda não recebidas serão canceladas.") && start(async () => setNotice(await cancelPackage(props.pkg.id)))}
        >
          Cancelar
        </button>
      )}
      {notice && <span className={`text-xs ${notice.ok ? "text-lime-700" : "text-red-600"}`}>{notice.message}</span>}
      {editing && <EditPackageDialog pkg={props.pkg} onClose={() => setEditing(false)} />}
    </span>
  );
}

function EditPackageDialog(props: { pkg: { id: string; sessionsTotal: number; expiresOn: string; authorization: string; noShowConsumes: boolean; notes: string }; onClose: () => void }) {
  const [state, action, pending] = useActionState<PackageState, FormData>(editPackage, null);
  const { onClose } = props;
  useEffect(() => {
    if (state?.ok) {
      const t = setTimeout(onClose, 900);
      return () => clearTimeout(t);
    }
  }, [state, onClose]);
  const p = props.pkg;
  return (
    <Modal title="Ajustar pacote" onClose={props.onClose}>
      <form onSubmit={keepValues(action)} className="grid gap-3 sm:grid-cols-2">
        <input type="hidden" name="id" value={p.id} />
        <div>
          <label className="label" htmlFor="ep-total">Sessões liberadas</label>
          <input className="input" id="ep-total" name="sessionsTotal" type="number" min={1} max={500} defaultValue={p.sessionsTotal} required />
          <p className="mt-0.5 text-[11px] text-gray-500">Ex.: o convênio autorizou mais sessões.</p>
        </div>
        <div>
          <label className="label" htmlFor="ep-exp">Validade</label>
          <input className="input" id="ep-exp" name="expiresOn" type="date" defaultValue={p.expiresOn} />
        </div>
        <div>
          <label className="label" htmlFor="ep-auth">Nº da guia / senha</label>
          <input className="input" id="ep-auth" name="authorization" defaultValue={p.authorization} />
        </div>
        <label className="flex items-center gap-2 self-end text-sm">
          <input type="checkbox" name="noShowConsumes" defaultChecked={p.noShowConsumes} /> Falta não reposta consome sessão
        </label>
        <div className="sm:col-span-2">
          <label className="label" htmlFor="ep-notes">Observações</label>
          <input className="input" id="ep-notes" name="notes" defaultValue={p.notes} />
        </div>
        {state && <p className={`text-sm sm:col-span-2 ${state.ok ? "text-lime-700" : "text-red-600"}`}>{state.message}</p>}
        <div className="flex gap-2 sm:col-span-2">
          <button className="btn" disabled={pending}>{pending ? "Salvando…" : "Salvar"}</button>
          <button type="button" className="btn-ghost px-3 text-sm" onClick={props.onClose}>Fechar</button>
        </div>
      </form>
    </Modal>
  );
}
