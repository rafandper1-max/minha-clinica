"use client";
import { createContext, useActionState, useContext } from "react";
import Link from "next/link";
import { createPatient, updatePatient } from "../../actions/patients";

export type PatientInitial = Record<string, string | boolean | undefined>;
const Initial = createContext<PatientInitial>({});

function Field({ name, label, type = "text", span = 1 }: { name: string; label: string; type?: string; span?: number }) {
  const init = useContext(Initial);
  return (
    <div className={span === 2 ? "md:col-span-2" : ""}>
      <label className="label" htmlFor={name}>{label}</label>
      <input className="input" id={name} name={name} type={type} defaultValue={(init[name] as string | undefined) ?? ""} />
    </div>
  );
}

function Check({ name, children }: { name: string; children: React.ReactNode }) {
  const init = useContext(Initial);
  return <label className="flex items-center gap-2 text-sm"><input type="checkbox" name={name} defaultChecked={!!init[name]} /> {children}</label>;
}

/** Formulário de paciente: cadastro novo ou edição (quando recebe patientId e initial). */
export function PatientForm({ providers, sources = [], patientId, initial = {} }: { providers: { id: string; name: string }[]; sources?: string[]; patientId?: string; initial?: PatientInitial }) {
  const [state, action, pending] = useActionState(patientId ? updatePatient : createPatient, null);
  return (
    <Initial.Provider value={initial}>
    <form action={action} className="space-y-4">
      {patientId && <input type="hidden" name="id" value={patientId} />}
      <section className="card grid gap-3 md:grid-cols-2">
        <h2 className="h2 md:col-span-2">Dados pessoais</h2>
        <Field name="name" label="Nome completo *" span={2} />
        <Field name="cpf" label="CPF" />
        <Field name="rg" label="RG" />
        <Field name="birthDate" label="Data de nascimento" type="date" />
        <Field name="email" label="E-mail" type="email" />
        <Field name="address" label="Endereço" span={2} />
        <div>
          <label className="label" htmlFor="source">Como conheceu a clínica</label>
          <select className="input" id="source" name="source" defaultValue={(initial.source as string) ?? ""}>
            <option value="">Não informado</option>
            {[...sources, ...(initial.source && !sources.includes(initial.source as string) ? [initial.source as string] : [])].map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
      </section>
      <section className="card grid gap-3 md:grid-cols-3">
        <h2 className="h2 md:col-span-3">Contatos (usados para reconhecer o paciente)</h2>
        <Field name="telefone" label="Telefone" />
        <Field name="whatsapp" label="WhatsApp" />
        <Field name="instagram" label="Instagram (@)" />
      </section>
      <section className="card grid gap-3 md:grid-cols-2">
        <h2 className="h2 md:col-span-2">Responsável</h2>
        <Field name="respNome" label="Nome" />
        <Field name="respParentesco" label="Parentesco" />
        <Field name="respCpf" label="CPF" />
        <Field name="respTelefone" label="Telefone" />
        <Check name="respLegal">Responsável legal</Check>
        <Check name="respFinanceiro">Responsável financeiro</Check>
      </section>
      <section className="card grid gap-3 md:grid-cols-2">
        <h2 className="h2 md:col-span-2">Convênio</h2>
        <div>
          <label className="label" htmlFor="convenioId">Convênio</label>
          <select className="input" id="convenioId" name="convenioId" defaultValue={(initial.convenioId as string) ?? ""}>
            <option value="">Particular / nenhum</option>
            {providers.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </div>
        <Field name="plano" label="Plano" />
        <Field name="carteirinha" label="Número da carteirinha" />
        <Field name="validade" label="Validade" type="date" />
      </section>
      <section className="card space-y-3">
        <h2 className="h2">Observações</h2>
        <div>
          <label className="label" htmlFor="alerts">Observações importantes (aparecem em destaque na ficha)</label>
          <input className="input" id="alerts" name="alerts" defaultValue={(initial.alerts as string) ?? ""} />
        </div>
        <div>
          <label className="label" htmlFor="notes">Outras observações</label>
          <textarea className="input" id="notes" name="notes" rows={3} defaultValue={(initial.notes as string) ?? ""} />
        </div>
        <Check name="consentLgpd">Paciente ou responsável assinou o termo de consentimento LGPD</Check>
      </section>
      {state?.error && <p className="text-sm text-red-600">{state.error}</p>}
      <div className="flex items-center gap-2">
        <button className="btn" disabled={pending}>{pending ? "Salvando…" : patientId ? "Salvar alterações" : "Salvar paciente"}</button>
        {patientId && <Link className="btn-ghost px-3 py-1.5 text-sm" href={`/pacientes/${patientId}`}>Cancelar</Link>}
        {patientId && <span className="text-xs text-gray-500">As alterações ficam registradas na auditoria.</span>}
      </div>
    </form>
    </Initial.Provider>
  );
}
