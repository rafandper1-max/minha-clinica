import { db } from "@/lib/db";

/** Verificação de saúde para o instalador e o monitoramento. */
export async function GET() {
  try {
    await db.$queryRaw`SELECT 1`;
    return Response.json({ ok: true });
  } catch {
    return Response.json({ ok: false }, { status: 503 });
  }
}
