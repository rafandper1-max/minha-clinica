import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, verifySession } from "@/lib/session";

export async function middleware(req: NextRequest) {
  const ok = await verifySession(req.cookies.get(SESSION_COOKIE)?.value);
  if (!ok) return NextResponse.redirect(new URL("/login", req.url));
  return NextResponse.next();
}

export const config = {
  // Públicos: login, saúde, arquivos do app instalável (manifesto, ícones, service worker,
  // página sem conexão) e a assinatura de calendário (protegida pelo código secreto no link),
  // o link de confirmação (/c/) e o da pesquisa de satisfação (/a/), ambos assinados,
  // as tarefas agendadas (/api/tarefas/, com CRON_SECRET) e os avisos da Meta (/api/whatsapp/, com assinatura)
  matcher: ["/((?!login|api/saude|_next|favicon.ico|logo|manifest.webmanifest|sw.js|pwa-icon|offline|calendario/|c/|a/|api/tarefas/|api/whatsapp/).*)"],
};
