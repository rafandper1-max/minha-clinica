import "server-only";
import { db } from "../db";
import { phoneKey } from "./policy";

/** Fichas ligadas a um número de WhatsApp: do próprio paciente ou do responsável. */
export async function patientsByPhone(from: string): Promise<{ id: string; name: string; active: boolean }[]> {
  const tail = from.slice(-8);
  const found = await db.patient.findMany({
    where: { OR: [{ contacts: { some: { value: { endsWith: tail } } } }, { guardians: { some: { phone: { endsWith: tail } } } }] },
    select: { id: true, name: true, active: true, contacts: { select: { value: true } }, guardians: { select: { phone: true } } },
    orderBy: { name: "asc" },
  });
  const key = phoneKey(from);
  return found
    .filter((p) => [...p.contacts.map((c) => c.value), ...p.guardians.map((g) => g.phone ?? "")].some((v) => phoneKey(v) === key))
    .map(({ id, name, active }) => ({ id, name, active }));
}
