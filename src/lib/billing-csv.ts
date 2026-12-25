import "server-only";
import { db } from "./db";
import { todaySP } from "./format";
import { SITUATIONS } from "./conciliation";
import type { ConciliationRow } from "./billing";

const br = (d: string | null) => (d ? d.split("-").reverse().join("/") : "");
const money = (c: number) => (c / 100).toFixed(2).replace(".", ",");

/** Número longo (carteirinha, guia): ="…" impede o Excel de cortar zeros à esquerda ou virar notação científica. */
const digits = (v: string | null | undefined) => (v && /^\d+$/.test(v) ? { digits: v } : v ?? null);
type Cell = string | number | null | { digits: string };

/** CSV com ponto e vírgula, para abrir no Excel em português. */
export function toCsv(head: string[], lines: Cell[][]): string {
  const q = (v: Cell) => {
    if (v && typeof v === "object") return `"=""${v.digits}"""`;
    let s = v === null ? "" : String(v);
    // Texto digitado que começa como fórmula não pode ser executado pelo Excel
    if (typeof v === "string" && /^[=+@\t\r]|^-(?!\d)/.test(s)) s = `'${s}`;
    return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return "\uFEFF" + [head, ...lines].map((l) => l.map(q).join(";")).join("\r\n") + "\r\n";
}

export function conciliationCsv(rows: ConciliationRow[]): string {
  return toCsv(
    ["Data", "Paciente", "Convênio", "Serviço", "Profissional", "Lote", "Enviado em", "Previsão", "Último pagamento", "Tabela (R$)", "Faturado (R$)", "Recebido (R$)", "Pendente (R$)", "Glosado (R$)", "Recuperado (R$)", "Motivo da glosa", "Situação"],
    rows.map((r) => [
      br(r.date), r.patient, r.insurance, r.service, r.professional, r.batchNumber, br(r.sentAt), br(r.dueDate), br(r.lastPaidAt),
      money(r.contractedCents), money(r.billedCents), money(r.paidCents), money(r.pendingCents), money(r.glosaCents), money(r.recoveredCents), r.glosaReason, SITUATIONS[r.situation],
    ]),
  );
}

/** Relação do lote para digitar ou anexar no portal do convênio. */
export async function batchCsv(id: string): Promise<{ number: number; csv: string } | null> {
  const b = await db.insuranceBatch.findUnique({
    where: { id },
    include: { claims: { where: { removedAt: null }, include: { appointment: { include: { patient: { include: { insurances: true } }, service: true, professional: true } } }, orderBy: { appointment: { startsAt: "asc" } } } },
  });
  if (!b) return null;
  return {
    number: b.number,
    csv: toCsv(
      ["Data", "Paciente", "Carteirinha", "Guia", "Autorização", "Código", "Procedimento", "Profissional", "Conselho", "Valor (R$)"],
      b.claims.map(({ appointment: a, ...c }) => [
        br(todaySP(a.startsAt)), a.patient.name, digits(a.patient.insurances.find((i) => i.providerId === b.insuranceId)?.cardNumber), digits(c.guideNumber), digits(c.authorizationNumber), digits(c.procedureCode),
        a.service.name, a.professional.name, `${a.professional.council} ${a.professional.councilNumber}`, money(c.billedCents),
      ]),
    ),
  };
}
