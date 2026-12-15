import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { can } from "@/lib/permissions";
import { getClient } from "@/lib/branding";
import { buildIcs, shortName, type IcsEvent } from "@/lib/ics";

/**
 * Assinatura de calendário (ICS). O link contém um código secreto por usuário, porque o
 * Google Agenda e o iPhone não fazem login. Parâmetros:
 *   ?prof=<id>|todos  qual agenda (profissional só vê a própria)
 *   ?nomes=completo   nome completo do paciente (padrão: só o primeiro nome e iniciais)
 */
export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const clean = token.replace(/\.ics$/, "");
  if (clean.length < 20) return new Response("Não encontrado", { status: 404 });
  const user = await db.user.findUnique({ where: { calendarToken: clean }, include: { professional: true } });
  if (!user || !user.active) return new Response("Link inválido ou desativado", { status: 404 });

  const url = new URL(req.url);
  const seeAll = can(user.role, "patients:read-all");
  const wanted = url.searchParams.get("prof");
  let where: Prisma.AppointmentWhereInput;
  let calName: string;
  const clinic = getClient().nomeCurto;
  if (!seeAll) {
    if (!user.professional) return new Response("Este usuário não tem agenda", { status: 404 });
    where = { professionalId: user.professional.id };
    calName = `${clinic} · ${user.professional.name}`;
  } else if (wanted && wanted !== "todos") {
    const pro = await db.professional.findUnique({ where: { id: wanted } });
    if (!pro) return new Response("Profissional não encontrado", { status: 404 });
    where = { professionalId: pro.id };
    calName = `${clinic} · ${pro.name}`;
  } else if (!wanted && user.professional) {
    where = { professionalId: user.professional.id };
    calName = `${clinic} · ${user.professional.name}`;
  } else {
    where = {};
    calName = `${clinic} · todos os atendimentos`;
  }

  const fullNames = url.searchParams.get("nomes") === "completo";
  const now = Date.now();
  const appts = await db.appointment.findMany({
    where: {
      ...where,
      startsAt: { gte: new Date(now - 30 * 86400_000), lt: new Date(now + 180 * 86400_000) },
      status: { notIn: ["REAGENDADO"] },
    },
    include: { patient: true, professional: true, room: true, service: true },
    orderBy: { startsAt: "asc" },
    take: 5000,
  });
  const showPro = !("professionalId" in where);
  const events: IcsEvent[] = appts.map((a) => {
    const name = fullNames ? a.patient.name : shortName(a.patient.name);
    const prefix = a.status === "FALTOU" ? "[Faltou] " : a.status === "CANCELADO" ? "[Cancelado] " : a.kind === "ENCAIXE" ? "[Encaixe] " : "";
    return {
      uid: `${a.id}@minha-clinica`,
      start: a.startsAt,
      end: a.endsAt,
      summary: `${prefix}${name} · ${a.service.name}${showPro ? ` · ${a.professional.name}` : ""}`,
      location: `${a.room.name} · ${clinic}`,
      description: [`Profissional: ${a.professional.name}`, `Situação: ${a.status.toLowerCase()}`, "Detalhes no sistema da clínica."].join("\n"),
      status: a.status === "CANCELADO" ? "CANCELLED" : a.status === "AGENDADO" ? "TENTATIVE" : "CONFIRMED",
      updatedAt: a.updatedAt,
    };
  });
  return new Response(buildIcs(calName, events), {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": 'inline; filename="agenda.ics"',
      "Cache-Control": "private, max-age=300",
      "X-Robots-Tag": "noindex",
    },
  });
}
