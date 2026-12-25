import { SITUATIONS, type Situation } from "@/lib/conciliation";
import type { ConciliationRow } from "@/lib/billing";
import { GlosaButton } from "./client";

const TONE: Record<Situation, string> = {
  NAO_FATURADO: "bg-amber-50 text-amber-800", EM_LOTE: "bg-gray-100 text-gray-700", AGUARDANDO: "bg-sky-50 text-sky-800", ATRASADO: "bg-red-50 text-red-700",
  PARCIAL: "bg-amber-50 text-amber-800", GLOSA: "bg-red-50 text-red-700", EM_RECURSO: "bg-amber-50 text-amber-800", GLOSA_ACEITA: "bg-gray-100 text-gray-600",
  PAGO_A_MAIOR: "bg-amber-50 text-amber-800", PAGO: "bg-lime-50 text-lime-800",
};

export function SituationBadge({ s }: { s: Situation }) {
  return <span className={`inline-block rounded px-1.5 py-0.5 text-xs ${TONE[s]}`}>{SITUATIONS[s]}</span>;
}

type Row = Pick<ConciliationRow, "claimId" | "patient" | "date" | "billedCents" | "paidCents" | "openGlosaCents" | "lostCents" | "glosaReason" | "glosaStatus" | "glosaNote" | "situation">;

/** Botão de glosa: só faz sentido em lote enviado e com valor em aberto. */
export function RowGlosa({ r }: { r: Row }) {
  const left = r.billedCents - r.paidCents;
  if (!r.claimId || left <= 0 || r.situation === "EM_LOTE" || r.situation === "NAO_FATURADO") return null;
  return <GlosaButton row={{ claimId: r.claimId, patient: r.patient, date: r.date, leftCents: left, openCents: r.openGlosaCents + r.lostCents, reason: r.glosaReason, status: r.glosaStatus, note: r.glosaNote }} />;
}
