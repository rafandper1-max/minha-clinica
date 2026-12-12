"use client";
import { useActionState, useState } from "react";
import { createUser } from "../actions/setup";

const ROLES = [
  ["SECRETARIA", "Secretária"], ["FONOAUDIOLOGO", "Fonoaudiólogo"], ["PSICOLOGO", "Psicólogo"],
  ["ADMINISTRADOR", "Administrador"], ["FINANCEIRO", "Financeiro"], ["AUDITORIA", "Auditoria"], ["PROPRIETARIO", "Proprietário"],
];

export function NewUserForm({ specialties }: { specialties: { id: string; name: string }[] }) {
  const [state, action, pending] = useActionState(createUser, null);
  const [role, setRole] = useState("SECRETARIA");
  const isPro = role === "PSICOLOGO" || role === "FONOAUDIOLOGO";
  return (
    <form action={action} className="grid gap-2 md:grid-cols-6">
      <input className="input md:col-span-2" name="name" placeholder="Nome" required />
      <input className="input md:col-span-2" name="email" type="email" placeholder="E-mail" required />
      <select className="input md:col-span-2" name="role" value={role} onChange={(e) => setRole(e.target.value)}>
        {ROLES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
      {isPro && (
        <>
          <select className="input md:col-span-2" name="specialtyId" required>{specialties.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
          <input className="input md:col-span-2" name="councilNumber" placeholder={role === "PSICOLOGO" ? "Número do CRP" : "Número do CRFa"} required />
          <input className="input h-9" name="color" type="color" defaultValue="#2EAAF5" title="Cor na agenda" />
        </>
      )}
      <button className="btn justify-center md:col-span-1" disabled={pending}>Criar usuário</button>
      {state && <p className={`text-sm md:col-span-6 ${state.ok ? "text-lime-700" : "text-red-600"}`}>{state.message}</p>}
    </form>
  );
}
