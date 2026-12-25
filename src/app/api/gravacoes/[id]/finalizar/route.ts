import { currentUser } from "@/lib/auth";
import { finishRecording } from "@/lib/recording/service";
import { reply } from "@/lib/recording/http";

export const maxDuration = 300;

/** Encerra a gravação e prepara o rascunho do prontuário. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) return reply({ ok: false, status: 401, message: "Sua sessão no sistema expirou. Entre de novo em outra aba." });
  const body = (await req.json().catch(() => null)) as { count?: unknown } | null;
  return reply(await finishRecording(user, (await params).id, Number(body?.count) || 0));
}
