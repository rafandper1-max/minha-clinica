"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import type { State } from "@/lib/assistant/engine";
import { simulateAssistant } from "../actions/assistant";

type Line = { who: "paciente" | "secretaria" | "nota"; text: string };

/** Conversa de teste: consulta a agenda real, mas não grava nem envia nada. */
export function AssistantSimulator() {
  const [lines, setLines] = useState<Line[]>([]);
  const [state, setState] = useState<State | null>(null);
  const [text, setText] = useState("");
  const [phone, setPhone] = useState("");
  const [pending, start] = useTransition();
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: "nearest" }); }, [lines]);

  const send = (value: string) => {
    if (!value.trim() || pending) return;
    setLines((l) => [...l, { who: "paciente", text: value }]);
    setText("");
    start(async () => {
      try {
        const r = await simulateAssistant({ text: value, phone, state });
        setState(r.state);
        setLines((l) => [...l, ...r.replies.map((t): Line => ({ who: "secretaria", text: t })), ...(r.note ? [{ who: "nota", text: r.note } as Line] : [])]);
      } catch {
        setLines((l) => [...l, { who: "nota", text: "Não consegui simular agora. Tente de novo." }]);
      }
    });
  };
  const restart = () => { setLines([]); setState(null); };

  return (
    <section className="card space-y-3">
      <div>
        <h2 className="h2">Simulador</h2>
        <p className="text-sm text-gray-600">Escreva como se fosse o paciente. Os horários são os da agenda real, mas nada é marcado nem enviado. Vale a configuração salva acima.</p>
      </div>
      <div className="max-w-xs">
        <label className="label" htmlFor="sim-phone">WhatsApp do paciente (opcional)</label>
        <input className="input" id="sim-phone" value={phone} onChange={(e) => { setPhone(e.target.value); restart(); }} placeholder="Vazio = número sem cadastro" inputMode="tel" />
      </div>
      <div className="h-96 space-y-2 overflow-y-auto rounded border border-gray-200 bg-gray-50 p-3" aria-live="polite">
        {lines.map((l, i) => l.who === "nota"
          ? <p key={i} className="rounded bg-amber-50 p-2 text-xs text-amber-800">{l.text}</p>
          : <div key={i} className={`flex ${l.who === "paciente" ? "justify-end" : ""}`}><p className={`max-w-[85%] whitespace-pre-wrap break-words rounded-lg px-3 py-2 text-sm ${l.who === "paciente" ? "bg-green-100" : "border border-gray-200 bg-white"}`}>{l.text}</p></div>)}
        {!lines.length && (
          <div className="flex flex-wrap gap-2">
            {["Oi, boa tarde", "Quero marcar uma consulta", "Preciso remarcar", "Quanto custa a sessão?"].map((t) => <button key={t} type="button" className="btn-ghost" onClick={() => send(t)}>{t}</button>)}
          </div>
        )}
        <div ref={end} />
      </div>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); send(text); }}>
        <input className="input" aria-label="Mensagem do paciente" value={text} onChange={(e) => setText(e.target.value)} placeholder="Mensagem do paciente" maxLength={1000} />
        <button className="btn" disabled={pending}>{pending ? "…" : "Enviar"}</button>
        <button type="button" className="btn-ghost" onClick={restart}>Recomeçar</button>
      </form>
    </section>
  );
}
