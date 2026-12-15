import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { brl, fmtDateTime, fmtDay } from "@/lib/format";
import { fmtHours, PAY_MODEL_LABEL } from "@/lib/payroll";
import { StatusBadge } from "@/components/status";

/** Demonstrativo do fechamento: serve de conferência e de recibo para o profissional. */
export default async function Fechamento({ params }: { params: Promise<{ id: string }> }) {
  await requireUser("finance:read");
  const { id } = await params;
  const p = await db.professionalPayout.findUnique({
    where: { id },
    include: {
      professional: true,
      appointments: { include: { patient: true, service: true }, orderBy: { startsAt: "asc" } },
      workLogs: { orderBy: { date: "asc" } },
    },
  });
  if (!p) notFound();
  const people = await db.user.findMany({ where: { id: { in: [p.createdById, p.approvedById, p.paidById].filter(Boolean) as string[] } } });
  const who = (uid: string | null) => people.find((u) => u.id === uid)?.name ?? "—";
  const rule = p.payModel === "PERCENTUAL" ? `${p.percent ?? 0}% do valor do atendimento` : `${brl(p.rateCents ?? 0)} ${p.payModel === "POR_HORA" ? "por hora" : "por atendimento"}`;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <Link href="/financeiro?aba=profissionais" className="text-xs text-gray-500 hover:underline">← Pagamento de profissionais</Link>
          <h1 className="h1 mb-1">Fechamento · {p.professional.name}</h1>
          <p className="text-sm text-gray-600">Período {fmtDay(p.periodStart)} a {fmtDay(p.periodEnd)} · {PAY_MODEL_LABEL[p.payModel]}: {rule}</p>
        </div>
        <span className="text-xs text-gray-500 print:hidden">Use Ctrl+P para imprimir ou salvar em PDF.</span>
      </div>

      <div className="card grid gap-2 text-sm sm:grid-cols-4">
        <div><div className="text-xs text-gray-500">Atendimentos</div><div className="font-semibold">{p.appointmentCount}</div></div>
        <div><div className="text-xs text-gray-500">Horas</div><div className="font-semibold">{fmtHours(p.minutes)}</div></div>
        <div><div className="text-xs text-gray-500">Apurado</div><div className="font-semibold">{brl(p.grossCents)}</div></div>
        <div>
          <div className="text-xs text-gray-500">Total {p.adjustmentCents !== 0 && `(ajuste ${p.adjustmentCents > 0 ? "+" : "−"}${brl(Math.abs(p.adjustmentCents))})`}</div>
          <div className="text-lg font-semibold">{brl(p.totalCents)}</div>
        </div>
        <div className="text-xs text-gray-600 sm:col-span-4">
          Gerado por {who(p.createdById)} em {fmtDateTime(p.createdAt)}
          {p.approvedAt && <> · aprovado por {who(p.approvedById)} em {fmtDateTime(p.approvedAt)}</>}
          {p.paidAt && <> · pago em {fmtDay(p.paidAt)} (registrado por {who(p.paidById)})</>}
          {p.status === "CANCELADO" && <strong className="text-red-700"> · CANCELADO</strong>}
          {p.notes && <> · Obs.: {p.notes}</>}
          {p.professional.pixKey && <> · PIX/banco: {p.professional.pixKey}</>}
        </div>
      </div>

      <div className="card">
        <h2 className="h2">Atendimentos incluídos</h2>
        <table className="table">
          <thead><tr><th>Data</th><th>Paciente</th><th>Serviço</th><th>Situação</th><th className="text-right">Duração</th></tr></thead>
          <tbody>
            {p.appointments.map((a) => (
              <tr key={a.id}>
                <td>{fmtDateTime(a.startsAt)}</td>
                <td>{a.patient.name}</td>
                <td>{a.service.name}</td>
                <td><StatusBadge status={a.status} /></td>
                <td className="text-right">{fmtHours(Math.round((a.endsAt.getTime() - a.startsAt.getTime()) / 60_000))}</td>
              </tr>
            ))}
            {p.appointments.length === 0 && <tr><td colSpan={5} className="py-4 text-center text-gray-500">{p.status === "CANCELADO" ? "Fechamento cancelado: os atendimentos voltaram para a apuração." : "Nenhum."}</td></tr>}
          </tbody>
        </table>
      </div>
      {p.workLogs.length > 0 && (
        <div className="card">
          <h2 className="h2">Horas fora da agenda</h2>
          <table className="table">
            <thead><tr><th>Data</th><th>Descrição</th><th className="text-right">Horas</th></tr></thead>
            <tbody>{p.workLogs.map((w) => <tr key={w.id}><td>{fmtDay(w.date)}</td><td>{w.description}</td><td className="text-right">{fmtHours(w.minutes)}</td></tr>)}</tbody>
          </table>
        </div>
      )}
    </div>
  );
}
