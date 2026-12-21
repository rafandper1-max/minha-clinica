import Link from "next/link";
import { ConfirmButton } from "@/components/confirm-button";
import { SectionTabs } from "@/components/section-tabs";
import { financeTabs } from "@/lib/navigation";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { addDays, brl, fmtDateTime, fmtDay, fmtTime, todaySP } from "@/lib/format";
import { centsToInput } from "@/lib/money";
import { cashierDay, cashierEntries, type ChargeRow } from "@/lib/cashier";
import { totalsByMethod } from "@/lib/cashier-rules";
import { reopenCashier, reverseReceipt } from "../actions/cashier";
import { CloseCashierForm, ReceiveForm } from "./forms";

export const metadata = { title: "Caixa do dia" };

/** Caixa da recepção: check-out dos atendimentos particulares, parcelas de pacote, recibos e fechamento do dia. */
export default async function Caixa({ searchParams }: { searchParams: Promise<{ data?: string; recebido?: string }> }) {
  const user = await requireUser("cashier:receive");
  const sp = await searchParams;
  const today = todaySP();
  const date = sp.data && /^\d{4}-\d{2}-\d{2}$/.test(sp.data) && sp.data <= today ? sp.data : today;
  const [{ charges, installments }, received, closing] = await Promise.all([
    cashierDay(date),
    cashierEntries(date),
    db.cashClosing.findUnique({ where: { date: new Date(date) } }),
  ]);
  const totals = totalsByMethod(received);
  const total = received.reduce((s, e) => s + e.amountCents, 0);
  const open = charges.filter((c) => c.receivedCents < c.priceCents);
  const openCents = open.reduce((s, c) => s + c.priceCents - c.receivedCents, 0);
  const isToday = date === today;
  const closer = closing ? await db.user.findUnique({ where: { id: closing.closedById }, select: { name: true } }) : null;
  const [, m, d] = date.split("-");
  const just = sp.recebido ? received.find((e) => e.id === sp.recebido) : undefined;
  const todayCharges = charges.filter((c) => c.date === date);
  const late = charges.filter((c) => c.date !== date);

  return (
    <div className="space-y-4">
      <SectionTabs tabs={financeTabs(user.role)} active="caixa" />
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <h1 className="h1 mb-0">Caixa {isToday ? "de hoje" : `de ${d}/${m}`}</h1>
          <p className="text-sm text-gray-600">Registre o que o paciente pagou no check-out. O recibo sai na hora e tudo entra no financeiro e no relatório do Receita Saúde.</p>
        </div>
        <form className="ml-auto flex items-center gap-1 text-sm" action="/caixa">
          <Link className="btn-ghost" href={`/caixa?data=${addDays(date, -1)}`} aria-label="Dia anterior">‹</Link>
          <input type="date" name="data" defaultValue={date} max={today} className="input input-inline" aria-label="Data" />
          <button className="btn-ghost">Ver</button>
          {!isToday && <Link className="btn-ghost" href="/caixa">Hoje</Link>}
        </form>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <div className="card"><p className="text-xs text-gray-500">Recebido no dia</p><p className="text-2xl font-semibold">{brl(total)}</p></div>
        <div className="card"><p className="text-xs text-gray-500">Em aberto</p><p className="text-2xl font-semibold">{brl(openCents)}</p><p className="text-[11px] text-gray-500">{open.length} atendimento(s)</p></div>
        <div className="card md:col-span-2">
          <p className="text-xs text-gray-500">Por forma de pagamento</p>
          <p className="text-sm">{Object.keys(totals).length ? Object.entries(totals).map(([k, v]) => `${k}: ${brl(v)}`).join(" · ") : "Nada recebido ainda."}</p>
        </div>
      </div>

      {just && (
        <div className="card flex flex-wrap items-center gap-3 text-sm" style={{ borderColor: "#16a34a" }}>
          <span className="text-green-700">Recebido {brl(just.amountCents)} ({just.method}) de {just.payerName ?? just.patient?.name}. Recibo nº {just.receiptNo}.</span>
          <Link className="btn" href={`/recibo/${just.id}`} target="_blank">Imprimir recibo</Link>
        </div>
      )}

      {closing && (
        <div className="card border-green-600 text-sm" style={{ borderColor: "#16a34a" }}>
          Caixa fechado em {fmtDateTime(closing.closedAt)}{closer ? ` por ${closer.name}` : ""}.
          {closing.countedCents !== null && <> Dinheiro contado: {brl(closing.countedCents)} (sistema: {brl((closing.totals as Record<string, number>)["Dinheiro"] ?? 0)}).</>}
          {closing.notes && <> Obs.: {closing.notes}</>}
          {can(user.role, "finance:write") && (
            <form action={reopenCashier} className="mt-2"><input type="hidden" name="date" value={date} /><button className="btn-ghost">Reabrir caixa</button></form>
          )}
        </div>
      )}

      <div className="card overflow-x-auto">
        <h2 className="h2">Atendimentos particulares do dia</h2>
        <ChargeTable rows={todayCharges} date={date} canReceive={!closing && isToday} empty="Nenhum atendimento particular avulso neste dia." />
        <p className="mt-2 text-[11px] text-gray-500">Sessões de pacote e de convênio não aparecem aqui: o pacote é cobrado pelas parcelas e o convênio pelo faturamento.</p>
      </div>

      {late.length > 0 && (
        <details className="card overflow-x-auto">
          <summary className="cursor-pointer font-medium">Atendidos nos últimos 30 dias sem recebimento ({late.length} · {brl(late.reduce((s, c) => s + c.priceCents - c.receivedCents, 0))})</summary>
          <div className="mt-2"><ChargeTable rows={late} date={date} canReceive={!closing && isToday} empty="" /></div>
        </details>
      )}

      {installments.length > 0 && (
        <div className="card overflow-x-auto">
          <h2 className="h2">Parcelas de pacote vencidas de quem veio hoje</h2>
          <table className="table">
            <thead><tr><th>Vencimento</th><th>Paciente</th><th>Parcela</th><th>Valor</th><th></th></tr></thead>
            <tbody>
              {installments.map((i) => (
                <tr key={i.id}>
                  <td>{fmtDay(i.dueDate)}</td>
                  <td><Link className="hover:underline" href={`/pacientes/${i.patientId}`}>{i.patientName}</Link></td>
                  <td className="text-xs">{i.description}</td>
                  <td>{brl(i.amountCents)}</td>
                  <td className="text-right">{!closing && isToday && <ReceiveForm kind="parcela" id={i.id} payerName={i.payer.name} payerCpf={i.payer.cpf} />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="card overflow-x-auto">
        <h2 className="h2">Recebimentos do dia</h2>
        <table className="table">
          <thead><tr><th>Recibo</th><th>Descrição</th><th>Pagou</th><th>Forma</th><th>Valor</th><th></th></tr></thead>
          <tbody>
            {received.map((e) => (
              <tr key={e.id}>
                <td>nº {e.receiptNo}</td>
                <td className="text-xs">{e.description}</td>
                <td className="text-xs">{e.payerName ?? e.patient?.name}</td>
                <td className="text-xs">{e.method}</td>
                <td>{brl(e.amountCents)}</td>
                <td className="whitespace-nowrap text-right">
                  <Link className="btn-ghost" href={`/recibo/${e.id}`} target="_blank">Recibo</Link>
                  {!closing && (isToday || can(user.role, "finance:write")) && (
                    <form action={reverseReceipt} className="inline"><input type="hidden" name="id" value={e.id} /><ConfirmButton className="btn-ghost" message="Estornar este recebimento? Ele sai do caixa do dia e o estorno fica registrado na auditoria.">Estornar</ConfirmButton></form>
                  )}
                </td>
              </tr>
            ))}
            {received.length === 0 && <tr><td colSpan={6} className="py-6 text-center text-gray-500">Nenhum recebimento.</td></tr>}
          </tbody>
        </table>
      </div>

      {!closing && (
        <div className="card">
          <h2 className="h2">Fechar o caixa</h2>
          <p className="mb-2 text-sm text-gray-600">Confira a gaveta: o sistema mostra quanto deveria haver em dinheiro ({brl(totals["Dinheiro"] ?? 0)}). Depois de fechado, só o financeiro reabre.</p>
          <CloseCashierForm date={date} cashCents={totals["Dinheiro"] ?? 0} />
        </div>
      )}
    </div>
  );
}

function ChargeTable({ rows, date, canReceive, empty }: { rows: ChargeRow[]; date: string; canReceive: boolean; empty: string }) {
  return (
    <table className="table">
      <thead><tr><th>Quando</th><th>Paciente</th><th>Atendimento</th><th>Valor</th><th>Situação</th><th></th></tr></thead>
      <tbody>
        {rows.map((c) => {
          const due = c.priceCents - c.receivedCents;
          return (
            <tr key={c.id} id={`at-${c.id}`}>
              <td className="whitespace-nowrap">{c.date === date ? fmtTime(c.time) : <span className="text-amber-700">{fmtDay(new Date(c.date))} {fmtTime(c.time)}</span>}</td>
              <td><Link className="hover:underline" href={`/pacientes/${c.patientId}`}>{c.patientName}</Link></td>
              <td>{c.service}<span className="block text-xs text-gray-500">{c.professional}</span></td>
              <td>{brl(c.priceCents)}</td>
              <td className="text-xs">
                {due <= 0 ? <span className="text-green-700">recebido</span> : c.receivedCents > 0 ? <span className="text-amber-700">faltam {brl(due)}</span> : <span className="text-gray-500">{c.status === "REALIZADO" ? "atendido, a receber" : "a receber"}</span>}
              </td>
              <td className="text-right">
                {due > 0 && canReceive && <ReceiveForm kind="atendimento" id={c.id} amount={centsToInput(due)} payerName={c.payer.name} payerCpf={c.payer.cpf} />}
              </td>
            </tr>
          );
        })}
        {rows.length === 0 && empty && <tr><td colSpan={6} className="py-6 text-center text-gray-500">{empty}</td></tr>}
      </tbody>
    </table>
  );
}
