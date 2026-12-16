import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { currentUser } from "@/lib/auth";
import { redirect } from "next/navigation";
import { can } from "@/lib/permissions";
import { getClient } from "@/lib/branding";
import { brl, fmtDay } from "@/lib/format";
import { formatCpf } from "@/lib/cpf";
import { brlExtenso } from "@/lib/cashier-rules";
import { BrandMark } from "@/components/brand-mark";
import { PrintButton } from "./print-button";

const MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

/** Recibo de pagamento, para imprimir ou salvar em PDF. */
export default async function Recibo({ params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (!can(user.role, "cashier:receive") && !can(user.role, "finance:read")) redirect("/?negado=1");
  const { id } = await params;
  const e = await db.cashEntry.findUnique({
    where: { id },
    include: {
      patient: { select: { name: true, cpf: true } },
      professional: { select: { name: true, council: true, councilNumber: true } },
      package: { include: { professional: { select: { name: true, council: true, councilNumber: true } }, service: { select: { name: true } } } },
    },
  });
  if (!e || e.type !== "ENTRADA" || e.status !== "REALIZADO" || !e.paidAt) notFound();
  const c = getClient();
  const pro = e.professional ?? e.package?.professional ?? null;
  const paid = e.paidAt.toISOString().slice(0, 10).split("-").map(Number);
  return (
    <main className="mx-auto max-w-2xl p-6 print:p-0">
      <div className="card space-y-5 print:border-0 print:shadow-none">
        <div className="flex items-center gap-3 border-b border-gray-200 pb-3">
          <BrandMark size={40} />
          <div>
            <p className="font-semibold">{c.nome}</p>
            <p className="text-xs text-gray-500">{[c.cidade, c.site].filter(Boolean).join(" · ")}</p>
          </div>
          <div className="ml-auto text-right">
            <p className="text-lg font-semibold">RECIBO nº {e.receiptNo}</p>
            <p className="text-xl font-bold">{brl(e.amountCents)}</p>
          </div>
        </div>
        <p className="leading-relaxed">
          Recebemos de <b>{e.payerName ?? e.patient?.name}</b>
          {e.payerCpf && <>, CPF {formatCpf(e.payerCpf)}</>}, a importância de <b>{brl(e.amountCents)}</b> ({brlExtenso(e.amountCents)}), referente a{" "}
          <b>{e.description}</b>
          {e.patient && <>, atendimento de <b>{e.patient.name}</b>{e.patient.cpf && <> (CPF {formatCpf(e.patient.cpf)})</>}</>}
          {pro && <>, realizado por <b>{pro.name}</b> ({pro.council} {pro.councilNumber})</>}.
        </p>
        <p className="text-sm text-gray-700">Forma de pagamento: {e.method ?? "não informada"}. Data do pagamento: {fmtDay(e.paidAt)}.</p>
        <p className="pt-6 text-sm">{c.cidade ? `${c.cidade}, ` : ""}{paid[2]} de {MONTHS[paid[1] - 1]} de {paid[0]}.</p>
        <div className="pt-10 text-center text-sm">
          <div className="mx-auto w-72 border-t border-gray-400 pt-1">{c.nome}</div>
        </div>
        <p className="text-[10px] text-gray-500">
          Comprovante de pagamento da clínica. O documento fiscal é emitido à parte: pelo Receita Saúde, quando o profissional atende como autônomo, ou pela nota fiscal de serviço (NFS-e), quando quem recebe é a clínica.
        </p>
      </div>
      <div className="mt-4 text-center"><PrintButton /></div>
    </main>
  );
}
