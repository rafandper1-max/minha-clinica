"use client";
import { useActionState } from "react";
import { keepValues } from "@/lib/keep-form";
import { markInboundHandled, replyInbound } from "../actions/messaging";

export function ReplyForm({ id, canReply }: { id: string; canReply: boolean }) {
  const [state, action, pending] = useActionState(replyInbound, null);
  return (
    <div className="space-y-1">
      {canReply && (
        <form onSubmit={keepValues(action)} className="flex gap-2">
          <input type="hidden" name="id" value={id} />
          <input className="input" name="texto" aria-label="Resposta" placeholder="Responder pelo número da clínica" maxLength={2000} required />
          <button className="btn" disabled={pending}>{pending ? "Enviando…" : "Enviar"}</button>
        </form>
      )}
      {state && !state.ok && <p className="text-xs text-red-700">{state.message}</p>}
      <form action={markInboundHandled}>
        <input type="hidden" name="id" value={id} />
        <button className="btn-ghost">Marcar como tratada</button>
      </form>
    </div>
  );
}
