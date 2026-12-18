import "server-only";
import crypto from "node:crypto";
import { headers } from "next/headers";

/**
 * Link de confirmação que vai no lembrete do WhatsApp: /c/<id do atendimento>.<assinatura>.
 * A assinatura (HMAC com o SESSION_SECRET) impede adivinhar o link de outro paciente;
 * não precisa guardar nada no banco. Trocar o SESSION_SECRET invalida os links antigos.
 */
type LinkPurpose = "confirmacao" | "avaliacao";

function sign(id: string, purpose: LinkPurpose = "confirmacao"): string {
  const secret = process.env.SESSION_SECRET ?? "";
  return crypto.createHmac("sha256", `${purpose}:${secret}`).update(id).digest("base64url").slice(0, 16);
}

function read(token: string, purpose: LinkPurpose): string | null {
  let raw: string;
  try {
    raw = decodeURIComponent(token);
  } catch {
    return null;
  }
  const [id, sig] = raw.split(".");
  if (!id || !sig || !/^[a-z0-9]{10,40}$/i.test(id)) return null;
  const expected = sign(id, purpose);
  if (sig.length !== expected.length) return null;
  return crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected)) ? id : null;
}

export function confirmToken(appointmentId: string): string {
  return `${appointmentId}.${sign(appointmentId)}`;
}

/** Devolve o id do atendimento se o código for válido. */
export function readConfirmToken(token: string): string | null {
  return read(token, "confirmacao");
}

/**
 * Link da pesquisa de satisfação (/a/<código>): assinatura separada da confirmação,
 * para que um link não sirva no lugar do outro.
 */
export function surveyToken(appointmentId: string): string {
  return `${appointmentId}.${sign(appointmentId, "avaliacao")}`;
}

export function readSurveyToken(token: string): string | null {
  return read(token, "avaliacao");
}

/**
 * Endereço público do sistema, para montar links que saem da clínica (WhatsApp).
 * Usa APP_URL quando definido; senão, o endereço pelo qual a pessoa está acessando.
 */
export async function publicBaseUrl(): Promise<string> {
  const fixed = process.env.APP_URL?.replace(/\/+$/, "");
  if (fixed) return fixed;
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

export async function confirmLinkBuilder(): Promise<(appointmentId: string) => string> {
  const base = await publicBaseUrl();
  return (id) => `${base}/c/${confirmToken(id)}`;
}

export async function surveyLinkBuilder(): Promise<(appointmentId: string) => string> {
  const base = await publicBaseUrl();
  return (id) => `${base}/a/${surveyToken(id)}`;
}
