import type { ClinicalNoteKind, Council, Prisma } from "@prisma/client";

/**
 * Prontuário (histórico clínico e diagnóstico por paciente).
 *
 * Regras de acesso (iguais para tela, ações e testes):
 * - Escreve quem tem cadastro de PROFISSIONAL ativo ligado ao usuário. Recepção, financeiro,
 *   administrador e auditoria não veem conteúdo clínico.
 * - O profissional só abre o prontuário de pacientes que ele pode ver (vinculados a ele pela agenda).
 * - Rascunho: só o autor vê e edita. Assinado: imutável (trigger no banco); correção por adendo.
 * - Registro de psicologia (conselho CRP) é sigiloso: só psicólogos leem (Código de Ética do CFP).
 *   Os demais registros são compartilhados com a equipe que atende o paciente.
 * - O PROPRIETÁRIO lê todos os registros assinados de todos os atendimentos (pedido do Rafa, 2026-12-21);
 *   só escreve se o usuário dele estiver ligado a um cadastro de profissional.
 * - DIAGNÓSTICOS (diagnóstico + CID) e EXAMES assinados ficam disponíveis para todos os profissionais que
 *   atendem o paciente, inclusive os da psicologia (pedido do Rafa, 2026-12-21). O sigilo da psicologia
 *   cobre só o texto das anotações da sessão e a conduta.
 */

export const KIND_LABEL: Record<ClinicalNoteKind, string> = {
  EVOLUCAO: "Evolução",
  AVALIACAO: "Avaliação",
  ANAMNESE: "Anamnese",
  DEVOLUTIVA: "Devolutiva",
  ALTA: "Alta",
};

export type ClinicalViewer = {
  // Profissional ligado ao usuário (null = proprietário sem cadastro de profissional: só leitura)
  professionalId: string | null;
  council: Council | null;
  // Proprietário: lê todos os registros assinados da clínica, inclusive os sigilosos
  readAll: boolean;
};

type MaybePro = { role?: string; professional?: { id: string; council: Council; active: boolean } | null };

/** Quem pode usar o prontuário: profissional ativo (lê e escreve) ou proprietário (lê tudo). */
export function clinicalViewer(user: MaybePro): ClinicalViewer | null {
  const p = user.professional?.active ? user.professional : null;
  const readAll = user.role === "PROPRIETARIO";
  if (!p && !readAll) return null;
  return { professionalId: p?.id ?? null, council: p?.council ?? null, readAll };
}

/** Pode escrever no prontuário (precisa ser profissional). */
export function canWriteClinical(viewer: ClinicalViewer | null): viewer is ClinicalViewer & { professionalId: string; council: Council } {
  return !!viewer?.professionalId;
}

/** Registros de psicologia são sigilosos. */
export function isConfidential(council: Council): boolean {
  return council === "CRP";
}

type NoteAccess = { professionalId: string | null; confidential: boolean; signedAt: Date | null };

const isOwn = (viewer: ClinicalViewer, note: NoteAccess) => !!viewer.professionalId && note.professionalId === viewer.professionalId;

export function canSeeNote(viewer: ClinicalViewer | null, note: NoteAccess): boolean {
  if (!viewer) return false;
  if (isOwn(viewer, note)) return true;
  if (!note.signedAt) return false;
  return viewer.readAll || !note.confidential || viewer.council === "CRP";
}

/** Mesmo filtro de canSeeNote, para consultas no banco (registros e exames). */
export function noteWhere(viewer: ClinicalViewer | null): Prisma.ClinicalNoteWhereInput & Prisma.ExamWhereInput {
  if (!viewer) return { id: "__nenhum__" };
  const or: (Prisma.ClinicalNoteWhereInput & Prisma.ExamWhereInput)[] = [];
  if (viewer.professionalId) or.push({ professionalId: viewer.professionalId });
  if (viewer.readAll || viewer.council === "CRP") or.push({ signedAt: { not: null } });
  else or.push({ signedAt: { not: null }, confidential: false });
  return { OR: or };
}

/** Diagnósticos e exames: os próprios (inclusive rascunho) e todos os assinados, sem sigilo. */
export function canSeeDiagnosis(viewer: ClinicalViewer | null, note: NoteAccess): boolean {
  if (!viewer) return false;
  return isOwn(viewer, note) || !!note.signedAt;
}

/** Mesmo filtro de canSeeDiagnosis, para consultas (diagnósticos e exames). */
export function sharedWhere(viewer: ClinicalViewer | null): Prisma.ClinicalNoteWhereInput & Prisma.ExamWhereInput {
  if (!viewer) return { id: "__nenhum__" };
  const or: (Prisma.ClinicalNoteWhereInput & Prisma.ExamWhereInput)[] = [{ signedAt: { not: null } }];
  if (viewer.professionalId) or.push({ professionalId: viewer.professionalId });
  return { OR: or };
}

/** Só o autor edita, e só enquanto for rascunho. */
export function canEditNote(viewer: ClinicalViewer | null, note: NoteAccess): boolean {
  return !!viewer && isOwn(viewer, note) && !note.signedAt;
}

/** Adendo: o autor, depois de assinado. */
export function canAddendum(viewer: ClinicalViewer | null, note: NoteAccess): boolean {
  return !!viewer && isOwn(viewer, note) && !!note.signedAt;
}

/** Tipos de exame sugeridos (o campo aceita qualquer texto). */
export const EXAM_TYPES = [
  "Audiometria tonal e vocal",
  "Imitanciometria",
  "BERA / PEATE",
  "Emissões otoacústicas",
  "Processamento auditivo central",
  "Avaliação de linguagem",
  "Avaliação de voz",
  "Avaliação neuropsicológica",
  "Teste psicológico",
  "Laudo externo",
];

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
