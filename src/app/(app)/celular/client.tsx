"use client";
import { useEffect, useState } from "react";

type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

/** Botão "Instalar" (aparece no Chrome/Edge quando o navegador permite instalar). */
export function InstallButton() {
  const [evt, setEvt] = useState<InstallEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  useEffect(() => {
    const onPrompt = (e: Event) => { e.preventDefault(); setEvt(e as InstallEvent); };
    window.addEventListener("beforeinstallprompt", onPrompt);
    if (window.matchMedia("(display-mode: standalone)").matches) setInstalled(true);
    return () => window.removeEventListener("beforeinstallprompt", onPrompt);
  }, []);
  if (installed) return <p className="text-sm text-lime-700">✔ Você já está usando o sistema como aplicativo.</p>;
  if (!evt) return null;
  return (
    <button className="btn" onClick={async () => { await evt.prompt(); const r = await evt.userChoice; if (r.outcome === "accepted") setInstalled(true); }}>
      📲 Instalar agora neste aparelho
    </button>
  );
}

/** Monta o link de assinatura conforme a agenda e o nível de detalhe escolhidos. */
export function CalendarLinks({ base, options }: { base: string; options: { value: string; label: string }[] }) {
  const [prof, setProf] = useState(options[0]?.value ?? "");
  const [full, setFull] = useState(false);
  const [copied, setCopied] = useState(false);
  const q = new URLSearchParams();
  if (prof) q.set("prof", prof);
  if (full) q.set("nomes", "completo");
  const https = `${base}?${q}`;
  const webcal = https.replace(/^https?:/, "webcal:");
  const google = `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal)}`;
  return (
    <div className="space-y-3 text-sm">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="label">Qual agenda</span>
          <select className="input" value={prof} onChange={(e) => setProf(e.target.value)}>
            {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </label>
        <label className="block">
          <span className="label">Nome do paciente no calendário</span>
          <select className="input" value={full ? "1" : ""} onChange={(e) => setFull(e.target.value === "1")}>
            <option value="">Primeiro nome e iniciais (recomendado)</option>
            <option value="1">Nome completo</option>
          </select>
        </label>
      </div>
      {full && (
        <p className="rounded bg-amber-50 p-2 text-xs text-amber-800">
          Atenção (LGPD): com o nome completo, os dados do paciente ficam também no Google/Apple. Use só em aparelhos e contas de trabalho.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <a className="btn" href={google} target="_blank" rel="noopener noreferrer">Adicionar ao Google Agenda</a>
        <a className="btn" href={webcal}>Adicionar ao iPhone / Outlook</a>
        <button
          type="button"
          className="btn-ghost px-3 py-1.5 text-sm"
          onClick={async () => { await navigator.clipboard.writeText(https); setCopied(true); setTimeout(() => setCopied(false), 2000); }}
        >
          {copied ? "Copiado!" : "Copiar link"}
        </button>
      </div>
      <details className="text-xs text-gray-600">
        <summary className="cursor-pointer">Adicionar manualmente</summary>
        <ul className="mt-1 list-disc space-y-0.5 pl-5">
          <li>Google Agenda (no computador): Outras agendas → + → Do URL → cole o link.</li>
          <li>iPhone: Ajustes → Calendário → Contas → Adicionar conta → Outra → Adicionar calendário assinado → cole o link.</li>
        </ul>
        <code className="mt-1 block break-all rounded bg-gray-50 p-2">{https}</code>
      </details>
    </div>
  );
}
