import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { PatientForm } from "./form";

export default async function NovoPaciente() {
  await requireUser("patients:write");
  const providers = await db.insuranceProvider.findMany({ where: { active: true }, orderBy: { name: "asc" } });
  return (
    <div className="max-w-3xl">
      <h1 className="h1">Novo paciente</h1>
      <PatientForm providers={providers.map((p) => ({ id: p.id, name: p.name }))} />
    </div>
  );
}
