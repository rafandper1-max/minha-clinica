import type { ClinicalNoteKind, Council, Prisma } from "@prisma/client";

/**
 * Prontuário (histórico clínico e diagnóstico por paciente).
 *
 * Regras de acesso (iguais para tela, ações e testes):
 * - Só lê e escreve quem tem cadastro de PROFISSIONAL ativo ligado ao usuário. Recepção, financeiro,
 *   auditoria e um proprietário sem cadastro de profissional não veem conteúdo clínico.
 * - O profissional só abre o prontuário de pacientes que ele pode ver (vinculados a ele pela agenda).
 * - Rascunho: só o autor vê e edita. Assinado: imutável (trigger no banco); correção por adendo.
 * - Registro de psicologia (conselho CRP) é sigiloso: só outro psicólogo lê (Código de Ética do CFP).
 *   Os demais registros são compartilhados com a equipe que atende o paciente.
 */

export const KIND_LABEL: Record<ClinicalNoteKind, string> = {
  EVOLUCAO: "Evolução",
  AVALIACAO: "Avaliação",
  ANAMNESE: "Anamnese",
  DEVOLUTIVA: "Devolutiva",
  ALTA: "Alta",
};

export type ClinicalViewer = { professionalId: string; council: Council };

type MaybePro = { professional?: { id: string; council: Council; active: boolean } | null };

/** Quem pode usar o prontuário: usuário com cadastro de profissional ativo. */
export function clinicalViewer(user: MaybePro): ClinicalViewer | null {
  const p = user.professional;
  if (!p || !p.active) return null;
  return { professionalId: p.id, council: p.council };
}

/** Registros de psicologia são sigilosos. */
export function isConfidential(council: Council): boolean {
  return council === "CRP";
}

type NoteAccess = { professionalId: string; confidential: boolean; signedAt: Date | null };

export function canSeeNote(viewer: ClinicalViewer | null, note: NoteAccess): boolean {
  if (!viewer) return false;
  if (note.professionalId === viewer.professionalId) return true;
  if (!note.signedAt) return false;
  return !note.confidential || viewer.council === "CRP";
}

/** Mesmo filtro de canSeeNote, para consultas no banco. */
export function noteWhere(viewer: ClinicalViewer | null): Prisma.ClinicalNoteWhereInput {
  if (!viewer) return { id: "__nenhum__" };
  const shared: Prisma.ClinicalNoteWhereInput[] = [{ signedAt: { not: null }, confidential: false }];
  if (viewer.council === "CRP") shared.push({ signedAt: { not: null }, confidential: true });
  return { OR: [{ professionalId: viewer.professionalId }, ...shared] };
}

/** Só o autor edita, e só enquanto for rascunho. */
export function canEditNote(viewer: ClinicalViewer | null, note: NoteAccess): boolean {
  return !!viewer && note.professionalId === viewer.professionalId && !note.signedAt;
}

/** Adendo: o autor, depois de assinado. */
export function canAddendum(viewer: ClinicalViewer | null, note: NoteAccess): boolean {
  return !!viewer && note.professionalId === viewer.professionalId && !!note.signedAt;
}

type DiagNote = { professionalId: string; date: Date; createdAt: Date; diagnosis: string | null; cid: string | null; signedAt: Date | null };

/**
 * Diagnóstico atual por profissional: o diagnóstico do registro assinado mais recente que tem diagnóstico.
 * Recebe só registros que o usuário pode ver.
 */
export function currentDiagnoses<T extends DiagNote>(notes: T[]): T[] {
  const latest = new Map<string, T>();
  for (const n of notes) {
    if (!n.signedAt || !(n.diagnosis?.trim() || n.cid?.trim())) continue;
    const cur = latest.get(n.professionalId);
    if (!cur || n.date > cur.date || (n.date.getTime() === cur.date.getTime() && n.createdAt > cur.createdAt)) latest.set(n.professionalId, n);
  }
  return [...latest.values()].sort((a, b) => b.date.getTime() - a.date.getTime());
}

/** CID-10/CID-11: letras, números e ponto, em maiúsculas (ex.: F80.1, H90.3). Vazio vira null. */
export function normalizeCid(raw: string | null | undefined): string | null {
  const v = (raw ?? "").toUpperCase().replace(/\s+/g, " ").trim();
  return v ? v.slice(0, 40) : null;
}

/** Atendimentos que pedem evolução: realizados ou em andamento. */
export function needsNote(a: { status: string; startedAt: Date | null }): boolean {
  return a.status === "REALIZADO" || (!!a.startedAt && a.status !== "CANCELADO" && a.status !== "FALTOU" && a.status !== "REAGENDADO");
}
