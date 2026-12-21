"use client";
import { keepValues } from "@/lib/keep-form";
import { useActionState, useEffect, useRef } from "react";
import { changePassword } from "../actions/setup";

export function PasswordForm() {
  const [state, action, pending] = useActionState(changePassword, null);
  const ref = useRef<HTMLFormElement>(null);
  // Senha trocada: limpa os campos (num erro, eles ficam para corrigir)
  useEffect(() => { if (state?.ok) ref.current?.reset(); }, [state]);
  return (
    <form ref={ref} onSubmit={keepValues(action)} className="space-y-3">
      <div><label className="label" htmlFor="atual">Senha atual</label><input className="input" id="atual" name="atual" type="password" required /></div>
      <div><label className="label" htmlFor="nova">Nova senha (mín. 10 caracteres)</label><input className="input" id="nova" name="nova" type="password" minLength={10} required /></div>
      {state && <p className={`text-sm ${state.ok ? "text-lime-700" : "text-red-600"}`}>{state.message}</p>}
      <button className="btn" disabled={pending}>Salvar</button>
    </form>
  );
}
