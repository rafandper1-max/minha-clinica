import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { getGrowthSettings } from "@/lib/settings";
import { PatientForm } from "./form";

export const metadata = { title: "Novo paciente" };

export default async function NovoPaciente() {
  await requireUser("patients:write");
  const [providers, { sources }] = await Promise.all([db.insuranceProvider.findMany({ where: { active: true }, orderBy: { name: "asc" } }), getGrowthSettings()]);
  return (
    <div className="max-w-3xl">
      <h1 className="h1">Novo paciente</h1>
      <PatientForm providers={providers.map((p) => ({ id: p.id, name: p.name }))} sources={sources} />
    </div>
  );
}
