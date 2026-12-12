import type { AppointmentStatus } from "@prisma/client";

export const STATUS_LABEL: Record<AppointmentStatus, string> = {
  AGENDADO: "Agendado",
  CONFIRMADO: "Confirmado",
  REALIZADO: "Realizado",
  FALTOU: "Faltou",
  CANCELADO: "Cancelado",
  REAGENDADO: "Reagendado",
};

const COLORS: Record<AppointmentStatus, string> = {
  AGENDADO: "bg-gray-100 text-gray-700",
  CONFIRMADO: "bg-sky-100 text-sky-800",
  REALIZADO: "bg-lime-100 text-lime-800",
  FALTOU: "bg-rose-100 text-rose-800",
  CANCELADO: "bg-gray-100 text-gray-400 line-through",
  REAGENDADO: "bg-amber-100 text-amber-800",
};

export function StatusBadge({ status }: { status: AppointmentStatus }) {
  return <span className={`rounded px-1.5 py-0.5 text-xs font-medium ${COLORS[status]}`}>{STATUS_LABEL[status]}</span>;
}
