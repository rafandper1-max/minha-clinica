import "server-only";
import crypto from "node:crypto";
import { META_TEMPLATES, type Outgoing } from "./policy";

/** Cliente mínimo da WhatsApp Cloud API (Meta direto, sem intermediário). Segredos só por variável de ambiente. */

export function cloudConfig() {
  const env = process.env;
  return {
    token: env.WHATSAPP_TOKEN || null,
    phoneId: env.WHATSAPP_PHONE_ID || null,
    appSecret: env.WHATSAPP_APP_SECRET || null,
    verifyToken: env.WHATSAPP_VERIFY_TOKEN || null,
    version: env.WHATSAPP_API_VERSION || "v26.0",
  };
}

/** Variáveis que faltam para ligar o envio de verdade. */
export function missingConfig(): string[] {
  const c = cloudConfig();
  return [
    ...(c.token ? [] : ["WHATSAPP_TOKEN"]),
    ...(c.phoneId ? [] : ["WHATSAPP_PHONE_ID"]),
    ...(c.appSecret ? [] : ["WHATSAPP_APP_SECRET"]),
    ...(c.verifyToken ? [] : ["WHATSAPP_VERIFY_TOKEN"]),
    ...(process.env.CRON_SECRET ? [] : ["CRON_SECRET"]),
  ];
}

export type SendResult = { ok: true; id: string } | { ok: false; error: string; retry: boolean };

async function post(body: object): Promise<SendResult> {
  const c = cloudConfig();
  if (!c.token || !c.phoneId) return { ok: false, error: "Faltam as credenciais da Meta", retry: false };
  let res: Response;
  try {
    res = await fetch(`https://graph.facebook.com/${c.version}/${c.phoneId}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${c.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", recipient_type: "individual", ...body }),
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    // Sem resposta não dá para saber se saiu: não repetir, para o paciente não receber em dobro
    return { ok: false, error: "Sem resposta da Meta; envio incerto", retry: false };
  }
  const data = (await res.json().catch(() => null)) as { messages?: { id: string }[]; error?: { message?: string; code?: number } } | null;
  const id = data?.messages?.[0]?.id;
  if (res.ok && id) return { ok: true, id };
  const error = data?.error?.message ? `${data.error.message} (código ${data.error.code ?? res.status})` : `Meta respondeu ${res.status}`;
  return { ok: false, error: error.slice(0, 500), retry: res.status === 429 || res.status >= 500 };
}

/** Mensagem iniciada pela clínica: só por modelo aprovado. O código assinado volta quando o paciente toca no botão. */
export function sendTemplate(to: string, o: Outgoing, token: string): Promise<SendResult> {
  const t = META_TEMPLATES[o.template];
  return post({
    to,
    type: "template",
    template: {
      name: o.template,
      language: { code: "pt_BR" },
      components: [
        { type: "body", parameters: o.params.map((text) => ({ type: "text", text })) },
        ...t.buttons.map((b, i) => ({
          type: "button", sub_type: "quick_reply", index: String(i), parameters: [{ type: "payload", payload: `${b.action}:${token}` }],
        })),
      ],
    },
  });
}

/** Texto livre: a Meta só aceita até 24h depois da última mensagem do paciente. */
export function sendText(to: string, body: string): Promise<SendResult> {
  return post({ to, type: "text", text: { body } });
}

const sameText = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

/** Confere que o aviso veio mesmo da Meta (HMAC-SHA256 do corpo com o segredo do aplicativo). */
export function validSignature(raw: string, header: string | null, secret = cloudConfig().appSecret): boolean {
  if (!secret || !header) return false;
  return sameText(header, `sha256=${crypto.createHmac("sha256", secret).update(raw).digest("hex")}`);
}

export function secretMatches(given: string | null | undefined, expected: string | null | undefined): boolean {
  return !!given && !!expected && sameText(given, expected);
}
