"use client";
import { keepValues } from "@/lib/keep-form";
import { useActionState, useState } from "react";
import { confirmTwoFactor, disableTwoFactor, newRecoveryCodesAction, type TwoFactorState } from "../actions/account";

function Codes({ state }: { state: TwoFactorState }) {
  if (!state?.codes) return null;
  return (
    <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm">
      <p className="mb-2 font-medium text-amber-900">Guarde estes códigos de recuperação em lugar seguro (imprima ou anote).</p>
      <p className="mb-2 text-xs text-amber-800">Cada um vale uma vez, para entrar se você perder o celular. Eles não serão mostrados de novo.</p>
      <div className="grid grid-cols-2 gap-1 font-mono sm:grid-cols-4">{state.codes.map((c) => <span key={c} className="rounded bg-white px-2 py-1 text-center">{c}</span>)}</div>
      <button type="button" className="btn-ghost mt-2" onClick={() => window.print()}>Imprimir</button>
    </div>
  );
}

export function ConfirmTwoFactor() {
  const [state, action, pending] = useActionState(confirmTwoFactor, null);
  if (state?.ok) {
    return (
      <div className="space-y-2">
        <p className="text-sm text-lime-700">✔ {state.message}</p>
        <Codes state={state} />
        <a className="btn" href="/conta">Concluir</a>
      </div>
    );
  }
  return (
    <form onSubmit={keepValues(action)} className="flex flex-wrap items-end gap-2">
      <label className="block">
        <span className="label">Código do aplicativo</span>
        <input className="input w-40 text-center tracking-widest" name="codigo" inputMode="numeric" maxLength={6} autoComplete="one-time-code" placeholder="000000" required />
      </label>
      <button className="btn" disabled={pending}>{pending ? "Confirmando…" : "Confirmar e ativar"}</button>
      {state && !state.ok && <p className="w-full text-sm text-red-600">{state.message}</p>}
    </form>
  );
}

export function ManageTwoFactor({ remaining }: { remaining: number }) {
  const [mode, setMode] = useState<"" | "codes" | "off">("");
  const [codesState, codesAction, p1] = useActionState(newRecoveryCodesAction, null);
  const [offState, offAction, p2] = useActionState(disableTwoFactor, null);
  const state = mode === "codes" ? codesState : offState;
  return (
    <div className="space-y-3 text-sm">
      <p className={remaining <= 2 ? "text-amber-700" : "text-gray-600"}>
        {remaining} código(s) de recuperação disponível(is).{remaining <= 2 && " Gere novos códigos."}
      </p>
      <div className="flex gap-2">
        <button type="button" className="btn-ghost px-3 py-1.5 text-sm" onClick={() => setMode("codes")}>Gerar novos códigos de recuperação</button>
        <button type="button" className="btn-ghost px-3 py-1.5 text-sm" onClick={() => setMode("off")}>Desativar</button>
      </div>
      {mode && !state?.ok && (
        <form onSubmit={keepValues(mode === "codes" ? codesAction : offAction)} className="grid gap-2 rounded-md bg-gray-50 p-3 sm:grid-cols-3">
          <input className="input" name="senha" type="password" placeholder="Sua senha" required autoComplete="current-password" />
          <input className="input" name="codigo" inputMode="numeric" maxLength={6} placeholder="Código do app" required autoComplete="one-time-code" />
          <button className="btn justify-center" disabled={p1 || p2}>{mode === "codes" ? "Gerar códigos" : "Desativar 2FA"}</button>
          {state && !state.ok && <p className="text-red-600 sm:col-span-3">{state.message}</p>}
        </form>
      )}
      {state?.ok && <p className="text-lime-700">✔ {state.message}</p>}
      <Codes state={state} />
    </div>
  );
}
