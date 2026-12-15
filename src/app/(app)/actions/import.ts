"use server";
import { revalidatePath } from "next/cache";
import { audit } from "@/lib/audit";
import { requireUser } from "@/lib/auth";
import { analyze, commit, type Analysis, type CommitResult } from "@/lib/import/importer";
import { readUpload } from "@/lib/import/workbook";

const MAX_BYTES = 15 * 1024 * 1024;

export type ImportState =
  | null
  | { ok: false; message: string }
  | { ok: true; step: "analise"; fileName: string; analysis: Analysis }
  | { ok: true; step: "concluido"; fileName: string; result: CommitResult };

/** Passo 1 ("analisar") só valida e mostra a prévia; passo 2 ("importar") grava as linhas válidas. */
export async function importAction(_prev: ImportState, form: FormData): Promise<ImportState> {
  const user = await requireUser("data:import");
  const file = form.get("arquivo");
  const step = form.get("passo") === "importar" ? "importar" : "analisar";
  if (!(file instanceof File) || file.size === 0) return { ok: false, message: "Escolha o arquivo da planilha." };
  if (file.size > MAX_BYTES) return { ok: false, message: "Arquivo maior que 15 MB. Divida em arquivos menores." };
  try {
    const read = await readUpload(file.name, Buffer.from(await file.arrayBuffer()));
    if (read.patients.length + read.appointments.length === 0) {
      return { ok: false, message: ["Não encontrei linhas para importar.", ...read.warnings].join(" ") };
    }
    const plans = await analyze(read);
    if (step === "analisar") return { ok: true, step: "analise", fileName: file.name, analysis: plans.analysis };
    const result = await commit(plans);
    await audit(user.id, "importar", "Import", null, {
      arquivo: file.name,
      pacientesCriados: result.patientsCreated,
      pacientesExistentes: result.patientsExisting,
      atendimentosCriados: result.appointmentsCreated,
      atendimentosJaExistentes: result.appointmentsSkipped,
      linhasComErro: result.issues.length,
    });
    revalidatePath("/pacientes");
    revalidatePath("/agenda");
    return { ok: true, step: "concluido", fileName: file.name, result };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : "Falha ao ler o arquivo." };
  }
}
