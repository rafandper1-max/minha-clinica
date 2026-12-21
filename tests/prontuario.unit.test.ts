/** Regras de acesso e diagnóstico atual do prontuário. */
import { describe, expect, it } from "vitest";
import { canAddendum, canEditNote, canSeeNote, clinicalViewer, currentDiagnoses, needsNote, normalizeCid } from "@/lib/clinical";

const fono = { professionalId: "fono", council: "CRFA" as const };
const fono2 = { professionalId: "fono2", council: "CRFA" as const };
const psi = { professionalId: "psi", council: "CRP" as const };
const signed = new Date("2027-01-10T12:00:00Z");

describe("prontuário: acesso", () => {
  it("só usuário com cadastro de profissional ativo usa o prontuário", () => {
    expect(clinicalViewer({ professional: null })).toBeNull();
    expect(clinicalViewer({ professional: { id: "x", council: "CRFA", active: false } })).toBeNull();
    expect(clinicalViewer({ professional: { id: "x", council: "CRP", active: true } })).toEqual({ professionalId: "x", council: "CRP" });
  });

  it("rascunho só o autor vê; assinado a equipe vê", () => {
    const draft = { professionalId: "fono", confidential: false, signedAt: null };
    expect(canSeeNote(fono, draft)).toBe(true);
    expect(canSeeNote(fono2, draft)).toBe(false);
    expect(canSeeNote(fono2, { ...draft, signedAt: signed })).toBe(true);
    expect(canSeeNote(psi, { ...draft, signedAt: signed })).toBe(true);
    expect(canSeeNote(null, { ...draft, signedAt: signed })).toBe(false);
  });

  it("registro de psicologia é sigiloso: só psicólogos leem", () => {
    const note = { professionalId: "psi", confidential: true, signedAt: signed };
    expect(canSeeNote(fono, note)).toBe(false);
    expect(canSeeNote({ professionalId: "psi2", council: "CRP" }, note)).toBe(true);
  });

  it("edita só o autor, só rascunho; adendo só depois de assinado", () => {
    const draft = { professionalId: "fono", confidential: false, signedAt: null };
    expect(canEditNote(fono, draft)).toBe(true);
    expect(canEditNote(fono2, draft)).toBe(false);
    expect(canEditNote(fono, { ...draft, signedAt: signed })).toBe(false);
    expect(canAddendum(fono, draft)).toBe(false);
    expect(canAddendum(fono, { ...draft, signedAt: signed })).toBe(true);
    expect(canAddendum(fono2, { ...draft, signedAt: signed })).toBe(false);
  });
});

describe("prontuário: diagnóstico atual", () => {
  const n = (id: string, pro: string, date: string, diagnosis: string | null, s: Date | null = signed) => ({
    id, professionalId: pro, date: new Date(`${date}T00:00:00Z`), createdAt: new Date(`${date}T10:00:00Z`), diagnosis, cid: null, signedAt: s,
  });

  it("pega o mais recente com diagnóstico de cada profissional, ignorando rascunhos e registros sem diagnóstico", () => {
    const out = currentDiagnoses([
      n("a", "fono", "2027-01-01", "Atraso de linguagem"),
      n("b", "fono", "2027-02-01", "Transtorno fonológico"),
      n("c", "fono", "2027-03-01", null),
      n("d", "fono", "2027-04-01", "rascunho", null),
      n("e", "psi", "2027-01-15", "Ansiedade"),
    ]);
    expect(out.map((x) => x.id)).toEqual(["b", "e"]);
  });

  it("CID em maiúsculas; vazio vira null", () => {
    expect(normalizeCid(" f80.1 ")).toBe("F80.1");
    expect(normalizeCid("")).toBeNull();
  });

  it("pede evolução para realizados ou iniciados", () => {
    expect(needsNote({ status: "REALIZADO", startedAt: null })).toBe(true);
    expect(needsNote({ status: "CONFIRMADO", startedAt: signed })).toBe(true);
    expect(needsNote({ status: "AGENDADO", startedAt: null })).toBe(false);
    expect(needsNote({ status: "FALTOU", startedAt: null })).toBe(false);
  });
});
