import { describe, expect, it } from "vitest";
import { anonymize, areaEnabled, CHECK_HEADING, consentAllows, DEFAULT_RECORDING, draftContent, isMinor, signBlock, speakerLines, TEST_MARK } from "@/lib/recording/policy";

const people = [{ name: "João Pedro da Silva", as: "[PACIENTE]" }, { name: "Márcia Silva", as: "[RESPONSÁVEL]" }, { name: "Dra. Camila Fono", as: "[PROFISSIONAL]" }];

describe("gravação: anonimização", () => {
  it("tira nomes cadastrados com e sem acento, em qualquer caixa", () => {
    expect(anonymize("O joao foi bem. JOÃO PEDRO da Silva veio com a Marcia.", people)).toBe("O [PACIENTE] foi bem. [PACIENTE] veio com a [RESPONSÁVEL].");
  });
  it("não mexe em partes de palavras nem em preposições", () => {
    expect(anonymize("A pedreira da rua e do bairro", people)).toBe("A pedreira da rua e do bairro");
  });
  it("tira documentos, telefones e e-mails, e mantém números da sessão", () => {
    expect(anonymize("CPF 123.456.789-09, fone (16) 99999-1234, a@b.com.br, 15 repetições em 3 séries", people)).toBe("CPF [NÚMERO], fone ([NÚMERO], [E-MAIL], 15 repetições em 3 séries");
  });
});

describe("gravação: termo", () => {
  const ok = { granted: true, fono: true, psico: false, revokedAt: null };
  it("vale só para a área autorizada e enquanto não for revogado", () => {
    expect(consentAllows(ok, "CRFA")).toBe(true);
    expect(consentAllows(ok, "CRP")).toBe(false);
    expect(consentAllows({ ...ok, revokedAt: new Date() }, "CRFA")).toBe(false);
    expect(consentAllows({ ...ok, granted: false }, "CRFA")).toBe(false);
    expect(consentAllows(null, "CRFA")).toBe(false);
  });
  it("vem desligada", () => expect(areaEnabled(DEFAULT_RECORDING, "CRFA")).toBe(false));
  it("menor de idade até a véspera dos 18", () => {
    const b = new Date("2008-12-23T00:00:00Z");
    expect(isMinor(b, "2026-12-22")).toBe(true);
    expect(isMinor(b, "2026-12-23")).toBe(false);
  });
});

describe("gravação: rascunho", () => {
  it("junta palavras em falas", () => {
    expect(speakerLines([
      { Content: "Oi", SpeakerLabel: "spk_0" }, { Content: ",", SpeakerLabel: "spk_0" }, { Content: "tudo", SpeakerLabel: "spk_0" }, { Content: "bem", SpeakerLabel: "spk_0" }, { Content: "?" },
      { Content: "Tudo", SpeakerLabel: "spk_1" }, { Content: "." },
    ])).toBe("Voz 1: Oi, tudo bem?\nVoz 2: Tudo.");
  });
  it("impede assinar com pendência ou em modo teste", () => {
    const d = { resumo: "Sessão boa.", conduta: "", duvidas: ["palavra incerta"] };
    expect(draftContent(d, false)).toContain(CHECK_HEADING);
    expect(signBlock(draftContent(d, false))).toMatch(/Conferir/);
    expect(signBlock(draftContent({ ...d, duvidas: [] }, true))).toMatch(/teste/);
    expect(draftContent({ ...d, duvidas: [] }, true).startsWith(TEST_MARK)).toBe(true);
    expect(signBlock(draftContent({ ...d, duvidas: [] }, false))).toBeNull();
  });
});
