"use client";
import { useState } from "react";
import { fillTemplate, type MessageVars } from "@/lib/whatsapp";
import { useWhatsAppLink } from "@/components/whatsapp-mode";
import { formatPhone } from "@/lib/contacts";
import { logWhatsApp } from "@/app/(app)/actions/appointments";

export type WaTemplate = { key: string; name: string; body: string };

/**
 * Botão "WhatsApp": escolhe o modelo, mostra a mensagem pronta (dá para ajustar) e abre
 * o WhatsApp de quem clicou. Quem envia é a pessoa; o sistema só registra na auditoria.
 */
export function WhatsAppButton(props: {
  appointmentId?: string;
  patientId?: string;
  phone: string | null;
  to?: string | null; // nome do responsável, quando o número é dele
  vars: MessageVars;
  templates: WaTemplate[];
  suggested?: string;
  size?: "sm" | "md";
  /** Dentro de janelas: o painel abre embaixo do botão, sem flutuar. */
  inline?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState(props.suggested ?? props.templates[0]?.key ?? "");
  const tpl = props.templates.find((t) => t.key === key);
  const [text, setText] = useState("");
  const wa = useWhatsAppLink();
  const cls = props.size === "md" ? "btn-ghost px-3 py-1.5 text-sm" : "btn-ghost";

  if (!props.phone) {
    return <span className="text-[11px] text-gray-400" title="Cadastre o WhatsApp ou telefone celular do paciente ou do responsável">sem WhatsApp</span>;
  }
  const choose = (k: string) => {
    setKey(k);
    const t = props.templates.find((x) => x.key === k);
    setText(t ? fillTemplate(t.body, props.vars) : "");
  };
  return (
    <span className={props.inline ? "contents" : "relative inline-block"}>
      <button
        type="button"
        className={`${cls} border-green-600 text-green-700`}
        onClick={() => { setOpen(!open); if (!text && tpl) setText(fillTemplate(tpl.body, props.vars)); }}
      >
        <svg viewBox="0 0 24 24" className="mr-1 h-3.5 w-3.5 fill-current" aria-hidden><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm5.4 14.2c-.2.6-1.3 1.2-1.8 1.2-.5.1-1 .3-3.4-.7-2.9-1.2-4.7-4.1-4.9-4.3-.1-.2-1.2-1.6-1.2-3s.8-2.2 1-2.5c.3-.3.6-.4.8-.4h.6c.2 0 .4 0 .6.5l.9 2.1c.1.2.1.4 0 .5l-.3.5-.4.5c-.1.1-.3.3-.1.6.2.3.8 1.3 1.7 2.1 1.2 1 2.1 1.3 2.4 1.5.3.1.5.1.6-.1l.9-1c.2-.3.4-.2.6-.1l2 .9c.3.1.5.2.5.3.1.2.1.7-.1 1.4Z" /></svg>
        WhatsApp
      </button>
      {open && (
        <div className={props.inline ? "mt-1 w-full rounded-lg border border-gray-200 bg-white p-3 text-left" : "absolute right-0 z-30 mt-1 w-80 rounded-lg border border-gray-200 bg-white p-3 text-left shadow-xl sm:w-96"}>
          <p className="mb-1 text-xs text-gray-500">
            Para {formatPhone(props.phone)}{props.to ? ` (${props.to}, responsável)` : ""}
          </p>
          <select className="input mb-2" value={key} onChange={(e) => choose(e.target.value)} aria-label="Modelo da mensagem">
            {props.templates.map((t) => <option key={t.key} value={t.key}>{t.name}</option>)}
          </select>
          <textarea className="input mb-2 text-sm" rows={6} value={text} onChange={(e) => setText(e.target.value)} aria-label="Mensagem" />
          <div className="flex items-center gap-2">
            <a
              className="btn bg-green-600"
              style={{ background: "#16a34a" }}
              {...wa.link(props.phone, text)}
              onClick={(e) => { wa.open(e, props.phone!, text); logWhatsApp(key, { appointmentId: props.appointmentId, patientId: props.patientId }).catch(() => {}); setOpen(false); }}
            >
              {wa.label}
            </a>
            <button type="button" className="text-xs text-gray-500 underline" onClick={() => setOpen(false)}>Fechar</button>
          </div>
          <p className="mt-2 text-[11px] text-gray-400">
            {wa.web ? "Abre a conversa na aba do WhatsApp Web com a mensagem pronta. Confira e clique em enviar." : "Abre o seu WhatsApp com a mensagem pronta. Confira e toque em enviar."}
          </p>
        </div>
      )}
    </span>
  );
}
