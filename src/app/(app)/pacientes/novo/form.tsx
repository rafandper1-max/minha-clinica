"use client";
import { keepValues } from "@/lib/keep-form";
import { createContext, useActionState, useContext } from "react";
import Link from "next/link";
import { createPatient, updatePatient } from "../../actions/patients";

export type PatientInitial = Record<string, string | boolean | undefined>;
const Initial = createContext<PatientInitial>({});

type FieldProps = { name: string; label: string; type?: string; span?: number } & Pick<React.InputHTMLAttributes<HTMLInputElement>, "required" | "inputMode" | "placeholder" | "autoComplete" | "maxLength">;

function Field({ name, label, type = "text", span = 1, ...rest }: FieldProps) {
  const init = useContext(Initial);
  return (
    <div className={span === 2 ? "md:col-span-2" : ""}>
      <label className="label" htmlFor={name}>{label}</label>
      <input className="input" id={name} name={name} type={type} defaultValue={(init[name] as string | undefined) ?? ""} {...rest} />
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
    <form onSubmit={keepValues(action)} className="space-y-4">
      {patientId && <input type="hidden" name="id" value={patientId} />}
      {state?.duplicate && <input type="hidden" name="ignorarDuplicado" value="1" />}
      <section className="card grid gap-3 md:grid-cols-2">
        <h2 className="h2 md:col-span-2">Dados pessoais</h2>
        <Field name="name" label="Nome completo *" span={2} required autoComplete="off" />
        <Field name="cpf" label="CPF" inputMode="numeric" placeholder="000.000.000-00" maxLength={14} />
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
        <Field name="telefone" label="Telefone" type="tel" inputMode="tel" placeholder="(16) 3333-3333" />
        <Field name="whatsapp" label="WhatsApp" type="tel" inputMode="tel" placeholder="(16) 99999-9999" />
        <Field name="instagram" label="Instagram (@)" placeholder="@usuario" />
      </section>
      <section className="card grid gap-3 md:grid-cols-2">
        <h2 className="h2 md:col-span-2">Responsável</h2>
        <Field name="respNome" label="Nome" />
        <Field name="respParentesco" label="Parentesco" />
        <Field name="respCpf" label="CPF" inputMode="numeric" placeholder="000.000.000-00" maxLength={14} />
        <Field name="respTelefone" label="Telefone" type="tel" inputMode="tel" placeholder="(16) 99999-9999" />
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
      <div className="sticky bottom-0 z-10 -mx-3 border-t border-gray-200 bg-white/95 px-3 py-3 backdrop-blur sm:-mx-4 sm:px-4">
        {state?.error && <p role="alert" className={`mb-2 rounded p-2 text-sm ${state.duplicate ? "bg-amber-50 text-amber-800" : "bg-red-50 text-red-700"}`}>{state.error}</p>}
        <div className="flex flex-wrap items-center gap-2">
          <button className="btn" disabled={pending}>{pending ? "Salvando…" : patientId ? "Salvar alterações" : "Salvar paciente"}</button>
          <Link className="btn-ghost px-3 py-1.5 text-sm" href={patientId ? `/pacientes/${patientId}` : "/pacientes"}>Cancelar</Link>
          {patientId ? <span className="text-xs text-gray-500">As alterações ficam registradas na auditoria.</span> : <span className="text-xs text-gray-500">Só o nome é obrigatório; o resto pode ser completado depois.</span>}
        </div>
      </div>
    </form>
    </Initial.Provider>
  );
}
