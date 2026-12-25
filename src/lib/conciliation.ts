/** Conciliação: situação de cada atendimento faturado, comparando tabela, faturado, recebido e glosa. Sem acesso ao banco. */
export type ClaimFacts = {
  batchStatus: "ABERTO" | "ENVIADO" | "CANCELADO";
  dueDate: string | null; // AAAA-MM-DD
  billedCents: number;
  paidCents: number;
  glosaCents: number;
  glosaStatus: "IDENTIFICADA" | "EM_RECURSO" | "ACEITA" | null;
};

export const SITUATIONS = {
  NAO_FATURADO: "Não faturado",
  EM_LOTE: "Em lote, não enviado",
  AGUARDANDO: "Aguardando pagamento",
  ATRASADO: "Faturado e não pago (atrasado)",
  PARCIAL: "Pago parcial, possível glosa",
  GLOSA: "Glosa a tratar",
  EM_RECURSO: "Glosa em recurso",
  GLOSA_ACEITA: "Encerrado com glosa",
  PAGO_A_MAIOR: "Pago a maior",
  PAGO: "Pago",
} as const;
export type Situation = keyof typeof SITUATIONS;

/** Situações que pedem alguma ação da clínica. */
export const DIVERGENT: Situation[] = ["NAO_FATURADO", "ATRASADO", "PARCIAL", "GLOSA", "EM_RECURSO", "PAGO_A_MAIOR"];

export type ClaimMoney = {
  situation: Situation;
  /** Ainda pode entrar (faturado − recebido − glosa aceita) */
  pendingCents: number;
  /** Glosa ainda não recebida nem aceita */
  openGlosaCents: number;
  /** Glosa que a clínica aceitou perder */
  lostCents: number;
  /** Glosa que o convênio pagou depois */
  recoveredCents: number;
};

export function claimMoney(c: ClaimFacts, today: string): ClaimMoney {
  if (c.batchStatus === "ABERTO") return { situation: "EM_LOTE", pendingCents: 0, openGlosaCents: 0, lostCents: 0, recoveredCents: 0 };
  const diff = c.billedCents - c.paidCents;
  const unpaidGlosa = Math.max(0, Math.min(c.glosaCents, diff));
  const accepted = c.glosaStatus === "ACEITA";
  const lostCents = accepted ? unpaidGlosa : 0;
  const base = {
    pendingCents: Math.max(0, diff - lostCents),
    openGlosaCents: accepted ? 0 : unpaidGlosa,
    lostCents,
    recoveredCents: c.glosaCents - unpaidGlosa,
  };
  const situation: Situation =
    diff < 0 ? "PAGO_A_MAIOR"
    : diff === 0 ? "PAGO"
    : base.openGlosaCents > 0 ? (c.glosaStatus === "EM_RECURSO" ? "EM_RECURSO" : "GLOSA")
    : base.pendingCents === 0 ? "GLOSA_ACEITA"
    : c.paidCents > 0 || lostCents > 0 ? "PARCIAL"
    : c.dueDate && c.dueDate < today ? "ATRASADO"
    : "AGUARDANDO";
  return { situation, ...base };
}

export const GLOSA_REASONS = [
  "Falta de autorização", "Guia inválida ou incompleta", "Documentação incompleta", "Carteirinha ou elegibilidade",
  "Valor diferente da tabela", "Quantidade acima da autorizada", "Procedimento não coberto ou incompatível",
  "Cobrança em duplicidade", "Fora do prazo", "Outro motivo",
] as const;

export const GLOSA_STATUS_LABEL = { IDENTIFICADA: "A tratar", EM_RECURSO: "Em recurso", ACEITA: "Aceita (perda)" } as const;
