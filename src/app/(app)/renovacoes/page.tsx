import Link from "next/link";
import { SectionTabs } from "@/components/section-tabs";
import { agendaTabs } from "@/lib/navigation";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { getClient } from "@/lib/branding";
import { fmtDateTime, todaySP } from "@/lib/format";
import { renewalQueue } from "@/lib/renewal-queue";
import { ORIGIN_LABEL } from "@/lib/packages";
import { pickWhatsApp } from "@/lib/whatsapp";
import { WhatsAppButton } from "@/components/whatsapp-button";
import { markRenewalNotified } from "../actions/packages";

export const metadata = { title: "Renovações" };

const TONE: Record<string, string> = {
  ESGOTADO: "bg-red-50 text-red-700",
  VENCIDO: "bg-red-50 text-red-700",
  ACABANDO: "bg-amber-50 text-amber-800",
  VENCENDO: "bg-amber-50 text-amber-800",
};

/** Fila de renovação de pacotes, autorizações de convênio e carteirinhas. */
export default async function Renovacoes() {
  const user = await requireUser("packages:write");
  const today = todaySP();
  const { packages, cards } = await renewalQueue(today);
  const ids = [...new Set([...packages.map((p) => p.patientId), ...cards.map((c) => c.patientId)])];
  const [people, templates] = await Promise.all([
    db.patient.findMany({ where: { id: { in: ids } }, select: { id: true, contacts: true, guardians: true } }),
    db.messageTemplate.findMany({ where: { active: true }, orderBy: { name: "asc" } }),
  ]);
  const wa = new Map(people.map((p) => [p.id, pickWhatsApp(p.contacts, p.guardians)]));
  const tpls = templates.map((t) => ({ key: t.key, name: t.name, body: t.body }));
  const clinic = getClient().nomeCurto;
  const pending = packages.filter((p) => !p.notifiedAt).length;

  return (
    <div className="space-y-4">
      <SectionTabs tabs={agendaTabs(user.role)} active="renovacoes" />
      <div>
        <h1 className="h1 mb-0">Renovações</h1>
        <p className="text-sm text-gray-600">
          Pacotes e autorizações acabando, vencendo ou esgotados, e carteirinhas de convênio vencendo. Avise o paciente antes da última sessão
          para não perder os horários dele nem fazer sessão sem cobertura.
        </p>
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[["Para renovar", packages.length], ["Ainda não avisados", pending], ["Autorizações de convênio", packages.filter((p) => p.origin === "CONVENIO").length], ["Carteirinhas vencendo", cards.length]].map(([l, v]) => (
          <div key={l} className="card"><p className="text-xs text-gray-500">{l}</p><p className="text-2xl font-semibold">{v}</p></div>
        ))}
      </div>
      <div className="card overflow-x-auto">
        <h2 className="h2">Pacotes e autorizações</h2>
        <table className="table">
          <thead><tr><th>Paciente</th><th>Pacote</th><th>Situação</th><th>Saldo</th><th>Aviso</th><th></th></tr></thead>
          <tbody>
            {packages.map((p) => {
              const contact = wa.get(p.patientId) ?? null;
              const saldo = p.balance.remaining === 0 ? "sessões esgotadas" : p.balance.remaining === 1 ? "1 sessão restante" : `${p.balance.remaining} sessões restantes`;
              return (
                <tr key={p.packageId} className={p.notifiedAt ? "opacity-60" : undefined}>
                  <td><Link className="hover:underline" href={`/pacientes/${p.patientId}`}>{p.patientName}</Link></td>
                  <td>
                    {p.serviceName}
                    <span className="block text-xs text-gray-500">{ORIGIN_LABEL[p.origin]}{p.insuranceName ? ` · ${p.insuranceName}` : ""}{p.professionalName ? ` · ${p.professionalName}` : ""}</span>
                  </td>
                  <td><span className={`rounded px-1.5 py-0.5 text-xs ${TONE[p.reason.code]}`}>{p.reason.label}</span></td>
                  <td className="text-xs text-gray-600">{p.balance.used} usadas · {p.balance.scheduled} agendadas · {p.balance.total} no total</td>
                  <td className="text-xs">{p.notifiedAt ? <span className="text-green-700">avisado {fmtDateTime(p.notifiedAt)}{p.notifiedBy ? ` por ${p.notifiedBy}` : ""}</span> : <span className="text-gray-500">pendente</span>}</td>
                  <td className="whitespace-nowrap text-right">
                    <span className="inline-flex flex-wrap justify-end gap-1">
                      {tpls.length > 0 && (
                        <WhatsAppButton
                          patientId={p.patientId}
                          phone={contact?.phone ?? null}
                          to={contact?.to}
                          templates={tpls}
                          suggested={tpls.some((t) => t.key === "renovacao") ? "renovacao" : undefined}
                          vars={{ paciente: p.patientName, responsavel: contact?.to, data: today, hora: "", profissional: p.professionalName ?? "nossa equipe", servico: p.serviceName, sala: "", clinica: clinic, saldo }}
                        />
                      )}
                      <form action={markRenewalNotified}>
                        <input type="hidden" name="id" value={p.packageId} />
                        <input type="hidden" name="on" value={p.notifiedAt ? "0" : "1"} />
                        <button className="btn-ghost">{p.notifiedAt ? "Desmarcar" : "Marcar avisado"}</button>
                      </form>
                      <Link className="btn-ghost" href={`/pacientes/${p.patientId}#pacotes`}>Abrir novo pacote</Link>
                    </span>
                  </td>
                </tr>
              );
            })}
            {packages.length === 0 && <tr><td colSpan={6} className="py-6 text-center text-gray-500">Nenhum pacote precisando de renovação.</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="card overflow-x-auto">
        <h2 className="h2">Carteirinhas de convênio</h2>
        <table className="table">
          <thead><tr><th>Paciente</th><th>Convênio</th><th>Situação</th></tr></thead>
          <tbody>
            {cards.map((c) => (
              <tr key={c.id}>
                <td><Link className="hover:underline" href={`/pacientes/${c.patientId}`}>{c.patientName}</Link></td>
                <td>{c.providerName}</td>
                <td className="text-xs text-amber-800">{c.label}</td>
              </tr>
            ))}
            {cards.length === 0 && <tr><td colSpan={3} className="py-6 text-center text-gray-500">Nenhuma carteirinha vencendo nos próximos 30 dias.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
