import { DAY_MS } from "./growth";

/** A pesquisa aceita resposta até 30 dias depois do atendimento realizado (e pode ser corrigida até 2 dias após a 1ª resposta). */
export function surveyOpen(a: { status: string; startsAt: Date; npsAt: Date | null }, now = new Date()): boolean {
  if (a.status !== "REALIZADO") return false;
  if (now.getTime() - a.startsAt.getTime() > 30 * DAY_MS) return false;
  if (a.npsAt && now.getTime() - a.npsAt.getTime() > 2 * DAY_MS) return false;
  return true;
}
