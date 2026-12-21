/** Prontuário no banco: filtro de visibilidade e imutabilidade do registro assinado. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { noteWhere, sharedWhere } from "@/lib/clinical";

const run = process.env.SKIP_DB === "1" ? describe.skip : describe;

run("prontuário no banco", () => {
  const ids: Record<string, string> = {};
  const tag = `p${Date.now()}`;

  beforeAll(async () => {
    const spec = await db.specialty.create({ data: { name: `Spec ${tag}` } });
    const u1 = await db.user.create({ data: { name: `Fono ${tag}`, email: `f${tag}@t.local`, passwordHash: "x", role: "FONOAUDIOLOGO" } });
    const u2 = await db.user.create({ data: { name: `Psi ${tag}`, email: `p${tag}@t.local`, passwordHash: "x", role: "PSICOLOGO" } });
    const fono = await db.professional.create({ data: { name: `Fono ${tag}`, council: "CRFA", councilNumber: "1", specialtyId: spec.id, userId: u1.id } });
    const psi = await db.professional.create({ data: { name: `Psi ${tag}`, council: "CRP", councilNumber: "2", specialtyId: spec.id, userId: u2.id } });
    const pa = await db.patient.create({ data: { name: `Paciente ${tag}` } });
    const base = { patientId: pa.id, date: new Date("2031-05-12") };
    const fSigned = await db.clinicalNote.create({ data: { ...base, professionalId: fono.id, authorId: u1.id, content: "fono assinado", diagnosis: "Transtorno fonológico", signedAt: new Date() } });
    const fDraft = await db.clinicalNote.create({ data: { ...base, professionalId: fono.id, authorId: u1.id, content: "fono rascunho" } });
    const pSigned = await db.clinicalNote.create({ data: { ...base, professionalId: psi.id, authorId: u2.id, content: "psi sigiloso", confidential: true, signedAt: new Date() } });
    Object.assign(ids, { spec: spec.id, u1: u1.id, u2: u2.id, fono: fono.id, psi: psi.id, pa: pa.id, fSigned: fSigned.id, fDraft: fDraft.id, pSigned: pSigned.id });
  });

  afterAll(async () => {
    await db.$transaction([
      db.$executeRaw`SELECT set_config('minha_clinica.limpeza_demo', 'sim', true)`,
      db.clinicalAddendum.deleteMany({ where: { note: { patientId: ids.pa } } }),
      db.clinicalNote.deleteMany({ where: { patientId: ids.pa } }),
    ]);
    await db.patient.delete({ where: { id: ids.pa } });
    await db.professional.deleteMany({ where: { id: { in: [ids.fono, ids.psi] } } });
    await db.user.deleteMany({ where: { id: { in: [ids.u1, ids.u2] } } });
    await db.specialty.delete({ where: { id: ids.spec } });
  });

  it("fono vê os próprios (inclusive rascunho) e não vê o sigiloso da psicologia", async () => {
    const seen = await db.clinicalNote.findMany({ where: { patientId: ids.pa, ...noteWhere({ professionalId: ids.fono, council: "CRFA", readAll: false }) } });
    expect(seen.map((n) => n.id).sort()).toEqual([ids.fSigned, ids.fDraft].sort());
  });

  it("psicólogo vê o próprio e o assinado da fono, não o rascunho dela", async () => {
    const seen = await db.clinicalNote.findMany({ where: { patientId: ids.pa, ...noteWhere({ professionalId: ids.psi, council: "CRP", readAll: false }) } });
    expect(seen.map((n) => n.id).sort()).toEqual([ids.fSigned, ids.pSigned].sort());
  });

  it("proprietário vê os assinados de todos, inclusive o sigiloso", async () => {
    const seen = await db.clinicalNote.findMany({ where: { patientId: ids.pa, ...noteWhere({ professionalId: null, council: null, readAll: true }) } });
    expect(seen.map((n) => n.id).sort()).toEqual([ids.fSigned, ids.pSigned].sort());
  });

  it("diagnósticos e exames assinados ficam disponíveis para todos os profissionais, inclusive os da psicologia", async () => {
    const fonoDiag = await db.clinicalNote.findMany({ where: { patientId: ids.pa, ...sharedWhere({ professionalId: ids.fono, council: "CRFA", readAll: false }) } });
    expect(fonoDiag.map((n) => n.id).sort()).toEqual([ids.fSigned, ids.fDraft, ids.pSigned].sort());
    const psiDiag = await db.clinicalNote.findMany({ where: { patientId: ids.pa, ...sharedWhere({ professionalId: ids.psi, council: "CRP", readAll: false }) } });
    expect(psiDiag.map((n) => n.id).sort()).toEqual([ids.fSigned, ids.pSigned].sort());
  });

  it("filtro antigo de exames por sigilo ainda funciona no noteWhere", async () => {
    const e1 = await db.exam.create({ data: { patientId: ids.pa, professionalId: ids.fono, authorId: ids.u1, date: new Date("2031-05-12"), type: "Audiometria tonal e vocal", result: "normal" } });
    const e2 = await db.exam.create({ data: { patientId: ids.pa, professionalId: ids.psi, authorId: ids.u2, date: new Date("2031-05-12"), type: "Teste psicológico", result: "x", confidential: true } });
    const fono = await db.exam.findMany({ where: { patientId: ids.pa, ...noteWhere({ professionalId: ids.fono, council: "CRFA", readAll: false }) } });
    expect(fono.map((e) => e.id)).toEqual([e1.id]);
    const dono = await db.exam.count({ where: { patientId: ids.pa, ...noteWhere({ professionalId: null, council: null, readAll: true }) } });
    expect(dono).toBe(2);
    const fonoAll = await db.exam.count({ where: { patientId: ids.pa, ...sharedWhere({ professionalId: ids.fono, council: "CRFA", readAll: false }) } });
    expect(fonoAll).toBe(2);
    await db.exam.deleteMany({ where: { id: { in: [e1.id, e2.id] } } });
  });

  it("sem profissional não vê nada", async () => {
    expect(await db.clinicalNote.count({ where: { patientId: ids.pa, ...noteWhere(null) } })).toBe(0);
  });

  it("assinado não muda nem é apagado; rascunho muda; adendo é só inclusão", async () => {
    await expect(db.clinicalNote.update({ where: { id: ids.fSigned }, data: { content: "alterado" } })).rejects.toThrow(/assinado/);
    await expect(db.clinicalNote.delete({ where: { id: ids.fSigned } })).rejects.toThrow(/assinado/);
    await db.clinicalNote.update({ where: { id: ids.fDraft }, data: { content: "rascunho editado" } });
    const ad = await db.clinicalAddendum.create({ data: { noteId: ids.fSigned, authorId: ids.u1, text: "complemento" } });
    await expect(db.clinicalAddendum.update({ where: { id: ad.id }, data: { text: "x" } })).rejects.toThrow(/somente inclusão/);
  });
});
