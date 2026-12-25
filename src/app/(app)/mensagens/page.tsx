import Link from "next/link";
import type { InboundIntent, MessageKind, MessageStatus } from "@prisma/client";
import { SectionTabs } from "@/components/section-tabs";
import { agendaTabs } from "@/lib/navigation";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { formatPhone } from "@/lib/contacts";
import { dayRangeSP, fmtDateTime, todaySP } from "@/lib/format";
import { getAutoSettings } from "@/lib/messaging/settings";
import { getAssistantSettings } from "@/lib/assistant/settings";
import { recentConversations } from "@/lib/assistant/service";
import { resumeAutoMessages } from "../actions/messaging";
import { ReplyForm } from "./reply-form";

export const metadata = { title: "Mensagens automáticas" };

const KIND: Record<MessageKind, string> = { CONFIRMACAO_48H: "48 horas antes", CONFIRMACAO_24H: "24 horas antes", CONFIRMACAO_DIA: "No dia", CHEGADA: "Chegada (profissional)" };
const STATUS: Record<MessageStatus, [string, string]> = {
  SIMULADA: ["Teste, não enviada", "text-gray-600"],
  PENDENTE: ["Na fila", "text-sky-700"],
  ENVIANDO: ["Enviando", "text-sky-700"],
  ENVIADA: ["Enviada", "text-green-700"],
  ENTREGUE: ["Entregue", "text-green-700"],
  LIDA: ["Lida", "text-green-700"],
  FALHOU: ["Falhou", "text-red-700"],
  DESCARTADA: ["Não foi preciso", "text-gray-500"],
};
const INTENT: Record<InboundIntent, string> = { CONFIRMOU: "Confirmou", REMARCAR: "Quer remarcar", CANCELAR: "Quer cancelar", SAIR: "Não quer avisos", OUTRO: "Precisa de leitura" };

