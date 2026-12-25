import { runMessageQueue } from "@/lib/messaging/dispatcher";
import { secretMatches } from "@/lib/messaging/cloud-api";
import { purgeOldTranscripts } from "@/lib/recording/service";
import { purgeOldConversations } from "@/lib/assistant/service";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Chamada a cada minuto pelo cron (Vercel ou serviço "tarefas" do Docker), com "Authorization: Bearer CRON_SECRET". */
export async function GET(req: Request) {
  const given = req.headers.get("authorization")?.replace(/^Bearer /, "");
  if (!secretMatches(given, process.env.CRON_SECRET)) return Response.json({ error: "Não autorizado" }, { status: 401 });
  // Prazo máximo das transcrições das sessões; vale mesmo com as mensagens desligadas
  const transcricoesApagadas = await purgeOldTranscripts();
  await purgeOldConversations();
  return Response.json({ ...(await runMessageQueue()), transcricoesApagadas });
}
