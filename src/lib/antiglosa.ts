import { addDays } from "./format";

/**
 * Antiglosa: conferência de um atendimento ANTES de faturar para o convênio, com as regras do contrato
 * (Configurações → Convênios) e da tabela de preços. Sem acesso ao banco: recebe os dados e devolve as pendências.
 *
 * - vermelho: impede o faturamento; precisa corrigir o dado.
 * - amarelo: exige que uma pessoa confira; depois de conferido (com motivo) não segura mais.
 * O prazo vencido é vermelho, mas o proprietário pode liberar (ex.: convênio aceitou receber fora do prazo).
 */
export type Light = "verde" | "amarelo" | "vermelho";

export type Issue = {
  /** Identifica a pendência e o dado que a causou: se o dado mudar, a conferência anterior deixa de valer */
  code: string;
  /** aviso = só informa, não muda o sinal */
  level: "aviso" | "amarelo" | "vermelho";
  message: string;
  /** Conferida por uma pessoa: não segura mais o faturamento */
  reviewed: boolean;
};

export type Contract = {
  requiresGuide: boolean;
  requiresAuthorization: boolean;
  requiresCard: boolean;
  authorizationValidityDays: number | null;
  billingDeadlineDays: number | null;
  requiredDocuments: string[];
};

export type CheckInput = {
  today: string; // AAAA-MM-DD
  date: string; // dia do atendimento
  billedCents: number;
  serviceId: string;
  contract: Contract | null;
  /** Linha ativa da tabela do convênio para o serviço */
  price: { priceCents: number; requiresAuthorization: boolean | null; maxSessions: number | null } | null;
  procedureCode: string | null;
  /** Carteirinha do paciente neste convênio */
  card: { number: string; validUntil: string | null } | null;
  guideNumber: string | null;
  authorization: {
    number: string | null;
    from: string | null;
    until: string | null;
    /** Serviço autorizado (null = não se sabe) */
    serviceId: string | null;
    serviceName?: string | null;
    sessions: number | null;
    canceled: boolean;
    /** Este atendimento é a sessão nº N desta autorização */
    position: number;
  };
  documents: string[];
  sameDayDuplicate: boolean;
  paidByPatientCents: number;
  reviewedCodes: string[];
};

const br = (d: string) => d.split("-").reverse().join("/");
const money = (c: number) => (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** Pendência vermelha que só o proprietário pode liberar. */
export const DEADLINE_CODE = "PRAZO_VENCIDO";

export function checkBilling(i: CheckInput): Issue[] {
  const out: Issue[] = [];
  const red = (code: string, message: string) => out.push({ code, level: "vermelho", message, reviewed: code === DEADLINE_CODE && i.reviewedCodes.includes(code) });
  const yellow = (code: string, message: string) => out.push({ code, level: "amarelo", message, reviewed: i.reviewedCodes.includes(code) });
  const c = i.contract;
  const a = i.authorization;

  if (!c) yellow("SEM_CONTRATO", "As regras do contrato deste convênio não foram cadastradas");

  // Valor e procedimento
  if (!i.price) red("SEM_TABELA", "Serviço sem preço na tabela do convênio");
  else if (i.billedCents !== i.price.priceCents) yellow(`VALOR:${i.billedCents}:${i.price.priceCents}`, `Valor a faturar (${money(i.billedCents)}) diferente da tabela (${money(i.price.priceCents)})`);
  if (i.billedCents <= 0) red("VALOR_ZERO", "Valor a faturar está zerado");
  if (!i.procedureCode) yellow("SEM_CODIGO", "Serviço sem código de procedimento: preencha uma vez na Tabela de preços");

  // Carteirinha
  if (c?.requiresCard) {
    if (!i.card?.number) red("SEM_CARTEIRINHA", "Paciente sem carteirinha deste convênio na ficha");
    else if (i.card.validUntil && i.card.validUntil < i.date) red("CARTEIRINHA_VENCIDA", `Carteirinha vencida em ${br(i.card.validUntil)}, antes do atendimento`);
  }

  // Guia
  if (c?.requiresGuide && !i.guideNumber) red("SEM_GUIA", "Falta o número da guia");

  // Autorização
  const needsAuth = i.price?.requiresAuthorization ?? c?.requiresAuthorization ?? false;
  const until = a.until ?? (a.from && c?.authorizationValidityDays ? addDays(a.from, c.authorizationValidityDays) : null);
  if (needsAuth && !a.number) red("SEM_AUTORIZACAO", "Falta a autorização (senha) do convênio");
  if (a.number) {
    if (a.canceled) red("AUTORIZACAO_CANCELADA", "A autorização foi cancelada");
    if (a.from && i.date < a.from) red("AUTORIZACAO_FUTURA", `Atendimento antes do início da autorização (${br(a.from)})`);
    if (until && i.date > until) red("AUTORIZACAO_VENCIDA", `Autorização vencida em ${br(until)}, antes do atendimento`);
    if (needsAuth && !until) yellow(`SEM_VALIDADE:${a.number}`, "Validade da autorização não informada");
    if (a.serviceId && a.serviceId !== i.serviceId) red("PROCEDIMENTO_DIFERENTE", `Procedimento realizado é diferente do autorizado${a.serviceName ? ` (${a.serviceName})` : ""}`);
    const limits = [a.sessions, i.price?.maxSessions ?? null].filter((x): x is number => x != null);
    const max = limits.length ? Math.min(...limits) : null;
    if (max != null && a.position > max) red("SESSOES_EXCEDIDAS", `Sessão ${a.position} de uma autorização com limite de ${max}`);
    if (needsAuth && a.sessions == null) yellow(`SEM_QUANTIDADE:${a.number}`, "Quantidade de sessões autorizadas não informada");
  }

  // Documentos
  const missing = (c?.requiredDocuments ?? []).filter((d) => !i.documents.includes(d));
  if (missing.length) red("DOCUMENTOS", `Falta documento: ${missing.join(", ")}`);

  // Prazo para faturar
  if (c?.billingDeadlineDays) {
    const limit = addDays(i.date, c.billingDeadlineDays);
    if (i.today > limit) red(DEADLINE_CODE, `Prazo para faturar terminou em ${br(limit)}`);
    else if (addDays(i.today, 7) >= limit) out.push({ code: "PRAZO_PROXIMO", level: "aviso", message: `Fature logo: o prazo termina em ${br(limit)}`, reviewed: true });
  }

  if (i.sameDayDuplicate) yellow("DUPLICADO", "Mesmo paciente e serviço mais de uma vez no mesmo dia");
  if (i.paidByPatientCents > 0) yellow(`PAGO_PACIENTE:${i.paidByPatientCents}`, `O paciente já pagou ${money(i.paidByPatientCents)} por este atendimento no caixa`);
  return out;
}

export function lightOf(issues: Issue[]): Light {
  const open = issues.filter((i) => !i.reviewed && i.level !== "aviso");
  if (open.some((i) => i.level === "vermelho")) return "vermelho";
  return open.length ? "amarelo" : "verde";
}

export const BILLING_LIGHT_LABEL: Record<Light, string> = {
  verde: "Pronto para faturar",
  amarelo: "Conferir",
  vermelho: "Impedido",
};
