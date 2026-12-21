import { confirmLinkBuilder } from "@/lib/confirm-link";
import { SectionTabs } from "@/components/section-tabs";
import { agendaTabs } from "@/lib/navigation";
import Link from "next/link";
import { db } from "@/lib/db";
import { appointmentScope, requireUser } from "@/lib/auth";
import { getClient } from "@/lib/branding";
import { can } from "@/lib/permissions";
import { addDays, dayRangeSP, todaySP } from "@/lib/format";
import { nextOpenDay, spDateOf, spMinutesOf, fmtHM, weekday } from "@/lib/calendar";
import { pickWhatsApp } from "@/lib/whatsapp";
import { ReminderList, type ReminderRow } from "./client";

export const metadata = { title: "Lembretes" };

const WEEKDAYS = ["domingo", "segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado"];

export default async function Lembretes({ searchParams }: { searchParams: Promise<{ data?: string }> }) {
  const user = await requireUser("schedule:write");
  const client = getClient();
  const sp = await searchParams;
  const today = todaySP();
  const tomorrow = nextOpenDay(today, client.agenda);
  const date = sp.data && /^\d{4}-\d{2}-\d{2}$/.test(sp.data) ? sp.data : tomorrow;
  const { start, end } = dayRangeSP(date);

  const [appts, templates] = await Promise.all([
    db.appointment.findMany({
      where: { startsAt: { gte: start, lt: end }, status: { in: ["AGENDADO", "CONFIRMADO"] }, ...appointmentScope(user) },
      include: { patient: { include: { contacts: true, guardians: true } }, professional: true, service: true, room: true },
      orderBy: [{ startsAt: "asc" }, { patient: { name: "asc" } }],
    }),
    db.messageTemplate.findMany({ where: { active: true }, orderBy: { name: "asc" } }),
  ]);

  const confirmLink = await confirmLinkBuilder();
  const rows: ReminderRow[] = appts.map((a) => {
    const wa = pickWhatsApp(a.patient.contacts, a.patient.guardians);
    const hora = fmtHM(spMinutesOf(a.startsAt));
    return {
      id: a.id,
      patientId: a.patientId,
      patientName: a.patient.name,
      hora,
      professional: a.professional.name,
      service: a.service.name,
      status: a.status as "AGENDADO" | "CONFIRMADO",
      phone: wa?.phone ?? null,
      phoneTo: wa?.to ?? null,
      sentAt: a.reminderSentAt?.toISOString() ?? null,
      sentBy: a.reminderSentBy,
      reply: a.patientReply,
      replyAt: a.patientReplyAt?.toISOString() ?? null,
      vars: {
        paciente: a.patient.name, responsavel: wa?.to ?? null, data: spDateOf(a.startsAt), hora,
        profissional: a.professional.name, servico: a.service.name, sala: a.room.name, clinica: client.nomeCurto, link: confirmLink(a.id),
      },
    };
  });

  const [, m, d] = date.split("-");
  const label = date === tomorrow ? "Lembretes de amanhã" : date === today ? "Lembretes de hoje" : "Lembretes";
  return (
    <div className="space-y-4">
      <SectionTabs tabs={agendaTabs(user.role)} active="lembretes" />
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <h1 className="h1 mb-0">{label}</h1>
          <p className="text-sm text-gray-600">
            Atendimentos de {WEEKDAYS[weekday(date)]}, {d}/{m}. O sistema prepara a mensagem de cada paciente com o link de confirmação; você confere e envia no WhatsApp, um por vez. Quando o paciente toca no link, a resposta aparece aqui e na tela Hoje.
          </p>
        </div>
        <form className="ml-auto flex items-center gap-1 text-sm" action="/lembretes">
          <Link className="btn-ghost" href={`/lembretes?data=${addDays(date, -1)}`} aria-label="Dia anterior">‹</Link>
          <input type="date" name="data" defaultValue={date} className="input input-inline" aria-label="Data" />
          <button className="btn-ghost">Ver</button>
          <Link className="btn-ghost" href={`/lembretes?data=${addDays(date, 1)}`} aria-label="Próximo dia">›</Link>
          {date !== tomorrow && <Link className="btn-ghost" href="/lembretes">Amanhã</Link>}
          <Link className="btn-ghost" href="/renovacoes">Renovações de pacotes</Link>
        </form>
      </div>
      <ReminderList
        key={date}
        rows={rows}
        templates={templates.map((t) => ({ key: t.key, name: t.name, body: t.body }))}
        canConfirm={can(user.role, "attendance:update")}
      />
    </div>
  );
}
