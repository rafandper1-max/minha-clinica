import { SignJWT, jwtVerify } from "jose";

export const SESSION_COOKIE = "mc_session";
const MAX_AGE_S = 60 * 60 * 10; // 10 horas (um turno de trabalho)

function key() {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) throw new Error("SESSION_SECRET ausente ou curto (mínimo 32 caracteres)");
  return new TextEncoder().encode(secret);
}

export async function signSession(userId: string): Promise<string> {
  return new SignJWT({ sub: userId })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${MAX_AGE_S}s`)
    .sign(key());
}

export async function verifySession(token: string | undefined): Promise<string | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key());
    if (payload.etapa) return null; // token da etapa do código não vale como sessão
    return typeof payload.sub === "string" ? payload.sub : null;
  } catch {
    return null;
  }
}

export const SESSION_MAX_AGE_S = MAX_AGE_S;

/* Etapa intermediária do login com verificação em duas etapas: senha certa, falta o código. */
export const PENDING_2FA_COOKIE = "mc_2fa";
export const PENDING_2FA_MAX_AGE_S = 5 * 60;

export async function signPending2fa(userId: string): Promise<string> {
  return new SignJWT({ sub: userId, etapa: "2fa" })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${PENDING_2FA_MAX_AGE_S}s`)
    .sign(key());
}

export async function verifyPending2fa(token: string | undefined): Promise<string | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key());
    return payload.etapa === "2fa" && typeof payload.sub === "string" ? payload.sub : null;
  } catch {
    return null;
  }
}
