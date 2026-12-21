"use client";
import { keepValues } from "@/lib/keep-form";
import { useActionState, useState } from "react";
import { login } from "./actions";

export function LoginForm() {
  const [error, action, pending] = useActionState(login, null);
  const [show, setShow] = useState(false);
  return (
    <form onSubmit={keepValues(action)} className="space-y-3">
      <div>
        <label className="label" htmlFor="email">E-mail</label>
        <input className="input" id="email" name="email" type="email" required autoComplete="username" />
      </div>
      <div>
        <label className="label" htmlFor="senha">Senha</label>
        <div className="relative">
          <input className="input pr-16" id="senha" name="senha" type={show ? "text" : "password"} required autoComplete="current-password" />
          <button type="button" className="absolute inset-y-0 right-0 px-3 text-xs text-gray-500 hover:text-gray-800" onClick={() => setShow(!show)} aria-pressed={show}>
            {show ? "ocultar" : "mostrar"}
          </button>
        </div>
      </div>
      {error && <p role="alert" className="rounded bg-red-50 p-2 text-sm text-red-700">{error}</p>}
      <button className="btn w-full justify-center py-2" disabled={pending}>{pending ? "Entrando…" : "Entrar"}</button>
      <p className="text-center text-[11px] text-gray-500">Esqueceu a senha? Peça ao administrador da clínica para gerar uma nova.</p>
    </form>
  );
}
