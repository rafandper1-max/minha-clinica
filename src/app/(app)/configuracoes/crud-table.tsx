"use client";
import { keepValues } from "@/lib/keep-form";
import { useActionState, useEffect, useState, useTransition } from "react";
import { Modal } from "../agenda/dialogs";
import type { SetupState } from "../actions/setup";

export type FieldDef = {
  name: string;
  label: string;
  type?: "text" | "email" | "number" | "money" | "color" | "select" | "textarea" | "checks";
  options?: { value: string; label: string }[];
  required?: boolean;
  help?: string;
  placeholder?: string;
  wide?: boolean;
  /** Mostra o campo só quando outro campo tem um destes valores. */
  showIf?: { field: string; values: string[] };
};

export type Row = {
  id: string;
  active: boolean;
  cells: React.ReactNode[];
  values: Record<string, string>;
  /** Motivo para não permitir editar/desativar esta linha (ex.: proprietário). */
  locked?: string;
  /** Botões que não fazem sentido nesta linha (rótulo de um "extra", ou "toggle" para Desativar/Reativar) */
  hide?: string[];
};

type Extra = { label: string; confirm: string; action: (id: string) => Promise<SetupState> };

export function CrudTable(props: {
  title: string;
  description?: string;
  noun: string; // "sala", "serviço"…
  columns: string[];
  rows: Row[];
  fields: FieldDef[];
  save: (prev: SetupState, form: FormData) => Promise<SetupState>;
  toggle: (id: string) => Promise<SetupState>;
  extra?: Extra[];
  canCreate?: boolean;
  createLabel?: string;
}) {
  const [editing, setEditing] = useState<Row | "new" | null>(null);
  const [showInactive, setShowInactive] = useState(false);
  const [notice, setNotice] = useState<SetupState>(null);
  const [pending, start] = useTransition();
  const rows = props.rows.filter((r) => showInactive || r.active);
  const inactive = props.rows.length - props.rows.filter((r) => r.active).length;

  const run = (fn: () => Promise<SetupState>) =>
    start(async () => {
      setNotice(await fn());
    });

  return (
    <section className="card">
      <div className="mb-3 flex flex-wrap items-start gap-3">
        <div className="flex-1">
          <h2 className="text-base font-semibold">{props.title}</h2>
          {props.description && <p className="text-xs text-gray-500">{props.description}</p>}
        </div>
        {inactive > 0 && (
          <label className="flex items-center gap-1.5 text-xs text-gray-600">
            <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} />
            mostrar inativos ({inactive})
          </label>
        )}
        {props.canCreate !== false && (
          <button className="btn" onClick={() => { setNotice(null); setEditing("new"); }}>{props.createLabel ?? `+ Novo(a) ${props.noun}`}</button>
        )}
      </div>

      {notice && (
        <p className={`mb-3 rounded-md px-3 py-2 text-sm ${notice.ok ? "bg-lime-50 text-lime-800" : "bg-red-50 text-red-700"}`}>
          {notice.message}
          <button className="ml-2 text-xs underline" onClick={() => setNotice(null)}>ok</button>
        </p>
      )}

      <div className="overflow-x-auto">
        <table className="table">
          <thead>
            <tr>{props.columns.map((c) => <th key={c}>{c}</th>)}<th>Situação</th><th className="w-1" /></tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className={r.active ? "" : "text-gray-400"}>
                {r.cells.map((c, i) => <td key={i}>{c}</td>)}
                <td>
                  <span className={`rounded px-1.5 py-0.5 text-xs ${r.active ? "bg-lime-50 text-lime-800" : "bg-gray-100 text-gray-500"}`}>
                    {r.active ? "Ativo" : "Inativo"}
                  </span>
                </td>
                <td className="whitespace-nowrap">
                  {r.locked ? (
                    <span className="text-xs text-gray-400" title={r.locked}>🔒</span>
                  ) : (
                    <div className="flex gap-1">
                      <button className="btn-ghost" onClick={() => { setNotice(null); setEditing(r); }}>Editar</button>
                      {props.extra?.filter((x) => !r.hide?.includes(x.label)).map((x) => (
                        <button
                          key={x.label}
                          className="btn-ghost"
                          disabled={pending}
                          onClick={() => window.confirm(x.confirm) && run(() => x.action(r.id))}
                        >
                          {x.label}
                        </button>
                      ))}
                      {!r.hide?.includes("toggle") && <button
                        className="btn-ghost"
                        disabled={pending}
                        onClick={() =>
                          window.confirm(
                            r.active
                              ? `Desativar este(a) ${props.noun}? Ele(a) deixa de aparecer para novos cadastros e agendamentos, mas todo o histórico é mantido. Você pode reativar depois.`
                              : `Reativar este(a) ${props.noun}?`,
                          ) && run(() => props.toggle(r.id))
                        }
                      >
                        {r.active ? "Desativar" : "Reativar"}
                      </button>}
                    </div>
                  )}
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr><td colSpan={props.columns.length + 2} className="py-6 text-center text-gray-500">Nada cadastrado ainda.</td></tr>
            )}
          </tbody>
        </table>
      </div>

      {editing && (
        <EditDialog
          title={editing === "new" ? `${props.createLabel?.replace(/^\+\s*/, "") ?? `Novo(a) ${props.noun}`}` : `Editar ${props.noun}`}
          fields={props.fields}
          values={editing === "new" ? {} : editing.values}
          id={editing === "new" ? undefined : editing.id}
          save={props.save}
          onClose={() => setEditing(null)}
          onSaved={(s) => { setNotice(s); setEditing(null); }}
        />
      )}
    </section>
  );
}

