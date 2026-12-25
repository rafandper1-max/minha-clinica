import { currentUser } from "@/lib/auth";
import { discardRecording } from "@/lib/recording/service";
import { reply } from "@/lib/recording/http";

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) return reply({ ok: false, status: 401, message: "Sua sessão no sistema expirou. Entre de novo." });
  return reply(await discardRecording(user, (await params).id));
}
