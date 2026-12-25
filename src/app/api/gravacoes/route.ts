import { currentUser } from "@/lib/auth";
import { startRecording } from "@/lib/recording/service";
import { reply } from "@/lib/recording/http";

/** Começa ou retoma a gravação de um atendimento. */
export async function POST(req: Request) {
  const user = await currentUser();
  if (!user) return reply({ ok: false, status: 401, message: "Sua sessão no sistema expirou. Entre de novo." });
  const body = (await req.json().catch(() => null)) as { appointmentId?: unknown } | null;
  return reply(await startRecording(user, String(body?.appointmentId ?? "")));
}