export default async function Mensagens() {
  const user = await requireUser("schedule:write");
  const today = dayRangeSP(todaySP());
  const [auto, assistant, chats, inbox, jobs, off, counts] = await Promise.all([
    getAutoSettings(),
    getAssistantSettings(),
    recentConversations(),
    db.inboundMessage.findMany({ where: { handledAt: null }, orderBy: [{ urgent: "desc" }, { receivedAt: "asc" }], take: 100, include: { patient: { select: { id: true, name: true } } } }),
    db.messageJob.findMany({
      where: { createdAt: { gte: new Date(today.start.getTime() - 3 * 24 * 3600_000) } }, orderBy: { createdAt: "desc" }, take: 200,
      include: { appointment: { select: { startsAt: true, patient: { select: { id: true, name: true } } } } },
    }),
    db.patient.findMany({ where: { autoMessagesOffAt: { not: null } }, orderBy: { name: "asc" }, select: { id: true, name: true, autoMessagesOffAt: true } }),
    db.messageJob.groupBy({ by: ["status"], where: { createdAt: { gte: today.start, lt: today.end } }, _count: true }),
  ]);
  const n = (...s: MessageStatus[]) => counts.filter((c) => s.includes(c.status)).reduce((t, c) => t + c._count, 0);
  const live = auto.mode === "ligado";
  return (
    <div className="space-y-4">
      <SectionTabs tabs={agendaTabs(user.role)} active="mensagens" />
      <div>
        <h1 className="h1 mb-0">Mensagens automáticas</h1>
        <p className="text-sm text-gray-600">
          {{ desligado: "Desligadas: nenhum aviso é criado nem enviado.", teste: "Modo teste: veja abaixo o que seria enviado. Nada sai.", ligado: "Ligadas: confirmações 48h antes, 24h antes e no dia, conforme as Configurações." }[auto.mode]}{" "}
          {assistant.mode === "ligada" && live && "A secretária virtual está ligada. "}
          {can(user.role, "setup:write") && <Link className="underline" href="/configuracoes?aba=mensagens">Alterar em Configurações</Link>}
        </p>
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {([
          ["Para a recepção responder", inbox.length],
          [auto.mode === "teste" ? "Simuladas hoje" : "Enviadas hoje", auto.mode === "teste" ? n("SIMULADA") : n("ENVIADA", "ENTREGUE", "LIDA")],
          ["Na fila", n("PENDENTE", "ENVIANDO")],
          ["Falharam hoje", n("FALHOU")],
        ] as [string, number][]).map(([l, v]) => <div key={l} className="card"><p className="text-xs text-gray-500">{l}</p><p className="text-2xl font-semibold">{v}</p></div>)}
      </div>

      <section className="card">
        <h2 className="h2">Para a recepção responder</h2>
        <p className="mb-2 text-xs text-gray-600">Confirmações e pedidos de remarcação claros são registrados sozinhos. Cancelamentos, dúvidas e áudios esperam por você aqui.</p>
        <ul className="divide-y divide-gray-100">
          {inbox.map((m) => (
            <li key={m.id} className="grid gap-2 py-3 md:grid-cols-2">
              <div>
                <p className="text-sm font-medium">
                  {m.patient ? <Link className="hover:underline" href={`/pacientes/${m.patient.id}`}>{m.patient.name}</Link> : "Número sem cadastro único"}
                  <span className="ml-2 text-xs font-normal text-gray-500">{formatPhone(m.from)} · {fmtDateTime(m.receivedAt)}</span>
                </p>
                <p className="whitespace-pre-wrap break-words text-sm">{m.text}</p>
                {m.urgent && <p className="mt-1 inline-block rounded bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-800">Urgente: leia agora</p>}
                <p className="text-xs text-amber-700">{m.handoffReason ?? INTENT[m.intent]}</p>
              </div>
              <ReplyForm id={m.id} canReply={live} />
            </li>
          ))}
          {inbox.length === 0 && <li className="py-6 text-center text-sm text-gray-500">Nenhuma mensagem esperando.</li>}
        </ul>
      </section>

      {chats.length > 0 && (
        <section className="card">
          <h2 className="h2">Conversas da secretária virtual</h2>
          <p className="mb-2 text-xs text-gray-600">Últimos 3 dias. Enquanto uma mensagem espera pela recepção, ela não responde àquele número.</p>
          <ul className="divide-y divide-gray-100">
            {chats.map((c) => (
              <li key={c.phone} className="py-2">
                <details>
                  <summary className="cursor-pointer text-sm">
                    <span className="font-medium">{c.name ?? "Número sem cadastro único"}</span>
                    <span className="ml-2 text-xs text-gray-500">{formatPhone(c.from)} · {fmtDateTime(c.lastAt)}</span>
                    {c.waiting && <span className="ml-2 text-xs text-amber-700">parou no meio do pedido</span>}
                  </summary>
                  <div className="mt-2 space-y-2 rounded bg-gray-50 p-3">
                    {c.lines.map((l) => (
                      <div key={l.id} className={`flex ${l.bot ? "justify-end" : ""}`}>
                        <p className={`max-w-[85%] whitespace-pre-wrap break-words rounded-lg px-3 py-2 text-sm ${l.bot ? "bg-green-100" : "border border-gray-200 bg-white"}`}>
                          {l.text}
                          <span className="block text-[11px] text-gray-500">{l.bot ? "Secretária virtual" : "Paciente"} · {fmtDateTime(l.at)}{l.error && <span className="text-red-700"> · não enviada: {l.error}</span>}</span>
                        </p>
                      </div>
                    ))}
                  </div>
                </details>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="card overflow-x-auto">
        <h2 className="h2">Avisos dos últimos dias</h2>
        <table className="table">
          <thead><tr><th>Aviso</th><th>Paciente</th><th>Para</th><th>Mensagem</th><th>Situação</th></tr></thead>
          <tbody>
            {jobs.map((j) => (
              <tr key={j.id}>
                <td className="whitespace-nowrap text-xs">{KIND[j.kind]}<span className="block text-gray-500">{fmtDateTime(j.sentAt ?? j.createdAt)}</span></td>
                <td><Link className="hover:underline" href={`/pacientes/${j.appointment.patient.id}`}>{j.appointment.patient.name}</Link><span className="block text-xs text-gray-500">{fmtDateTime(j.appointment.startsAt)}</span></td>
                <td className="text-xs">{j.toName}<span className="block whitespace-nowrap text-gray-500">{formatPhone(j.to)}</span></td>
                <td className="min-w-64 text-xs text-gray-600">{j.preview}</td>
                <td className={`text-xs ${STATUS[j.status][1]}`}>{STATUS[j.status][0]}{j.error && <span className="block text-gray-500">{j.error}</span>}</td>
              </tr>
            ))}
            {jobs.length === 0 && <tr><td colSpan={5} className="py-6 text-center text-gray-500">Nenhum aviso nos últimos 3 dias.</td></tr>}
          </tbody>
        </table>
      </section>

      {off.length > 0 && (
        <section className="card">
          <h2 className="h2">Não querem avisos automáticos</h2>
          <ul className="divide-y divide-gray-100">
            {off.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-3 py-2 text-sm">
                <Link className="hover:underline" href={`/pacientes/${p.id}`}>{p.name}</Link>
                <span className="text-xs text-gray-500">desde {fmtDateTime(p.autoMessagesOffAt!)}</span>
                <form action={resumeAutoMessages} className="ml-auto"><input type="hidden" name="id" value={p.id} /><button className="btn-ghost" title="Use só se o paciente pediu">Voltar a enviar</button></form>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
