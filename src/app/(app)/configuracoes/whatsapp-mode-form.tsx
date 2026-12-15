"use client";
import { useState, useTransition } from "react";
import { saveWhatsAppMode, type SetupState } from "../actions/setup";

export function WhatsAppModeForm({ mode }: { mode: "app" | "web" }) {
  const [value, setValue] = useState(mode);
  const [state, setState] = useState<SetupState>(null);
  const [pending, start] = useTransition();
  // Envio manual: com <form action> o React 19 reinicia o formulário e o rádio voltava à opção antiga
  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    start(async () => setState(await saveWhatsAppMode(null, f)));
  };
  const opt = (v: "app" | "web", title: string, text: string) => (
    <label className={`flex cursor-pointer gap-3 rounded-lg border p-3 ${value === v ? "border-green-600 bg-green-50" : "border-gray-200"}`}>
      <input type="radio" name="modo" value={v} checked={value === v} onChange={() => setValue(v)} className="mt-1" />
      <span>
        <span className="block text-sm font-medium">{title}</span>
        <span className="block text-xs text-gray-600">{text}</span>
      </span>
    </label>
  );
  return (
    <form onSubmit={submit} className="card space-y-3">
      <div>
        <h2 className="h2">Como abrir o WhatsApp</h2>
        <p className="text-sm text-gray-600">Vale para todos os usuários. No celular o botão sempre abre o aplicativo.</p>
      </div>
      <div className="grid gap-2 md:grid-cols-2">
        {opt("app", "Aplicativo do WhatsApp", "Usa o link wa.me. No computador, passa por uma página do WhatsApp que pergunta se quer abrir o aplicativo ou a versão web.")}
        {opt("web", "WhatsApp Web (recomendado para a recepção)", "No computador, abre a conversa direto no WhatsApp Web, sempre na mesma aba. Deixe essa aba logada com o número da clínica.")}
      </div>
      <div className="flex items-center gap-3">
        <button className="btn" disabled={pending}>{pending ? "Salvando…" : "Salvar"}</button>
        {state && <span className={`text-sm ${state.ok ? "text-green-700" : "text-red-700"}`}>{state.message}</span>}
      </div>
    </form>
  );
}
