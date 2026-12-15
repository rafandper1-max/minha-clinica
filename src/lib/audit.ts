import type { Prisma } from "@prisma/client";
import { db } from "./db";

export async function audit(
  userId: string | null,
  action: string,
  entity: string,
  entityId?: string | null,
  data?: Prisma.InputJsonValue,
) {
  await db.auditLog.create({ data: { userId, action, entity, entityId: entityId ?? null, data } });
}

type Plain = string | number | boolean | null | undefined | Date;

/** Campos que mudaram, no formato { campo: { de, para } }, para a trilha de auditoria. */
export function changes<T extends Record<string, unknown>>(before: T, after: Partial<T>, keys: (keyof T)[]) {
  const norm = (v: unknown): Plain => (v instanceof Date ? v.toISOString() : (v as Plain) ?? null);
  const out: Record<string, { de: Plain; para: Plain }> = {};
  for (const k of keys) {
    if (!(k in after)) continue;
    const de = norm(before[k]);
    const para = norm(after[k]);
    if (de !== para) out[String(k)] = { de, para };
  }
  return out;
}
