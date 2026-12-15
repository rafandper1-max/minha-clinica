import { db } from "@/lib/db";
import { currentUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { getClient } from "@/lib/branding";
import { buildTemplate } from "@/lib/import/workbook";

/** Planilha modelo (.xlsx) já com as listas de profissionais, serviços, salas e convênios da clínica. */
export async function GET() {
  const user = await currentUser();
  if (!user || !can(user.role, "data:import")) return new Response("Acesso negado", { status: 403 });
  const [professionals, services, rooms, insurances] = await Promise.all([
    db.professional.findMany({ where: { active: true }, orderBy: { name: "asc" } }),
    db.service.findMany({ where: { active: true }, orderBy: { name: "asc" } }),
    db.room.findMany({ where: { active: true }, orderBy: { name: "asc" } }),
    db.insuranceProvider.findMany({ where: { active: true }, orderBy: { name: "asc" } }),
  ]);
  const buf = await buildTemplate({
    clinic: getClient().nomeCurto,
    professionals: professionals.map((p) => p.name),
    services: services.map((s) => s.name),
    rooms: rooms.map((r) => r.name),
    insurances: insurances.map((i) => i.name),
  });
  return new Response(new Uint8Array(buf), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": 'attachment; filename="modelo-importacao-minha-clinica.xlsx"',
      "Cache-Control": "no-store",
    },
  });
}
