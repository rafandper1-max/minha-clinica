import { requireUser } from "@/lib/auth";
import { ImportWizard } from "./wizard";

export const metadata = { title: "Importar planilha" };

export default async function Importar() {
  await requireUser("data:import");
  return (
    <div className="max-w-5xl space-y-4">
      <div>
        <h1 className="h1 mb-1">Importar dados</h1>
        <p className="text-sm text-gray-600">
          Traga pacientes, o histórico de atendimentos e a agenda futura de uma planilha Excel (ou CSV).
          Nada é gravado antes de você conferir a pré-visualização e confirmar.
        </p>
      </div>
      <ImportWizard />
    </div>
  );
}
