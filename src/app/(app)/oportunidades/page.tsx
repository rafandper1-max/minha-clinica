import Link from "next/link";
import { SectionTabs } from "@/components/section-tabs";
import { agendaTabs } from "@/lib/navigation";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { getClient } from "@/lib/branding";
import { brl, fmtDateTime, todaySP } from "@/lib/format";
import { fmtHM } from "@/lib/calendar";
import { getGrowthSettings } from "@/lib/settings";
import { surveyLinkBuilder } from "@/lib/confirm-link";
import { PERIOD_LABEL, PRIORITY_LABEL, WEEKDAY_OPTIONS } from "@/lib/growth";
import { evaluationsWithoutTreatment, freedSlots, inactivePatients, npsResults, rankedWaitlist, sourceReport, surveyQueue, upcomingBirthdays, type ReturnItem } from "@/lib/growth-queue";
import { WhatsAppButton, type WaTemplate } from "@/components/whatsapp-button";
import type { MessageVars } from "@/lib/whatsapp";
import { markOutreach, markSurveySent, setWaitlistPriority, updateWaitlist } from "../actions/growth";

export const metadata = { title: "Oportunidades" };

const fmtD = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const WD = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];

/**
 * Oportunidades: o que a recepção pode fazer hoje para trazer receita.
 * Horários liberados × lista de espera, avaliações que não viraram tratamento, pacientes sumidos,
 * aniversariantes, pesquisa de satisfação e de onde vêm os pacientes novos.
 */
