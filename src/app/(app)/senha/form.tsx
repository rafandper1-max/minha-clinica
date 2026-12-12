"use client";
import { useActionState } from "react";
import { changePassword } from "../actions/setup";

export function PasswordForm() {
  const [state, action, pending] = useActionState(changePassword, null);
  return (
    <form action={action} className="space-y-3">
      <div><label className="label" htmlFor="atual">Senha atual</label><input className="input" id="atual" name="atual" type="password" required /></div>
      <div><label className="label" htmlFor="nova">Nova senha (mín. 10 caracteres)</label><input className="input" id="nova" name="nova" type="password" minLength={10} required /></div>
      {state && <p className={`text-sm ${state.ok ? "text-lime-700" : "text-red-600"}`}>{state.message}</p>}
      <button className="btn" disabled={pending}>Salvar</button>
    </form>
  );
}
