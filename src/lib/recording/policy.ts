import type { Council } from "@prisma/client";

/**
 * Gravação da sessão com IA: regras puras (sem banco).
 *
 * - Só grava com termo vigente do paciente para a área do profissional (fono e psicologia são autorizadas à parte).
 * - O áudio nunca é guardado. Cada trecho vira texto; o texto some quando o registro é assinado ou descartado.
 * - A IA escreve um rascunho. Só o profissional assina.
 */

export type RecordingMode = "desligado" | "teste" | "ligado";
export type RecordingSettings = {
  mode: RecordingMode;
  fono: boolean;
  psico: boolean;
  // Teto de minutos transcritos por mês, para o custo não fugir do controle
  monthlyMinutes: number;
  // A clínica declarou que o advogado revisou o texto do termo
  termApproved: boolean;
  term: string;
  termVersion: number;
};

export const DEFAULT_TERM = `TERMO DE CONSENTIMENTO PARA GRAVAÇÃO E TRANSCRIÇÃO DE SESSÕES

Paciente: {paciente}
Clínica: {clinica}

1. O que é gravado. O áudio das sessões das áreas marcadas abaixo é captado pelo aparelho do profissional durante o atendimento. Não há gravação de vídeo.

2. Para que serve. A gravação é transformada em texto por um programa de inteligência artificial, que prepara um rascunho do registro da sessão. O profissional revisa, corrige e assina. Nenhum registro entra no prontuário sem essa revisão. A gravação não substitui o profissional nem toma decisões sobre o tratamento.

3. O que acontece com o áudio e o texto. A clínica não guarda o áudio. O texto da transcrição é apagado quando o profissional assina o registro ou, no máximo, 7 dias depois da sessão. O registro assinado permanece no prontuário pelo prazo exigido por lei.

4. Quem recebe os dados. A transcrição usa o serviço Amazon Transcribe. O rascunho usa o serviço Claude, da Anthropic, que pode processar e guardar o texto fora do Brasil por até 30 dias. O nome do paciente e dos responsáveis cadastrados é retirado do texto antes do envio à Anthropic, mas outras informações ditas na sessão podem permanecer.

5. Seus direitos. Autorizar é uma escolha livre. A recusa não muda o atendimento, o preço nem a qualidade do cuidado. Você pode pedir para interromper a gravação a qualquer momento da sessão e pode revogar esta autorização quando quiser, falando com a clínica. Você também pode pedir acesso, correção e informações sobre os seus dados.

6. Outras pessoas na sala. Todas as pessoas presentes serão avisadas de que a sessão está sendo gravada.`;

export const DEFAULT_RECORDING: RecordingSettings = {
  mode: "desligado", fono: true, psico: true, monthlyMinutes: 1000, termApproved: false, term: DEFAULT_TERM, termVersion: 1,
};

export const fillTerm = (term: string, d: { paciente: string; clinica: string }) =>
  term.replaceAll("{paciente}", d.paciente).replaceAll("{clinica}", d.clinica);

export const areaLabel = (council: Council) => (council === "CRP" ? "psicologia" : "fonoaudiologia");

type Consent = { granted: boolean; fono: boolean; psico: boolean; revokedAt: Date | null };

/** Autorização vigente para a área. Recebe a decisão mais recente do paciente. */
export function consentAllows(c: Consent | null | undefined, council: Council): boolean {
  return !!c && c.granted && !c.revokedAt && (council === "CRP" ? c.psico : c.fono);
}

export function areaEnabled(s: RecordingSettings, council: Council): boolean {
  return s.mode !== "desligado" && (council === "CRP" ? s.psico : s.fono);
}

/** Menor de 18 anos na data: quem assina é o responsável. */
export function isMinor(birth: Date | null, on: string): boolean {
  if (!birth) return false;
  const b = birth.toISOString().slice(0, 10);
  const age = Number(on.slice(0, 4)) - Number(b.slice(0, 4)) - (on.slice(5) < b.slice(5) ? 1 : 0);
  return age < 18;
}

const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const PARTICLES = new Set(["da", "de", "do", "das", "dos", "e"]);

/** Troca nomes conhecidos, documentos, telefones e e-mails por marcadores antes de o texto sair para a IA. */
export function anonymize(text: string, people: { name: string; as: string }[]): string {
  const tag = new Map<string, string>();
  for (const p of people) {
    for (const w of plain(p.name).split(/[^\p{L}]+/u)) if (w.length > 2 && !PARTICLES.has(w) && !tag.has(w)) tag.set(w, p.as);
  }
  const safe = text
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "[E-MAIL]")
    .replace(/\+?\d[\d\s().-]{6,}\d/g, (m) => (m.replace(/\D/g, "").length >= 8 ? "[NÚMERO]" : m));
  return safe
    .replace(/[\p{L}\p{M}]+/gu, (w) => tag.get(plain(w)) ?? w)
    .replace(/(\[[A-ZÁÉÍÓÚÃÕÇ-]+\])(?:\s+(?:d[aeo]s?\s+)?\1)+/g, "$1");
}

type Item = { Content?: string; SpeakerLabel?: string; StartTime?: number };

/** Junta as palavras da transcrição em falas, uma por linha, com a pessoa que falou. */
export function speakerLines(items: Item[]): string {
  const lines: { who: string; text: string }[] = [];
  for (const i of items) {
    if (!i.Content) continue;
    const punct = /^[.,!?;:…]+$/.test(i.Content);
    const last = lines.at(-1);
    if (last && (punct || !i.SpeakerLabel || i.SpeakerLabel === last.who)) last.text += (punct ? "" : " ") + i.Content;
    else lines.push({ who: i.SpeakerLabel ?? "?", text: i.Content });
  }
  return lines.map((l) => `Voz ${voice(l.who)}: ${l.text}`).join("\n");
}
function voice(label: string): string {
  const n = /(\d+)$/.exec(label)?.[1];
  return n ? String(Number(n) + 1) : "?";
}

export const TEST_MARK = "[TESTE, sem validade clínica]";
export const CHECK_HEADING = "CONFERIR ANTES DE ASSINAR:";

export type Draft = { resumo: string; conduta: string; duvidas: string[] };

/** Texto que vai para o campo de anotações do rascunho. */
export function draftContent(d: Draft, simulated: boolean): string {
  return [
    simulated ? TEST_MARK : "",
    d.resumo.trim(),
    d.duvidas.length ? `${CHECK_HEADING}\n${d.duvidas.map((x) => `- ${x.trim()}`).join("\n")}` : "",
  ].filter(Boolean).join("\n\n");
}

/** Motivo para ainda não poder assinar um texto que veio da IA, ou null. */
export function signBlock(content: string): string | null {
  if (content.includes(TEST_MARK)) return "Este rascunho veio do modo teste da gravação e não pode ser assinado.";
  if (content.includes(CHECK_HEADING)) return "Resolva os pontos em \"Conferir antes de assinar\" e apague esse bloco do texto.";
  return null;
}
