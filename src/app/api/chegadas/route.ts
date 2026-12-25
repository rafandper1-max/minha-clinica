import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";
import { waitingFor } from "@/lib/arrivals";

/** Pacientes do profissional logado que chegaram e ainda aguardam (consultado pelo aviso de chegada). */
export async function GET() {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Sessão expirada" }, { status: 401 });
  const waiting = user.professional?.active ? await waitingFor(user.professional.id) : [];
  return NextResponse.json({ waiting }, { headers: { "Cache-Control": "no-store" } });
}
