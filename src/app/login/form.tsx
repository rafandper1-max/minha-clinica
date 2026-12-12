"use client";
import { useActionState } from "react";
import { login } from "./actions";

export function LoginForm() {
  const [error, action, pending] = useActionState(login, null);
  return (
    <form action={action} className="space-y-3">
      <div>
        <label className="label" htmlFor="email">E-mail</label>
        <input className="input" id="email" name="email" type="email" required autoComplete="username" />
      </div>
      <div>
        <label className="label" htmlFor="senha">Senha</label>
        <input className="input" id="senha" name="senha" type="password" required autoComplete="current-password" />
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}
      <button className="btn w-full justify-center" disabled={pending}>{pending ? "Entrando…" : "Entrar"}</button>
    </form>
  );
}
