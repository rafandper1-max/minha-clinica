import type { ServiceKind } from "@prisma/client";

export const KIND_LABEL: Record<ServiceKind, string> = {
  CONSULTA: "Consulta", AVALIACAO: "Avaliação", SESSAO: "Sessão", EXAME: "Exame", PRODUTO: "Produto", OUTRO: "Outro",
};

/** Tipos que vão para a agenda (produto é só venda). */
export const SCHEDULABLE_KINDS: ServiceKind[] = ["CONSULTA", "AVALIACAO", "SESSAO", "EXAME", "OUTRO"];

/** Adivinha o tipo pelo nome (usado no cadastro inicial e na importação). */
export function guessKind(name: string): ServiceKind {
  const n = name.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
  if (n.startsWith("avalia")) return "AVALIACAO";
  if (n.startsWith("consulta")) return "CONSULTA";
  if (/audiometria|imitanciometria|bera|otoacust|processamento auditivo|^exame/.test(n)) return "EXAME";
  if (/aparelho|pilha|molde|protetor|produto/.test(n)) return "PRODUTO";
  return "SESSAO";
}
