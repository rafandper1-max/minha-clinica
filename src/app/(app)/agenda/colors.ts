import type { AppointmentStatus } from "@prisma/client";
import type { ColorBy } from "@/lib/calendar";
import type { CalEvent } from "./types";

export const STATUS_COLOR: Record<AppointmentStatus, string> = {
  AGENDADO: "#64748B",
  CONFIRMADO: "#2EAAF5",
  REALIZADO: "#65A30D",
  FALTOU: "#E11D48",
  CANCELADO: "#9CA3AF",
  REAGENDADO: "#F59E0B",
};

export function eventColor(e: CalEvent, by: ColorBy): string {
  if (by === "status") return STATUS_COLOR[e.status];
  if (by === "profissional") return e.professionalColor;
  return e.specialtyColor;
}

/** Cor com transparência (#RRGGBB + alfa) para o fundo do cartão. */
export function tint(hex: string, alpha = 0.16): string {
  const a = Math.round(alpha * 255).toString(16).padStart(2, "0");
  return /^#[0-9a-fA-F]{6}$/.test(hex) ? `${hex}${a}` : hex;
}

/** Fundo dos bloqueios: cinza listrado, para não se confundir com a cor de nenhum profissional. */
export const BLOCK_PATTERN = "repeating-linear-gradient(135deg,#e5e7eb,#e5e7eb 6px,#f3f4f6 6px,#f3f4f6 12px)";