function EditDialog(props: {
  title: string;
  fields: FieldDef[];
  values: Record<string, string>;
  id?: string;
  save: (prev: SetupState, form: FormData) => Promise<SetupState>;
  onClose: () => void;
  onSaved: (s: SetupState) => void;
}) {
  const [state, action, pending] = useActionState(props.save, null);
  const [vals, setVals] = useState<Record<string, string>>(() => {
    const v: Record<string, string> = {};
    for (const f of props.fields) v[f.name] = props.values[f.name] ?? (f.type === "color" ? "#2EAAF5" : f.type === "select" && f.required ? (f.options?.[0]?.value ?? "") : "");
    return v;
  });
  const { onSaved } = props;
  useEffect(() => {
    if (state?.ok) onSaved(state);
  }, [state, onSaved]);
  const visible = (f: FieldDef) => !f.showIf || f.showIf.values.includes(vals[f.showIf.field] ?? "");
  const set = (name: string, value: string) => setVals((v) => ({ ...v, [name]: value }));
  return (
    <Modal title={props.title} onClose={props.onClose}>
      <form onSubmit={keepValues(action)} className="grid gap-3 sm:grid-cols-2">
        {props.id && <input type="hidden" name="id" value={props.id} />}
        {props.fields.filter(visible).map((f) => (
          <div key={f.name} className={f.wide || f.type === "textarea" || f.type === "checks" ? "sm:col-span-2" : ""}>
            <label className="label" htmlFor={`f-${f.name}`}>{f.label}{f.required && " *"}</label>
            {f.type === "select" ? (
              <select className="input" id={`f-${f.name}`} name={f.name} value={vals[f.name]} onChange={(e) => set(f.name, e.target.value)} required={f.required}>
                {!f.required && <option value="">—</option>}
                {f.options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            ) : f.type === "checks" ? (
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                <input type="hidden" name={f.name} value={vals[f.name]} />
                {f.options?.map((o) => {
                  const on = vals[f.name].split(",").includes(o.value);
                  return (
                    <label key={o.value} className="flex items-center gap-1.5">
                      <input
                        type="checkbox" checked={on}
                        onChange={() => {
                          const cur = vals[f.name].split(",").filter(Boolean);
                          set(f.name, (on ? cur.filter((x) => x !== o.value) : [...cur, o.value]).join(","));
                        }}
                      />
                      {o.label}
                    </label>
                  );
                })}
              </div>
            ) : f.type === "textarea" ? (
              <textarea className="input" id={`f-${f.name}`} name={f.name} rows={3} value={vals[f.name]} onChange={(e) => set(f.name, e.target.value)} />
            ) : (
              <input
                className={f.type === "color" ? "input h-9 p-1" : "input"}
                id={`f-${f.name}`}
                name={f.name}
                type={f.type === "money" ? "text" : (f.type ?? "text")}
                inputMode={f.type === "money" ? "decimal" : undefined}
                placeholder={f.placeholder ?? (f.type === "money" ? "0,00" : undefined)}
                value={vals[f.name]}
                onChange={(e) => set(f.name, e.target.value)}
                required={f.required}
              />
            )}
            {f.help && <p className="mt-0.5 text-[11px] text-gray-500">{f.help}</p>}
          </div>
        ))}
        {state && !state.ok && <p className="text-sm text-red-600 sm:col-span-2">{state.message}</p>}
        <div className="flex gap-2 sm:col-span-2">
          <button className="btn" disabled={pending}>{pending ? "Salvando…" : "Salvar"}</button>
          <button type="button" className="btn-ghost px-3 text-sm" onClick={props.onClose}>Cancelar</button>
          {props.id && <span className="ml-auto self-center text-[11px] text-gray-400">As alterações ficam registradas na auditoria.</span>}
        </div>
      </form>
    </Modal>
  );
}
