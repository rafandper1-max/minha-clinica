import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { currentUser, patientScope } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { patientSearchWhere } from "@/lib/patient-search";
import { formatPhone } from "@/lib/contacts";
import { fmtDay } from "@/lib/format";

/** Busca rápida (Ctrl+K / "/"): até 8 pacientes que o usuário pode ver, por nome, CPF, telefone ou @instagram. */
export async function GET(req: Request) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Sessão expirada" }, { status: 401 });
  if (!can(user.role, "patients:read")) return NextResponse.json({ patients: [] });
  const q = (new URL(req.url).searchParams.get("q") ?? "").slice(0, 80).trim();
  if (q.length < 2) return NextResponse.json({ patients: [] });
  const found = await db.patient.findMany({
    where: { AND: [patientScope(user), patientSearchWhere(q)] },
    select: {
      id: true, name: true, active: true, birthDate: true,
      contacts: { where: { kind: { in: ["WHATSAPP", "TELEFONE"] } }, select: { value: true }, take: 1 },
    },
    orderBy: [{ active: "desc" }, { name: "asc" }],
    take: 8,
  });
  return NextResponse.json(
    {
      patients: found.map((p) => ({
        id: p.id,
        name: p.name,
        hint: [p.contacts[0] ? formatPhone(p.contacts[0].value) : null, p.birthDate ? `nasc. ${fmtDay(p.birthDate)}` : null, p.active ? null : "inativo"]
          .filter(Boolean).join(" · "),
      })),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
