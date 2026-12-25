import { currentUser } from "@/lib/auth";
import { addSegment } from "@/lib/recording/service";
import { reply } from "@/lib/recording/http";

export const maxDuration = 120;
// A Vercel aceita até 4,5 MB por chamada; 3 minutos de voz têm perto de 1 MB
const MAX_BYTES = 4_000_000;

/** Recebe um trecho de áudio, transcreve e descarta. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) return reply({ ok: false, status: 401, message: "Sua sessão no sistema expirou. Entre de novo em outra aba." });
  const q = new URL(req.url).searchParams;
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BYTES) return reply({ ok: false, status: 413, message: "Trecho grande demais." });
  const audio = new Uint8Array(await req.arrayBuffer());
  if (audio.byteLength > MAX_BYTES) return reply({ ok: false, status: 413, message: "Trecho grande demais." });
  return reply(await addSegment(user, (await params).id, Number(q.get("n") ?? NaN), Number(q.get("s") ?? NaN), audio));
}