export default async function Oportunidades() {
  const user = await requireUser("growth:work");
  const today = todaySP();
  const settings = await getGrowthSettings();
  const [slots, evals, inactive, birthdays, surveys, nps, sources, waitlist, templates, surveyLink] = await Promise.all([
    freedSlots(),
    evaluationsWithoutTreatment(),
    inactivePatients(settings.inactiveDays),
    upcomingBirthdays(7, today),
    surveyQueue(),
    npsResults(90),
    sourceReport(365),
    rankedWaitlist(),
    db.messageTemplate.findMany({ where: { active: true }, orderBy: { name: "asc" } }),
    surveyLinkBuilder(),
  ]);
  const tpls: WaTemplate[] = templates.map((t) => ({ key: t.key, name: t.name, body: t.body }));
  const has = (k: string) => (tpls.some((t) => t.key === k) ? k : undefined);
  const clinic = getClient().nomeCurto;
  const vars = (v: Partial<MessageVars> & { paciente: string }): MessageVars => ({ data: today, hora: "", profissional: "nossa equipe", servico: "", sala: "", clinica: clinic, ...v });

  const kpis: [string, number | string, string][] = [
    ["Horários liberados com candidato", slots.filter((s) => s.candidates.length).length, "#horarios"],
    ["Avaliaram e não começaram", evals.length, "#avaliacoes"],
    [`Sem vir há ${settings.inactiveDays}+ dias`, inactive.length, "#retorno"],
    ["Na lista de espera", waitlist.length, "#espera"],
    ["Aniversariantes (7 dias)", birthdays.length, "#aniversarios"],
    ["NPS (90 dias)", nps.nps ?? "—", "#satisfacao"],
  ];

  const outreachTable = (rows: ReturnItem[], kind: "retorno" | "pos_avaliacao", empty: string) => (
    <table className="table">
      <thead><tr><th>Paciente</th><th>Último atendimento</th><th>Há</th><th></th></tr></thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.patientId}>
            <td><Link className="hover:underline" href={`/pacientes/${r.patientId}`}>{r.patientName}</Link></td>
            <td className="text-xs text-gray-600">{fmtD(r.lastDate)} · {r.serviceName} · {r.professionalName}</td>
            <td className="text-xs">{r.days} dias</td>
            <td className="whitespace-nowrap text-right">
              <span className="inline-flex flex-wrap justify-end gap-1">
                {tpls.length > 0 && (
                  <WhatsAppButton patientId={r.patientId} phone={r.whatsapp?.phone ?? null} to={r.whatsapp?.to} templates={tpls} suggested={has(kind)}
                    vars={vars({ paciente: r.patientName, responsavel: r.whatsapp?.to, profissional: r.professionalName, servico: r.serviceName })} />
                )}
                <form action={markOutreach}>
                  <input type="hidden" name="id" value={r.patientId} />
                  <input type="hidden" name="kind" value={kind} />
                  <button className="btn-ghost" title="Some da lista por 30 dias">Marcar contatado</button>
                </form>
              </span>
            </td>
          </tr>
        ))}
        {rows.length === 0 && <tr><td colSpan={4} className="py-6 text-center text-gray-500">{empty}</td></tr>}
      </tbody>
    </table>
  );

  return (
    <div className="space-y-4">
      <SectionTabs tabs={agendaTabs(user.role)} active="oportunidades" />
      <div>
        <h1 className="h1 mb-0">Oportunidades</h1>
        <p className="text-sm text-gray-600">
          O que a recepção pode fazer hoje para trazer receita: ocupar horários cancelados, converter avaliações em tratamento, chamar de volta quem sumiu
          e pedir avaliação para quem gostou. Nada é enviado sozinho: o botão abre o WhatsApp com a mensagem pronta.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-6">
        {kpis.map(([l, v, href]) => (
          <a key={l} href={href} className="card hover:border-gray-400"><p className="text-xs text-gray-500">{l}</p><p className="text-2xl font-semibold">{v}</p></a>
        ))}
      </div>

      <section id="horarios" className="card overflow-x-auto">
        <h2 className="h2">Horários liberados nos próximos 14 dias</h2>
        <p className="mb-2 text-xs text-gray-600">Cancelamentos e remarcações que deixaram o horário livre, com quem da lista de espera aceita aquele profissional, dia e turno.</p>
        <table className="table">
          <thead><tr><th>Horário</th><th>Profissional</th><th>Quem encaixa</th></tr></thead>
          <tbody>
            {slots.map((s) => (
              <tr key={s.key}>
                <td className="whitespace-nowrap">{WD[new Date(`${s.date}T12:00:00Z`).getUTCDay()]} {fmtD(s.date)} {fmtHM(s.minutes)}<span className="block text-xs text-gray-500">{s.durationMin} min · {s.roomName}</span></td>
                <td>{s.professionalName}<span className="block text-xs text-gray-500">{s.serviceName}</span></td>
                <td>
                  {s.candidates.length === 0 && <span className="text-xs text-gray-500">Ninguém da lista de espera encaixa. <Link className="underline" href={`/agenda?data=${s.date}`}>Abrir agenda</Link></span>}
                  <ul className="space-y-1">
                    {s.candidates.map((c) => (
                      <li key={c.entryId} className="flex flex-wrap items-center gap-2">
                        <Link className="text-sm hover:underline" href={`/pacientes/${c.patientId}`}>{c.patientName}</Link>
                        {c.reasons.length > 0 && <span className="text-xs text-sky-700">{c.reasons.join(", ")}</span>}
                        {c.notes && <span className="text-xs text-gray-500">{c.notes}</span>}
                        {tpls.length > 0 && (
                          <WhatsAppButton patientId={c.patientId} phone={c.whatsapp?.phone ?? null} to={c.whatsapp?.to} templates={tpls} suggested={has("encaixe")}
                            vars={vars({ paciente: c.patientName, responsavel: c.whatsapp?.to, data: s.date, hora: fmtHM(s.minutes), profissional: s.professionalName, servico: s.serviceName, sala: s.roomName })} />
                        )}
                        <form action={updateWaitlist}><input type="hidden" name="id" value={c.entryId} /><input type="hidden" name="acao" value="oferecido" /><button className="btn-ghost">Ofereci</button></form>
                        <form action={updateWaitlist}><input type="hidden" name="id" value={c.entryId} /><input type="hidden" name="acao" value="encaixado" /><button className="btn-ghost">Encaixado</button></form>
                      </li>
                    ))}
                  </ul>
                </td>
              </tr>
            ))}
            {slots.length === 0 && <tr><td colSpan={3} className="py-6 text-center text-gray-500">Nenhum horário liberado por cancelamento nos próximos 14 dias.</td></tr>}
          </tbody>
        </table>
      </section>

      <section id="avaliacoes" className="card overflow-x-auto">
        <h2 className="h2">Avaliaram e ainda não começaram o tratamento</h2>
        <p className="mb-2 text-xs text-gray-600">Avaliações dos últimos 120 dias sem nenhum atendimento depois. É o paciente mais fácil de converter: já conhece a clínica e recebeu a indicação.</p>
        {outreachTable(evals, "pos_avaliacao", "Toda avaliação recente já virou atendimento. Ótimo!")}
      </section>

      <section id="retorno" className="card overflow-x-auto">
        <h2 className="h2">Pacientes para chamar de volta</h2>
        <p className="mb-2 text-xs text-gray-600">
          Já atendidos, sem nada marcado e sem vir há mais de {settings.inactiveDays} dias (até 2 anos). Os que pararam há menos tempo aparecem primeiro.
          O prazo muda em Configurações › Oportunidades.
        </p>
        {outreachTable(inactive, "retorno", "Nenhum paciente parado no período.")}
      </section>

      <section id="espera" className="card overflow-x-auto">
        <h2 className="h2">Lista de espera</h2>
        <p className="mb-2 text-xs text-gray-600">Inclua pela ficha do paciente (botão &quot;Lista de espera&quot;). A ordem segue os critérios de Configurações › Oportunidades; no empate, vale quem entrou antes.</p>
        <table className="table">
          <thead><tr><th>Paciente</th><th>Quer</th><th>Dias e turnos</th><th>Prioridade</th><th>Desde</th><th></th></tr></thead>
          <tbody>
            {waitlist.map((w) => (
              <tr key={w.id}>
                <td><Link className="hover:underline" href={`/pacientes/${w.patient.id}`}>{w.patient.name}</Link>{w.notes && <span className="block text-xs text-gray-500">{w.notes}</span>}</td>
                <td className="text-xs">{w.professional?.name ?? "Qualquer profissional"}{w.service ? ` · ${w.service.name}` : ""}</td>
                <td className="text-xs">
                  {w.weekdays.length ? w.weekdays.map((d) => WEEKDAY_OPTIONS.find(([n]) => n === d)?.[1]).join(", ") : "qualquer dia"} · {w.periods.length ? w.periods.map((p) => PERIOD_LABEL[p]).join(", ") : "qualquer turno"}
                </td>
                <td className="text-xs">
                  <form action={setWaitlistPriority} className="flex items-center gap-1">
                    <input type="hidden" name="id" value={w.id} />
                    <select key={w.priority} className="input input-inline" name="priority" defaultValue={w.priority} aria-label={`Prioridade de ${w.patient.name}`}>
                      {PRIORITY_LABEL.map((l, i) => <option key={l} value={i}>{l}</option>)}
                    </select>
                    <button className="btn-ghost">Mudar</button>
                  </form>
                  <span className="text-gray-500">{w.score} pontos{w.reasons.length ? `: ${w.reasons.join(", ")}` : ""}</span>
                </td>
                <td className="text-xs text-gray-600">{fmtDateTime(w.createdAt)}{w.offeredAt && <span className="block text-sky-700">oferecido {fmtDateTime(w.offeredAt)}</span>}</td>
                <td className="whitespace-nowrap text-right">
                  <span className="inline-flex gap-1">
                    <form action={updateWaitlist}><input type="hidden" name="id" value={w.id} /><input type="hidden" name="acao" value="encaixado" /><button className="btn-ghost">Encaixado</button></form>
                    <form action={updateWaitlist}><input type="hidden" name="id" value={w.id} /><input type="hidden" name="acao" value="desistiu" /><button className="btn-ghost">Desistiu</button></form>
                  </span>
                </td>
              </tr>
            ))}
            {waitlist.length === 0 && <tr><td colSpan={6} className="py-6 text-center text-gray-500">Ninguém na lista de espera.</td></tr>}
          </tbody>
        </table>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <section id="aniversarios" className="card overflow-x-auto">
          <h2 className="h2">Aniversariantes dos próximos 7 dias</h2>
          <table className="table">
            <tbody>
              {birthdays.map((b) => (
                <tr key={b.patientId}>
                  <td><Link className="hover:underline" href={`/pacientes/${b.patientId}`}>{b.patientName}</Link></td>
                  <td className="text-xs">{b.inDays === 0 ? <b className="text-green-700">hoje</b> : `${fmtD(b.birth)} · em ${b.inDays} dia${b.inDays > 1 ? "s" : ""}`} · {b.age} anos</td>
                  <td className="text-right">
                    {tpls.length > 0 && <WhatsAppButton patientId={b.patientId} phone={b.whatsapp?.phone ?? null} to={b.whatsapp?.to} templates={tpls} suggested={has("aniversario")} vars={vars({ paciente: b.patientName, responsavel: b.whatsapp?.to })} />}
                  </td>
                </tr>
              ))}
              {birthdays.length === 0 && <tr><td className="py-6 text-center text-gray-500">Nenhum aniversário nos próximos 7 dias.</td></tr>}
            </tbody>
          </table>
        </section>

        <section id="pesquisa" className="card overflow-x-auto">
          <h2 className="h2">Enviar pesquisa de satisfação</h2>
          <p className="mb-2 text-xs text-gray-600">Atendidos nos últimos 7 dias (um por paciente, no máximo a cada 60 dias). A mensagem leva o link com a nota de 0 a 10.</p>
          <table className="table">
            <tbody>
              {surveys.map((s) => (
                <tr key={s.appointmentId}>
                  <td><Link className="hover:underline" href={`/pacientes/${s.patientId}`}>{s.patientName}</Link><span className="block text-xs text-gray-500">{fmtD(s.date)} · {s.professionalName}</span></td>
                  <td className="whitespace-nowrap text-right">
                    <span className="inline-flex gap-1">
                      {tpls.length > 0 && (
                        <WhatsAppButton appointmentId={s.appointmentId} phone={s.whatsapp?.phone ?? null} to={s.whatsapp?.to} templates={tpls} suggested={has("pesquisa")}
                          vars={vars({ paciente: s.patientName, responsavel: s.whatsapp?.to, data: s.date, profissional: s.professionalName, servico: s.serviceName, linkAvaliacao: surveyLink(s.appointmentId) })} />
                      )}
                      <form action={markSurveySent}><input type="hidden" name="id" value={s.appointmentId} /><button className="btn-ghost">Marcar enviada</button></form>
                    </span>
                  </td>
                </tr>
              ))}
              {surveys.length === 0 && <tr><td className="py-6 text-center text-gray-500">Nenhuma pesquisa pendente.</td></tr>}
            </tbody>
          </table>
        </section>
      </div>

      <section id="satisfacao" className="card">
        <h2 className="h2">Satisfação dos pacientes (90 dias)</h2>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
          {[
            ["NPS", nps.nps ?? "—"],
            ["Respostas", `${nps.count}${nps.sent ? ` de ${nps.sent} enviadas` : ""}`],
            ["Promotores (9-10)", nps.promoters],
            ["Neutros (7-8)", nps.passives],
            ["Detratores (0-6)", nps.detractors],
          ].map(([l, v]) => <div key={String(l)}><p className="text-xs text-gray-500">{l}</p><p className="text-xl font-semibold">{v}</p></div>)}
        </div>
        <p className="mt-1 text-[11px] text-gray-500">NPS = % de promotores − % de detratores. Acima de 50 é muito bom; acima de 75, excelente. {settings.reviewUrl ? "Quem dá 9 ou 10 recebe o convite para avaliar no Google." : "Cadastre o link de avaliação no Google em Configurações › Oportunidades para convidar quem deu 9 ou 10."}</p>
        {nps.byProfessional.length > 0 && (
          <table className="table mt-3">
            <thead><tr><th>Profissional</th><th>Respostas</th><th>Média</th><th>NPS</th></tr></thead>
            <tbody>{nps.byProfessional.map((p) => <tr key={p.name}><td>{p.name}</td><td>{p.summary.count}</td><td>{p.summary.average}</td><td>{p.summary.nps}</td></tr>)}</tbody>
          </table>
        )}
        {nps.comments.length > 0 && (
          <ul className="mt-3 space-y-1 text-sm">
            {nps.comments.map((c, i) => (
              <li key={i} className="rounded bg-gray-50 p-2"><b style={{ color: c.score <= 6 ? "#dc2626" : c.score <= 8 ? "#d97706" : "#16a34a" }}>{c.score}</b> · {c.comment}<span className="block text-xs text-gray-500">{fmtD(c.date)} · {c.patientName} · {c.professionalName}</span></li>
            ))}
          </ul>
        )}
      </section>

      <section id="origem" className="card overflow-x-auto">
        <h2 className="h2">De onde vêm os pacientes novos (12 meses)</h2>
        <p className="mb-2 text-xs text-gray-600">Pelo campo &quot;Como conheceu a clínica&quot; do cadastro. Mostra quais canais trazem paciente que de fato é atendido e paga, para decidir onde investir.</p>
        <table className="table">
          <thead><tr><th>Origem</th><th>Pacientes novos</th><th>Atendidos</th><th>Conversão</th><th>Recebido no caixa</th></tr></thead>
          <tbody>
            {sources.map((s) => (
              <tr key={s.source}><td>{s.source}</td><td>{s.patients}</td><td>{s.attended}</td><td>{s.patients ? Math.round((s.attended / s.patients) * 100) : 0}%</td><td>{brl(s.revenueCents)}</td></tr>
            ))}
            {sources.length === 0 && <tr><td colSpan={5} className="py-6 text-center text-gray-500">Nenhum paciente novo no período.</td></tr>}
          </tbody>
        </table>
      </section>
    </div>
  );
}
