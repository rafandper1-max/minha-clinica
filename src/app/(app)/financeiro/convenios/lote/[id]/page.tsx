import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { addDays, brl, fmtDateTime, fmtDay, todaySP } from "@/lib/format";
import { DEFAULT_PAYMENT_DAYS, moneyOf } from "@/lib/billing";
import { BatchActions, DropClaimButton, UndoReceiptButton } from "../../client";
import { RowGlosa, SituationBadge } from "../../shared";

export const metadata = { title: "Lote de convênio" };

export default async function Lote({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser("finance:read");
  const { id } = await params;
  const b = await db.insuranceBatch.findUnique({
    where: { id },
    include: {
      insurance: { include: { contract: true } },
      claims: {
        // Lote cancelado: mostra o que ele continha
        include: {
          appointment: { include: { patient: { include: { insurances: true } }, service: true, professional: true } },
          payments: { where: { receipt: { canceledAt: null } }, select: { paidCents: true } },
        },
        orderBy: { appointment: { startsAt: "asc" } },
      },
      receipts: { orderBy: { receivedAt: "asc" } },
    },
  });
  if (!b) notFound();
  const today = todaySP();
  const canWrite = can(user.role, "finance:write");
  const rows = b.claims.filter((c) => b.status === "CANCELADO" || !c.removedAt).map((c) => ({
    ...c, ...moneyOf({ ...c, batch: b }, today), claimId: c.id, patient: c.appointment.patient.name, date: todaySP(c.appointment.startsAt),
  }));
  const sum = (f: (r: (typeof rows)[number]) => number) => rows.reduce((s, r) => s + f(r), 0);
  const sent = b.status === "ENVIADO";
  return (
    <div className="space-y-4">
      <Link href="/financeiro/convenios?aba=lotes" className="text-xs text-gray-500 hover:underline print:hidden">← Lotes</Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="h1 mb-1">Lote {b.number} · {b.insurance.name}</h1>
          <p className="text-sm text-gray-600">
            Montado por {b.createdByName} em {fmtDateTime(b.createdAt)}
            {b.sentAt && <> · enviado em {fmtDay(b.sentAt)}</>}{b.protocol && <> · protocolo {b.protocol}</>}{b.dueDate && <> · previsão {fmtDay(b.dueDate)}</>}
            {b.status === "CANCELADO" && <strong className="text-red-700"> · CANCELADO</strong>}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <a className="btn-ghost" href={`/financeiro/convenios/planilha?lote=${b.id}`}>Baixar planilha (Excel)</a>
          {canWrite && (
            <BatchActions batchId={b.id} status={b.status} today={today} dueDate={addDays(today, b.insurance.contract?.paymentTermDays ?? DEFAULT_PAYMENT_DAYS)} hasReceipts={b.receipts.some((r) => !r.canceledAt)}
              items={rows.filter((r) => r.billedCents > r.paidCents).map((r) => ({ claimId: r.id, patient: r.patient, date: r.date, service: r.appointment.service.name, openCents: r.billedCents - r.paidCents }))} />
          )}
        </div>
      </div>
      <div className="card grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
        {[["Faturado", sum((r) => r.billedCents)], ["Recebido", sum((r) => r.paidCents)], ["Em aberto", sum((r) => r.pendingCents)], ["Glosa a resolver", sum((r) => r.openGlosaCents)]].map(([l, v]) => (
          <div key={l}><div className="text-xs text-gray-500">{l}</div><div className="text-lg font-semibold">{brl(v as number)}</div></div>
        ))}
      </div>
      {b.insurance.contract?.notes && <p className="rounded bg-amber-50 p-2 text-sm text-amber-800">Exigências do contrato: {b.insurance.contract.notes}</p>}
      <div className="card overflow-x-auto">
        <table className="table">
          <thead><tr><th>Data</th><th>Paciente</th><th>Procedimento</th><th>Guia / autorização</th><th className="text-right">Faturado</th>{sent && <th className="text-right">Recebido</th>}<th>Situação</th><th></th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="whitespace-nowrap">{fmtDay(new Date(r.date))}</td>
                <td><Link href={`/pacientes/${r.appointment.patientId}`} className="font-medium hover:underline">{r.patient}</Link><div className="text-[11px] text-gray-500">{r.appointment.patient.insurances.find((i) => i.providerId === b.insuranceId)?.cardNumber}</div></td>
                <td>{r.appointment.service.name}<div className="text-[11px] text-gray-500">{r.procedureCode ?? "sem código"} · {r.appointment.professional.name}</div></td>
                <td className="text-xs">{r.guideNumber ?? "—"}{r.authorizationNumber && r.authorizationNumber !== r.guideNumber && <> / {r.authorizationNumber}</>}</td>
                <td className="text-right">{brl(r.billedCents)}</td>
                {sent && <td className="text-right">{brl(r.paidCents)}</td>}
                <td>{b.status !== "CANCELADO" && <SituationBadge s={r.situation} />}{r.glosaReason && <div className="text-[11px] text-gray-600">{r.glosaReason}{r.glosaNote && `: ${r.glosaNote}`}</div>}
                  {b.status !== "CANCELADO" && r.appointment.status !== "REALIZADO" && <div className="text-[11px] text-red-700">atendimento não está mais como realizado</div>}</td>
                <td>{canWrite && (b.status === "ABERTO" ? <DropClaimButton claimId={r.id} /> : sent && <RowGlosa r={r} />)}</td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={8} className="py-6 text-center text-gray-500">O lote está vazio. Cancele-o ou monte outro.</td></tr>}
          </tbody>
        </table>
      </div>
      {b.receipts.length > 0 && (
        <div className="card overflow-x-auto">
          <h2 className="h2">Recebimentos</h2>
          <table className="table">
            <thead><tr><th>Data</th><th>Forma</th><th>Demonstrativo</th><th>Registrado por</th><th className="text-right">Valor</th><th></th></tr></thead>
            <tbody>
              {b.receipts.map((r) => (
                <tr key={r.id} className={r.canceledAt ? "text-gray-400" : ""}>
                  <td>{fmtDay(r.receivedAt)}</td><td>{r.method ?? "—"}</td><td>{r.reference ?? "—"}</td><td>{r.createdByName}</td><td className="text-right">{brl(r.totalCents)}</td>
                  <td>{r.canceledAt ? <span className="text-xs">estornado por {r.canceledByName}</span> : canWrite && <UndoReceiptButton receiptId={r.id} />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
