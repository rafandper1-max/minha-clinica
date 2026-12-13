"use server";
import bcrypt from "bcryptjs";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import {
  PENDING_2FA_COOKIE, PENDING_2FA_MAX_AGE_S, SESSION_COOKIE, SESSION_MAX_AGE_S, signPending2fa, signSession, verifyPending2fa,
} from "@/lib/session";
import { hashRecovery, openSecret, verifyTotp } from "@/lib/totp";

const cookieOpts = (maxAge: number) => ({
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.COOKIE_SECURE === "1" || process.env.VERCEL === "1",
  maxAge,
  path: "/",
});

async function startSession(user: { id: string; mustChangePassword: boolean }) {
  const jar = await cookies();
  jar.delete(PENDING_2FA_COOKIE);
  jar.set(SESSION_COOKIE, await signSession(user.id), cookieOpts(SESSION_MAX_AGE_S));
  await audit(user.id, "login", "User", user.id);
  redirect(user.mustChangePassword ? "/conta?provisoria=1" : "/");
}

export async function login(_prev: string | null, form: FormData): Promise<string | null> {
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const password = String(form.get("senha") ?? "");
  const user = await db.user.findUnique({ where: { email } });
  if (!user || !user.active || !(await bcrypt.compare(password, user.passwordHash))) {
    await audit(null, "login_falhou", "User", null, { email });
    return "E-mail ou senha incorretos.";
  }
  if (user.totpEnabledAt && user.totpSecret) {
    (await cookies()).set(PENDING_2FA_COOKIE, await signPending2fa(user.id), cookieOpts(PENDING_2FA_MAX_AGE_S));
    redirect("/login/verificacao");
  }
  await startSession(user);
  return null;
}

const MAX_TRIES = 5;

/** Segunda etapa: código do app autenticador ou um código de recuperação. */
export async function verifySecondFactor(_prev: string | null, form: FormData): Promise<string | null> {
  const jar = await cookies();
  const userId = await verifyPending2fa(jar.get(PENDING_2FA_COOKIE)?.value);
  if (!userId) redirect("/login?expirou=1");
  const user = await db.user.findUnique({ where: { id: userId } });
  if (!user || !user.active || !user.totpSecret || !user.totpEnabledAt) redirect("/login");

  const recent = await db.auditLog.count({
    where: { userId, action: "2fa_falhou", at: { gte: new Date(Date.now() - 15 * 60_000) } },
  });
  if (recent >= MAX_TRIES) return "Muitas tentativas erradas. Aguarde 15 minutos e tente de novo.";

  const code = String(form.get("codigo") ?? "").trim();
  if (verifyTotp(openSecret(user.totpSecret), code)) {
    await startSession(user);
    return null;
  }
  // Código de recuperação: vale uma vez só
  const h = hashRecovery(code);
  if (code.replace(/\W/g, "").length === 8 && user.recoveryCodes.includes(h)) {
    await db.user.update({ where: { id: user.id }, data: { recoveryCodes: user.recoveryCodes.filter((c) => c !== h) } });
    await audit(user.id, "2fa_recuperacao", "User", user.id, { restantes: user.recoveryCodes.length - 1 });
    await startSession(user);
    return null;
  }
  await audit(user.id, "2fa_falhou", "User", user.id);
  return `Código incorreto. Restam ${MAX_TRIES - recent - 1} tentativa(s).`;
}

export async function logout() {
  (await cookies()).delete(SESSION_COOKIE);
  redirect("/login");
}
