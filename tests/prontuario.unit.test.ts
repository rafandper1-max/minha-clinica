/** Regras de acesso e diagnóstico atual do prontuário. */
import { describe, expect, it } from "vitest";
import { canAddendum, canEditNote, canSeeDiagnosis, canSeeNote, canWriteClinical, clinicalViewer, currentDiagnoses, needsNote, normalizeCid } from "@/lib/clinical";

const fono = { professionalId: "fono", council: "CRFA" as const, readAll: false };
const fono2 = { professionalId: "fono2", council: "CRFA" as const, readAll: false };
const psi = { professionalId: "psi", council: "CRP" as const, readAll: false };
const dono = { professionalId: null, council: null, readAll: true };
const signed = new Date("2027-01-10T12:00:00Z");

describe("prontuário: acesso", () => {
  it("profissional ativo usa o prontuário; proprietário lê tudo; recepção não vê", () => {
    expect(clinicalViewer({ role: "SECRETARIA", professional: null })).toBeNull();
    expect(clinicalViewer({ role: "FONOAUDIOLOGO", professional: { id: "x", council: "CRFA", active: false } })).toBeNull();
    expect(clinicalViewer({ role: "PSICOLOGO", professional: { id: "x", council: "CRP", active: true } })).toEqual({ professionalId: "x", council: "CRP", readAll: false });
    expect(clinicalViewer({ role: "PROPRIETARIO", professional: null })).toEqual(dono);
    expect(clinicalViewer({ role: "PROPRIETARIO", professional: { id: "i", council: "CRFA", active: true } })).toEqual({ professionalId: "i", council: "CRFA", readAll: true });
    expect(canWriteClinical(dono)).toBe(false);
    expect(canWriteClinical(fono)).toBe(true);
  });

  it("proprietário lê todos os assinados, inclusive os sigilosos, mas não rascunhos nem edita", () => {
    expect(canSeeNote(dono, { professionalId: "psi", confidential: true, signedAt: signed })).toBe(true);
    expect(canSeeNote(dono, { professionalId: "fono", confidential: false, signedAt: null })).toBe(false);
    expect(canEditNote(dono, { professionalId: "fono", confidential: false, signedAt: null })).toBe(false);
  });

  it("rascunho só o autor vê; assinado a equipe vê", () => {
    const draft = { professionalId: "fono", confidential: false, signedAt: null };
    expect(canSeeNote(fono, draft)).toBe(true);
    expect(canSeeNote(fono2, draft)).toBe(false);
    expect(canSeeNote(fono2, { ...draft, signedAt: signed })).toBe(true);
    expect(canSeeNote(psi, { ...draft, signedAt: signed })).toBe(true);
    expect(canSeeNote(null, { ...draft, signedAt: signed })).toBe(false);
  });

  it("registro de psicologia é sigiloso: só psicólogos leem as anotações, mas o diagnóstico é de todos", () => {
    const note = { professionalId: "psi", confidential: true, signedAt: signed };
    expect(canSeeDiagnosis(fono, note)).toBe(true);
    expect(canSeeDiagnosis(fono2, { ...note, professionalId: "fono", confidential: false, signedAt: null })).toBe(false);
    expect(canSeeNote(fono, note)).toBe(false);
    expect(canSeeNote({ professionalId: "psi2", council: "CRP", readAll: false }, note)).toBe(true);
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
