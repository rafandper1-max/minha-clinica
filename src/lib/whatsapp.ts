/**
 * Mensagens de WhatsApp por link (wa.me): o sistema monta o texto e abre o WhatsApp
 * do próprio usuário (celular ou WhatsApp Web) com a mensagem pronta. Quem envia é a pessoa;
 * nada é disparado automaticamente e não é preciso API paga.
 */

export const DEFAULT_TEMPLATES = [
  {
    key: "confirmacao",
    name: "Confirmação de atendimento",
    body: "Olá, {primeiro_nome}! Aqui é do {clinica}. Seu atendimento de {servico} com {profissional} está marcado para {dia_semana}, {data}, às {hora}. Confirme sua presença ou peça para remarcar por este link: {link_confirmacao} Obrigado!",
  },
  {
    key: "lembrete",
    name: "Lembrete (véspera)",
    body: "Olá, {primeiro_nome}! Passando para lembrar do seu atendimento de {dia_semana}, {data}, às {hora}, com {profissional} ({servico}). Confirme ou peça para remarcar com um toque: {link_confirmacao} {clinica}",
  },
  {
    key: "encaixe",
    name: "Oferta de encaixe",
    body: "Olá, {primeiro_nome}! Aqui é do {clinica}. Abriu um horário {dia_semana}, {data}, às {hora}, com {profissional}. Gostaria de aproveitar? Responda SIM para reservarmos.",
  },
  {
    key: "falta",
    name: "Depois de uma falta",
    body: "Olá, {primeiro_nome}! Sentimos sua falta no atendimento de {data} às {hora} com {profissional}. Quer remarcar? Temos horários disponíveis. {clinica}",
  },
  {
    key: "renovacao",
    name: "Pacote terminando",
    body: "Olá, {primeiro_nome}! Aqui é do {clinica}. Seu pacote de {servico} com {profissional} está terminando ({saldo}). Quer que já deixemos o próximo pacote reservado para manter os seus horários?",
  },
  {
    key: "pos_avaliacao",
    name: "Depois da avaliação",
    body: "Olá, {primeiro_nome}! Aqui é do {clinica}. Como você está desde a avaliação com {profissional}? Se quiser, já reservamos os horários para começar o acompanhamento. Temos vagas nesta semana.",
  },
  {
    key: "retorno",
    name: "Sentimos sua falta (retorno)",
    body: "Olá, {primeiro_nome}! Aqui é do {clinica}. Faz um tempo desde o seu último atendimento com {profissional}. Que tal agendar um retorno para acompanharmos sua evolução? Responda esta mensagem e encontramos o melhor horário.",
  },
  {
    key: "aniversario",
    name: "Feliz aniversário",
    body: "Olá, {primeiro_nome}! Toda a equipe do {clinica} deseja um feliz aniversário! Muita saúde e alegria neste novo ano. 🎉",
  },
  {
    key: "pesquisa",
    name: "Pesquisa de satisfação",
    body: "Olá, {primeiro_nome}! Obrigado por escolher o {clinica}. Em 10 segundos, como foi seu atendimento com {profissional}? Sua opinião nos ajuda muito: {link_avaliacao}",
  },
];

/** Textos antigos dos modelos padrão: a migração troca só quem não personalizou. */
export const OLD_DEFAULT_BODIES = {
  confirmacao: "Olá, {primeiro_nome}! Aqui é do {clinica}. Seu atendimento de {servico} com {profissional} está marcado para {dia_semana}, {data}, às {hora}. Pode confirmar sua presença respondendo SIM? Obrigado!",
  lembrete: "Olá, {primeiro_nome}! Passando para lembrar do seu atendimento de {dia_semana}, {data}, às {hora}, com {profissional} ({servico}). Se precisar remarcar, é só responder esta mensagem. {clinica}",
};

export const PLACEHOLDERS: [string, string][] = [
  ["{paciente}", "nome completo do paciente"],
  ["{primeiro_nome}", "primeiro nome do paciente"],
  ["{responsavel}", "nome do responsável (ou do paciente, se não houver)"],
  ["{data}", "data do atendimento (dd/mm)"],
  ["{dia_semana}", "dia da semana (segunda-feira…)"],
  ["{hora}", "horário"],
  ["{profissional}", "nome do profissional"],
  ["{servico}", "serviço"],
  ["{sala}", "sala"],
  ["{clinica}", "nome da clínica"],
  ["{link_confirmacao}", "link para o paciente confirmar ou pedir remarcação com um toque"],
  ["{saldo}", "saldo do pacote (ex.: 1 sessão restante), na fila de renovação"],
  ["{link_avaliacao}", "link da pesquisa de satisfação (nota de 0 a 10), na tela Oportunidades"],
];

