"use client";
import { keepValues } from "@/lib/keep-form";
import Link from "next/link";
import { useActionState, useState } from "react";
import { verifySecondFactor } from "../actions";

export function SecondFactorForm() {
  const [error, action, pending] = useActionState(verifySecondFactor, null);
  const [recovery, setRecovery] = useState(false);
  return (
    <form onSubmit={keepValues(action)} className="space-y-3">
      <div>
        <label className="label" htmlFor="codigo">{recovery ? "Código de recuperação" : "Código do aplicativo"}</label>
        <input
          className="input text-center text-lg tracking-widest"
          id="codigo"
          name="codigo"
          required
          autoFocus
          autoComplete="one-time-code"
          inputMode={recovery ? "text" : "numeric"}
          placeholder={recovery ? "XXXX-XXXX" : "000000"}
          maxLength={recovery ? 9 : 6}
        />
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}
      <button className="btn w-full justify-center" disabled={pending}>{pending ? "Verificando…" : "Confirmar"}</button>
      <div className="flex justify-between text-xs text-gray-500">
        <button type="button" className="underline" onClick={() => setRecovery(!recovery)}>
          {recovery ? "Usar o código do aplicativo" : "Perdi o celular: usar código de recuperação"}
        </button>
        <Link href="/login" className="underline">Voltar</Link>
      </div>
    </form>
  );
}
