"use server";
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { hashRecovery, newRecoveryCodes, newTotpSecret, openSecret, sealSecret, verifyTotp } from "@/lib/totp";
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

/* ===================== Verificação em duas etapas ===================== */


export type TwoFactorState = { ok: boolean; message: string; codes?: string[] } | null;

/** Passo 1: gera o segredo (ainda não ativo) para mostrar o QR code. */
export async function startTwoFactor() {
  const user = await requireUser();
  if (user.totpEnabledAt) return;
  await db.user.update({ where: { id: user.id }, data: { totpSecret: sealSecret(newTotpSecret()) } });
  revalidatePath("/conta");
}

export async function cancelTwoFactorSetup() {
  const user = await requireUser();
  if (user.totpEnabledAt) return;
  await db.user.update({ where: { id: user.id }, data: { totpSecret: null } });
  revalidatePath("/conta");
}

/** Passo 2: confirma com o primeiro código do aplicativo e entrega os códigos de recuperação. */
export async function confirmTwoFactor(_prev: TwoFactorState, form: FormData): Promise<TwoFactorState> {
  const user = await requireUser();
  if (user.totpEnabledAt) return { ok: false, message: "A verificação em duas etapas já está ativa." };
  if (!user.totpSecret) return { ok: false, message: "Comece de novo: clique em Ativar." };
  if (!verifyTotp(openSecret(user.totpSecret), String(form.get("codigo") ?? ""))) {
    return { ok: false, message: "Código incorreto. Confira se o relógio do celular está certo e digite o código atual." };
  }
  const codes = newRecoveryCodes();
  await db.user.update({ where: { id: user.id }, data: { totpEnabledAt: new Date(), recoveryCodes: codes.map(hashRecovery) } });
  await audit(user.id, "ativar_2fa", "User", user.id);
  return { ok: true, message: "Verificação em duas etapas ativada.", codes };
}

async function checkPasswordAndCode(user: { passwordHash: string; totpSecret: string | null }, form: FormData) {
  if (!(await bcrypt.compare(String(form.get("senha") ?? ""), user.passwordHash))) return "Senha incorreta.";
  if (!user.totpSecret || !verifyTotp(openSecret(user.totpSecret), String(form.get("codigo") ?? ""))) return "Código do aplicativo incorreto.";
  return null;
}

export async function disableTwoFactor(_prev: TwoFactorState, form: FormData): Promise<TwoFactorState> {
  const user = await requireUser();
  const err = await checkPasswordAndCode(user, form);
  if (err) return { ok: false, message: err };
  await db.user.update({ where: { id: user.id }, data: { totpSecret: null, totpEnabledAt: null, recoveryCodes: [] } });
  await audit(user.id, "desativar_2fa", "User", user.id);
  revalidatePath("/conta");
  return { ok: true, message: "Verificação em duas etapas desativada." };
}

export async function newRecoveryCodesAction(_prev: TwoFactorState, form: FormData): Promise<TwoFactorState> {
  const user = await requireUser();
  const err = await checkPasswordAndCode(user, form);
  if (err) return { ok: false, message: err };
  const codes = newRecoveryCodes();
  await db.user.update({ where: { id: user.id }, data: { recoveryCodes: codes.map(hashRecovery) } });
  await audit(user.id, "novos_codigos_recuperacao", "User", user.id);
  return { ok: true, message: "Novos códigos gerados. Os antigos não valem mais.", codes };
}

/** Som do aviso de chegada: cada pessoa liga ou desliga o seu. */
export async function setArrivalSound(on: boolean) {
  const user = await requireUser();
  await db.user.update({ where: { id: user.id }, data: { arrivalSound: on } });
  await audit(user.id, "editar", "User", user.id, { somDeChegada: { de: user.arrivalSound, para: on } });
}
