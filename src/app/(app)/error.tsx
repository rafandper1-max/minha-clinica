"use client";
import Link from "next/link";
import { useEffect } from "react";

/** Erro inesperado numa tela: mensagem clara, botão para tentar de novo e código para o suporte. */
export default function ErroDaTela({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { console.error(error); }, [error]);
  return (
    <div className="card mx-auto mt-8 max-w-lg text-center">
      <p className="text-3xl" aria-hidden>⚠️</p>
      <h1 className="h1 mb-1 mt-2">Algo deu errado nesta tela</h1>
      <p className="text-sm text-gray-600">
        Nada do que já estava salvo foi perdido. Tente de novo; se continuar, avise o suporte
        {error.digest ? <> informando o código <code className="rounded bg-gray-100 px-1">{error.digest}</code></> : null}.
      </p>
      <div className="mt-4 flex justify-center gap-2">
        <button className="btn" onClick={reset}>Tentar de novo</button>
        <Link className="btn-ghost px-3 py-1.5 text-sm" href="/">Voltar para Hoje</Link>
      </div>
    </div>
  );
}