export type MessageVars = {
  paciente: string;
  responsavel?: string | null;
  data: string; // AAAA-MM-DD
  hora: string; // HH:MM
  profissional: string;
  servico: string;
  sala: string;
  clinica: string;
  /** Link público de confirmação do atendimento (sem ele, {link_confirmacao} some do texto). */
  link?: string | null;
  saldo?: string | null;
  /** Link público da pesquisa de satisfação. */
  linkAvaliacao?: string | null;
};

const WEEKDAYS = ["domingo", "segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado"];

export function fillTemplate(body: string, v: MessageVars): string {
  const [y, m, d] = v.data.split("-");
  const wd = WEEKDAYS[new Date(`${v.data}T12:00:00Z`).getUTCDay()] ?? "";
  const map: Record<string, string> = {
    paciente: v.paciente,
    primeiro_nome: v.paciente.trim().split(/\s+/)[0] ?? "",
    responsavel: v.responsavel || v.paciente,
    data: d && m ? `${d}/${m}` : v.data,
    data_completa: d && m && y ? `${d}/${m}/${y}` : v.data,
    dia_semana: wd,
    hora: v.hora,
    profissional: v.profissional,
    servico: v.servico,
    sala: v.sala,
    clinica: v.clinica,
    link_confirmacao: v.link ?? "",
    saldo: v.saldo ?? "",
    link_avaliacao: v.linkAvaliacao ?? "",
  };
  return body
    .replace(/\{(\w+)\}/g, (all, k: string) => map[k] ?? all)
    .replace(/[ \t]{2,}/g, " ")
    .replace(/ +([.,!?])/g, "$1")
    .trim();
}

/** Link que abre o WhatsApp com a mensagem pronta. Telefone só com dígitos e DDI (5516…). */
export function waLink(phone: string, text: string): string {
  return `https://wa.me/${phone.replace(/\D/g, "")}?text=${encodeURIComponent(text)}`;
}

/** Aviso ao profissional de que o paciente chegou (aberto no WhatsApp da recepção). */
export function arrivalLink(phone: string, v: { paciente: string; hora: string; sala: string }): string {
  return waLink(phone, `Olá! ${v.paciente}, do horário das ${v.hora} (${v.sala}), chegou à clínica e está aguardando atendimento.`);
}

type ContactLite = { kind: string; value: string };
type GuardianLite = { name: string; phone: string | null; isLegal: boolean };

/** Melhor número para WhatsApp: WhatsApp do paciente, telefone dele, ou do responsável legal. */
export function pickWhatsApp(contacts: ContactLite[], guardians: GuardianLite[]): { phone: string; to: string | null } | null {
  const own = contacts.find((c) => c.kind === "WHATSAPP") ?? contacts.find((c) => c.kind === "TELEFONE" && c.value.length >= 12);
  if (own) return { phone: own.value, to: null };
  const g = guardians.find((x) => x.isLegal && x.phone) ?? guardians.find((x) => x.phone);
  return g?.phone ? { phone: g.phone, to: g.name } : null;
}

/**
 * Como o botão abre a conversa:
 * - "app": link wa.me (abre o aplicativo no celular; no computador passa por uma página do WhatsApp).
 * - "web": no computador abre direto o WhatsApp Web, sempre na mesma aba da recepção.
 *   No celular continua usando o aplicativo, porque o WhatsApp Web não funciona lá.
 */
export type WhatsAppMode = "app" | "web";
export const WHATSAPP_WEB_TAB = "whatsapp-web";

export function waWebLink(phone: string, text: string): string {
  return `https://web.whatsapp.com/send?phone=${phone.replace(/\D/g, "")}&text=${encodeURIComponent(text)}`;
}

export function waHref(mode: WhatsAppMode, phone: string, text: string, mobile: boolean): { href: string; target: string } {
  if (mode === "web" && !mobile) return { href: waWebLink(phone, text), target: WHATSAPP_WEB_TAB };
  return { href: waLink(phone, text), target: "_blank" };
}
