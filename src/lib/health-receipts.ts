import "server-only";
import { db } from "./db";
import { addMonths } from "./money";

export type HealthReceiptRow = {
  id: string;
  receiptNo: number;
  paidAt: string; // AAAA-MM-DD
  professionalId: string | null;
  professional: string;
  council: string;
  payerName: string;
  payerCpf: string | null;
  patientName: string;
  patientCpf: string | null;
  amountCents: number;
  method: string | null;
  description: string;
  /** Código NBS do serviço (NFS-e nacional / reforma tributária), quando cadastrado. */
  nbsCode?: string | null;
};

/**
 * Pagamentos de pacientes recebidos no mês, por profissional, com os dados que o Receita Saúde pede:
 * CPF de quem pagou, CPF do paciente (quando é outra pessoa), valor e data do pagamento.
 * Serve também para o contador emitir a NFS-e quando a clínica (PJ) é quem recebe.
 */
export async function healthReceiptRows(month: string): Promise<HealthReceiptRow[]> {
  const start = `${month}-01`;
  const end = addMonths(start, 1);
  const entries = await db.cashEntry.findMany({
    where: {
      type: "ENTRADA", status: "REALIZADO", patientId: { not: null },
      paidAt: { gte: new Date(start), lt: new Date(end) },
      OR: [{ appointmentId: { not: null } }, { packageId: { not: null } }, { category: { in: ["Atendimentos", "Pacotes"] } }],
    },
    include: {
      patient: { select: { name: true, cpf: true, guardians: { select: { name: true, cpf: true, isFinancial: true, isLegal: true } } } },
      professional: { select: { id: true, name: true, council: true, councilNumber: true } },
      package: { select: { professional: { select: { id: true, name: true, council: true, councilNumber: true } }, service: { select: { nbsCode: true } } } },
      appointment: { select: { service: { select: { nbsCode: true } } } },
    },
    orderBy: [{ paidAt: "asc" }, { receiptNo: "asc" }],
  });
  return entries.map((e) => {
    const pro = e.professional ?? e.package?.professional ?? null;
    const g = e.patient?.guardians.find((x) => x.isFinancial) ?? e.patient?.guardians.find((x) => x.isLegal);
    return {
      id: e.id,
      receiptNo: e.receiptNo,
      paidAt: e.paidAt!.toISOString().slice(0, 10),
      professionalId: pro?.id ?? null,
      professional: pro?.name ?? "Sem profissional definido",
      council: pro ? `${pro.council} ${pro.councilNumber}` : "",
      payerName: e.payerName ?? g?.name ?? e.patient?.name ?? "",
      payerCpf: e.payerCpf ?? (e.payerName ? null : g?.cpf ?? e.patient?.cpf ?? null),
      patientName: e.patient?.name ?? "",
      patientCpf: e.patient?.cpf ?? null,
      amountCents: e.amountCents,
      method: e.method,
      description: e.description,
      nbsCode: e.appointment?.service.nbsCode ?? e.package?.service.nbsCode ?? null,
    };
  });
}

/** CSV (separado por ponto e vírgula, para abrir no Excel) com os recebimentos do mês. */
export function healthReceiptsCsv(rows: HealthReceiptRow[]): string {
  const q = (v: string | number | null) => {
    const s = v === null ? "" : String(v);
    return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const head = ["Profissional", "Conselho", "Data do pagamento", "Recibo nº", "Quem pagou", "CPF de quem pagou", "Paciente", "CPF do paciente", "Valor (R$)", "Forma", "Descrição", "Código NBS"];
  const lines = rows.map((r) =>
    [r.professional, r.council, r.paidAt.split("-").reverse().join("/"), r.receiptNo, r.payerName, r.payerCpf, r.patientName, r.patientCpf, (r.amountCents / 100).toFixed(2).replace(".", ","), r.method, r.description, r.nbsCode ?? null].map(q).join(";"),
  );
  return "﻿" + [head.join(";"), ...lines].join("\r\n") + "\r\n";
}
