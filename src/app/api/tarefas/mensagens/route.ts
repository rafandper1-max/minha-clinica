import { runMessageQueue } from "@/lib/messaging/dispatcher";
import { secretMatches } from "@/lib/messaging/cloud-api";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Chamada a cada minuto pelo cron (Vercel ou serviço "tarefas" do Docker), com "Authorization: Bearer CRON_SECRET". */
export async function GET(req: Request) {
  const given = req.headers.get("authorization")?.replace(/^Bearer /, "");
  if (!secretMatches(given, process.env.CRON_SECRET)) return Response.json({ error: "Não autorizado" }, { status: 401 });
  return Response.json(await runMessageQueue());
}
