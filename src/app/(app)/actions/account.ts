"use server";
import crypto from "node:crypto";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { requireUser } from "@/lib/auth";

/** Cria (ou troca) o link secreto de assinatura da agenda. Trocar invalida o link antigo. */
export async function renewCalendarLink() {
  const user = await requireUser("schedule:read");
  const token = crypto.randomBytes(24).toString("base64url");
  await db.user.update({ where: { id: user.id }, data: { calendarToken: token } });
  await audit(user.id, user.calendarToken ? "trocar_link_calendario" : "criar_link_calendario", "User", user.id);
  revalidatePath("/celular");
}

export async function revokeCalendarLink() {
  const user = await requireUser("schedule:read");
  await db.user.update({ where: { id: user.id }, data: { calendarToken: null } });
  await audit(user.id, "desativar_link_calendario", "User", user.id);
  revalidatePath("/celular");
}
