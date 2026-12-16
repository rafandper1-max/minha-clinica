"use client";
import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { StatusBadge } from "@/components/status";
import { useWhatsAppLink } from "@/components/whatsapp-mode";
import type { WaTemplate } from "@/components/whatsapp-button";
import { formatPhone } from "@/lib/contacts";
import { fillTemplate, type MessageVars } from "@/lib/whatsapp";
import { markReminder, updateAttendance } from "../actions/appointments";

export type ReminderRow = {
  id: string;
  patientId: string;
  patientName: string;
  hora: string;
  professional: string;
  service: string;
  status: "AGENDADO" | "CONFIRMADO";
  phone: string | null;
  phoneTo: string | null;
  sentAt: string | null;
  sentBy: string | null;
  reply: "CONFIRMOU" | "REMARCAR" | null;
  replyAt: string | null;
  vars: MessageVars;
};

const timeOf = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });

/**
 * Lista de lembretes da véspera. "Enviar um por um" mostra um paciente de cada vez com a mensagem
 * pronta; ao abrir o WhatsApp o lembrete fica marcado como enviado e o próximo já aparece.
 */
export function ReminderList({ rows: initial, templates, canConfirm }: { rows: ReminderRow[]; templates: WaTemplate[]; canConfirm: boolean }) {
  const [rows, setRows] = useState(initial);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [tplKey, setTplKey] = useState(templates.find((t) => t.key === "lembrete")?.key ?? templates[0]?.key ?? "");
  const [text, setText] = useState("");
  const [, start] = useTransition();
  const wa = useWhatsAppLink();

  const pending = rows.filter((r) => !r.sentAt && r.phone);
  const stats = {
    total: rows.length,
    sent: rows.filter((r) => r.sentAt).length,
    pending: pending.length,
    noPhone: rows.filter((r) => !r.phone).length,
    confirmed: rows.filter((r) => r.status === "CONFIRMADO").length,
    reschedule: rows.filter((r) => r.reply === "REMARCAR").length,
  };
  const current = rows.find((r) => r.id === currentId) ?? null;
  const position = useMemo(() => (current ? rows.filter((r) => r.phone).findIndex((r) => r.id === current.id) + 1 : 0), [rows, current]);

  const messageFor = (r: ReminderRow, key = tplKey) => {
    const t = templates.find((x) => x.key === key);
    return t ? fillTemplate(t.body, r.vars) : "";
  };
  const open = (r: ReminderRow | undefined) => {
    setCurrentId(r?.id ?? null);
    if (r) setText(messageFor(r));
  };
  /** Próximo pendente depois do atual (ou o primeiro, se acabou a lista). */
  const nextAfter = (id: string, list = rows) => {
    const idx = list.findIndex((r) => r.id === id);
    const isPending = (r: ReminderRow) => !r.sentAt && r.phone && r.id !== id;
    return list.slice(idx + 1).find(isPending) ?? list.slice(0, idx).find(isPending);
  };
  const patch = (id: string, p: Partial<ReminderRow>) => {
    const list = rows.map((r) => (r.id === id ? { ...r, ...p } : r));
    setRows(list);
    return list;
  };
  const setSent = (id: string, sent: boolean) => {
    const list = patch(id, sent ? { sentAt: new Date().toISOString(), sentBy: "você" } : { sentAt: null, sentBy: null });
    start(async () => {
      const r = await markReminder(id, sent);
      setRows((rs) => rs.map((x) => (x.id === id ? { ...x, ...r } : x)));
    });
    return list;
  };
  const confirm = (id: string) => {
    patch(id, { status: "CONFIRMADO" });
    const f = new FormData();
    f.set("id", id);
    f.set("step", "confirmar");
    start(() => updateAttendance(f));
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-6">
        {[
          ["Atendimentos", stats.total],
          ["Lembretes enviados", stats.sent],
          ["Faltam enviar", stats.pending],
          ["Já confirmados", stats.confirmed],
          ["Pediram remarcação", stats.reschedule],
          ["Sem WhatsApp", stats.noPhone],
        ].map(([l, v]) => (
          <div key={l} className="card">
            <p className="text-xs text-gray-500">{l}</p>
            <p className="text-2xl font-semibold">{v}</p>
          </div>
        ))}
      </div>

      {current ? (
        <div className="card space-y-3 border-green-600" style={{ borderColor: "#16a34a" }}>
          <div className="flex flex-wrap items-baseline gap-2">
            <span className="text-xs text-gray-500">Paciente {position} de {rows.filter((r) => r.phone).length}</span>
            <h2 className="h2 mb-0">{current.patientName}</h2>
            <span className="text-sm text-gray-600">{current.hora} · {current.professional} · {current.service}</span>
            {current.sentAt && <span className="text-xs text-green-700">já enviado às {timeOf(current.sentAt)}</span>}
          </div>
          <p className="text-xs text-gray-500">
            Para {formatPhone(current.phone!)}{current.phoneTo ? ` (${current.phoneTo}, responsável)` : ""}
          </p>
          <select className="input" value={tplKey} aria-label="Modelo da mensagem" onChange={(e) => { setTplKey(e.target.value); setText(messageFor(current, e.target.value)); }}>
            {templates.map((t) => <option key={t.key} value={t.key}>{t.name}</option>)}
          </select>
          <textarea className="input text-sm" rows={5} value={text} onChange={(e) => setText(e.target.value)} aria-label="Mensagem" />
          <div className="flex flex-wrap items-center gap-2">
            <a
              className="btn"
              style={{ background: "#16a34a" }}
              {...wa.link(current.phone!, text)}
              onClick={(e) => {
                wa.open(e, current.phone!, text);
                const list = current.sentAt ? rows : setSent(current.id, true);
                open(nextAfter(current.id, list));
              }}
            >
              {wa.label} e ir para o próximo
            </a>
            <button type="button" className="btn-ghost" onClick={() => open(nextAfter(current.id))}>Pular</button>
            <button type="button" className="text-sm text-gray-500 underline" onClick={() => setCurrentId(null)}>Parar</button>
          </div>
          <p className="text-[11px] text-gray-500">
            {wa.web
              ? "A conversa abre na aba do WhatsApp Web. Clique em enviar lá e volte para esta aba: o próximo paciente já estará pronto."
              : "O WhatsApp abre com a mensagem pronta. Toque em enviar e volte para cá: o próximo paciente já estará pronto."}
          </p>
        </div>
      ) : (
        <div className="card flex flex-wrap items-center gap-3">
          {stats.pending > 0 ? (
            <>
              <button type="button" className="btn" style={{ background: "#16a34a" }} onClick={() => open(pending[0])}>
                Enviar um por um ({stats.pending})
              </button>
              <span className="text-sm text-gray-600">Mostra um paciente por vez com a mensagem pronta e marca como enviado.</span>
            </>
          ) : (
            <span className="text-sm text-gray-700">
              {stats.total === 0 ? "Nenhum atendimento agendado neste dia." : "Todos os lembretes com WhatsApp já foram enviados."}
            </span>
          )}
        </div>
      )}

      {rows.length > 0 && (
        <div className="card overflow-x-auto">
          <table className="table">
            <thead><tr><th>Hora</th><th>Paciente</th><th>Profissional</th><th>Situação</th><th>Lembrete</th><th></th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className={r.id === currentId ? "bg-green-50" : undefined}>
                  <td>{r.hora}</td>
                  <td>
                    <Link className="hover:underline" href={`/pacientes/${r.patientId}`}>{r.patientName}</Link>
                    {r.phone && <span className="block text-xs text-gray-500">{formatPhone(r.phone)}{r.phoneTo ? ` (${r.phoneTo})` : ""}</span>}
                  </td>
                  <td>{r.professional}<span className="block text-xs text-gray-500">{r.service}</span></td>
                  <td>
                    <StatusBadge status={r.status} />
                    {r.reply === "CONFIRMOU" && r.replyAt && <span className="block text-[11px] text-green-700">confirmou pelo link {timeOf(r.replyAt)}</span>}
                    {r.reply === "REMARCAR" && <span className="block text-[11px] font-medium text-amber-700">pediu para remarcar</span>}
                  </td>
                  <td className="text-xs">
                    {!r.phone ? (
                      <span className="text-amber-700" title="Cadastre o WhatsApp do paciente ou do responsável">sem WhatsApp</span>
                    ) : r.sentAt ? (
                      <span className="text-green-700">enviado {timeOf(r.sentAt)}{r.sentBy ? ` por ${r.sentBy}` : ""}</span>
                    ) : (
                      <span className="text-gray-500">pendente</span>
                    )}
                  </td>
                  <td className="whitespace-nowrap text-right">
                    {r.phone && <button type="button" className="btn-ghost" onClick={() => open(r)}>{r.sentAt ? "Reenviar" : "Abrir"}</button>}
                    {r.sentAt && <button type="button" className="btn-ghost" onClick={() => setSent(r.id, false)} title="Desfazer a marcação de enviado">Desmarcar</button>}
                    {!r.sentAt && r.phone && <button type="button" className="btn-ghost" onClick={() => setSent(r.id, true)} title="Já avisei por outro meio">Marcar enviado</button>}
                    {canConfirm && r.status === "AGENDADO" && (
                      <button type="button" className="btn-ghost border-sky-600 text-sky-700" onClick={() => confirm(r.id)} title="O paciente respondeu confirmando">Confirmou</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
