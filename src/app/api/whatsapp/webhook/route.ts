import { cloudConfig, secretMatches, validSignature } from "@/lib/messaging/cloud-api";
import { handleWebhook, type MetaWebhook } from "@/lib/messaging/inbound";

export const dynamic = "force-dynamic";

/** Verificação do endereço, feita pela Meta ao cadastrar o webhook. */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  if (q.get("hub.mode") !== "subscribe" || !secretMatches(q.get("hub.verify_token"), cloudConfig().verifyToken)) return new Response("Não autorizado", { status: 403 });
  return new Response(q.get("hub.challenge") ?? "", { headers: { "Content-Type": "text/plain" } });
}

/** Respostas dos pacientes e situação das mensagens. Em erro, devolve 500 e a Meta tenta de novo. */
export async function POST(req: Request) {
  const raw = await req.text();
  if (!validSignature(raw, req.headers.get("x-hub-signature-256"))) return new Response("Assinatura inválida", { status: 401 });
  let body: MetaWebhook;
  try {
    body = JSON.parse(raw) as MetaWebhook;
  } catch {
    return new Response("Corpo inválido", { status: 400 });
  }
  await handleWebhook(body);
  return Response.json({ ok: true });
}
