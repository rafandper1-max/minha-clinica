"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { patientScope, requireUser } from "@/lib/auth";
import { canAddendum, canEditNote, canWriteClinical, clinicalViewer, isConfidential, normalizeCid } from "@/lib/clinical";
import { spDateOf } from "@/lib/calendar";
import { todaySP } from "@/lib/format";
import { signBlock } from "@/lib/recording/policy";
import { closeForNote } from "@/lib/recording/service";

export type ClinicalResult = { ok: boolean; message: string } | null;

const NoteSchema = z.object({
  id: z.string().optional(),
  patientId: z.string().min(1),
  appointmentId: z.string().optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  kind: z.enum(["EVOLUCAO", "AVALIACAO", "ANAMNESE", "DEVOLUTIVA", "ALTA"]),
  content: z.string().trim().min(3).max(20000),
  diagnosis: z.string().trim().max(2000).optional(),
  cid: z.string().max(60).optional(),
  plan: z.string().trim().max(5000).optional(),
  sign: z.literal("1").optional(),
});

async function chartAccess(patientId: string) {
  const user = await requireUser("patients:read");
  const viewer = clinicalViewer(user);
  if (!viewer) return { user, viewer: null, patient: null };
  const patient = await db.patient.findFirst({ where: { id: patientId, ...patientScope(user) }, select: { id: true } });
  return { user, viewer, patient };
}

/** Cria ou edita (rascunho) um registro clínico; com sign=1 já assina. */
export async function saveClinicalNote(_prev: ClinicalResult, form: FormData): Promise<ClinicalResult> {
  const raw = Object.fromEntries([...form.entries()].filter(([, v]) => typeof v === "string" && v !== ""));
  const parsed = NoteSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, message: "Escreva o registro do atendimento (mínimo 3 caracteres) e informe a data." };
  const d = parsed.data;
  const blocked = d.sign && signBlock(d.content);
  if (blocked) return { ok: false, message: blocked };
  const { user, viewer, patient } = await chartAccess(d.patientId);
  if (!canWriteClinical(viewer)) return { ok: false, message: "Só profissionais com cadastro ativo podem escrever no prontuário." };
  if (!patient) return { ok: false, message: "Paciente não encontrado ou fora da sua lista." };
  if (d.date > todaySP()) return { ok: false, message: "A data do registro não pode ser futura." };
  const pro = await db.professional.findUniqueOrThrow({ where: { id: viewer.professionalId } });

  const appointmentId: string | null = d.appointmentId ?? null;
  let date = d.date;
  if (appointmentId) {
    const appt = await db.appointment.findFirst({ where: { id: appointmentId, patientId: d.patientId, professionalId: viewer.professionalId } });
    if (!appt) return { ok: false, message: "O atendimento escolhido não é seu com este paciente." };
    date = spDateOf(appt.startsAt);
    if (date > todaySP()) return { ok: false, message: "Esse atendimento ainda não aconteceu." };
  }
  const data = {
    date: new Date(`${date}T00:00:00Z`),
    kind: d.kind,
    content: d.content,
    diagnosis: d.diagnosis || null,
    cid: normalizeCid(d.cid),
    plan: d.plan || null,
    appointmentId,
    signedAt: d.sign ? new Date() : null,
  };

  let noteId: string;
  try {
    if (d.id) {
      const note = await db.clinicalNote.findUnique({ where: { id: d.id } });
      if (!note || note.patientId !== d.patientId || !canEditNote(viewer, note)) return { ok: false, message: "Este registro não pode mais ser editado." };
      await db.clinicalNote.update({ where: { id: note.id }, data });
      noteId = note.id;
      await audit(user.id, d.sign ? "editar_assinar" : "editar_rascunho", "ClinicalNote", note.id, { paciente: d.patientId });
      if (d.sign) await closeForNote(note.id, true);
    } else {
      const note = await db.clinicalNote.create({
        data: { ...data, patientId: d.patientId, professionalId: viewer.professionalId, authorId: user.id, confidential: isConfidential(pro.council) },
      });
      noteId = note.id;
      await audit(user.id, d.sign ? "registrar_assinar" : "registrar_rascunho", "ClinicalNote", note.id, { paciente: d.patientId, atendimento: appointmentId });
    }
  } catch (e) {
    if ((e as { code?: string }).code === "P2002") return { ok: false, message: "Esse atendimento já tem um registro. Abra-o no histórico." };
    throw e;
  }
  revalidatePath(`/pacientes/${d.patientId}/prontuario`);
  revalidatePath("/");
  redirect(`/pacientes/${d.patientId}/prontuario?salvo=${d.sign ? "assinado" : "rascunho"}#r-${noteId}`);
}

/** Assina um rascunho: a partir daqui o registro fica imutável. */
export async function signClinicalNote(form: FormData) {
  const id = String(form.get("id") ?? "");
  const note = await db.clinicalNote.findUnique({ where: { id } });
  if (!note) return;
  const { user, viewer, patient } = await chartAccess(note.patientId);
  if (!patient || !canEditNote(viewer, note) || signBlock(note.content)) return;
  await db.clinicalNote.update({ where: { id }, data: { signedAt: new Date() } });
  await closeForNote(id, true);
  await audit(user.id, "assinar", "ClinicalNote", id, { paciente: note.patientId });
  revalidatePath(`/pacientes/${note.patientId}/prontuario`);
  revalidatePath("/");
}

/** Descarta um rascunho do próprio autor (assinados não podem ser apagados). */
export async function discardClinicalDraft(form: FormData) {
  const id = String(form.get("id") ?? "");
  const note = await db.clinicalNote.findUnique({ where: { id } });
  if (!note) return;
  const { user, viewer, patient } = await chartAccess(note.patientId);
  if (!patient || !canEditNote(viewer, note)) return;
  await closeForNote(id, false);
  await db.clinicalNote.delete({ where: { id } });
  await audit(user.id, "descartar_rascunho", "ClinicalNote", id, { paciente: note.patientId });
  revalidatePath(`/pacientes/${note.patientId}/prontuario`);
  revalidatePath("/");
}

/** Adendo (correção ou complemento) a um registro assinado. */
export async function addClinicalAddendum(form: FormData) {
  const id = String(form.get("id") ?? "");
  const text = String(form.get("text") ?? "").trim().slice(0, 5000);
  if (text.length < 3) return;
  const note = await db.clinicalNote.findUnique({ where: { id } });
  if (!note) return;
  const { user, viewer, patient } = await chartAccess(note.patientId);
  if (!patient || !canAddendum(viewer, note)) return;
  await db.clinicalAddendum.create({ data: { noteId: id, authorId: user.id, text } });
  await audit(user.id, "adendo", "ClinicalNote", id, { paciente: note.patientId });
  revalidatePath(`/pacientes/${note.patientId}/prontuario`);
}

const ExamSchema = z.object({
  id: z.string().optional(),
  patientId: z.string().min(1),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  type: z.string().trim().min(2).max(120),
  result: z.string().trim().min(3).max(20000),
  conclusion: z.string().trim().max(5000).optional(),
  fileUrl: z.string().trim().url().refine((u) => u.startsWith("https://"), "use um link https").optional(),
  external: z.literal("1").optional(),
});

/** Lança ou corrige um exame no histórico do paciente (profissional ou proprietário). */
export async function saveExam(_prev: ClinicalResult, form: FormData): Promise<ClinicalResult> {
  const raw = Object.fromEntries([...form.entries()].filter(([, v]) => typeof v === "string" && v.trim() !== ""));
  const parsed = ExamSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, message: "Informe data, tipo e resultado do exame (o link do arquivo, se houver, precisa começar com https://)." };
  const d = parsed.data;
  const { user, viewer, patient } = await chartAccess(d.patientId);
  if (!viewer) return { ok: false, message: "Só profissionais podem lançar exames." };
  if (!patient) return { ok: false, message: "Paciente não encontrado ou fora da sua lista." };
  if (d.date > todaySP()) return { ok: false, message: "A data do exame não pode ser futura." };
  const data = {
    date: new Date(`${d.date}T00:00:00Z`), type: d.type, result: d.result, conclusion: d.conclusion || null,
    fileUrl: d.fileUrl || null, external: !!d.external,
  };
  let examId: string;
  if (d.id) {
    const exam = await db.exam.findUnique({ where: { id: d.id } });
    if (!exam || exam.patientId !== d.patientId || exam.authorId !== user.id) return { ok: false, message: "Só quem lançou o exame pode corrigi-lo." };
    await db.exam.update({ where: { id: exam.id }, data });
    examId = exam.id;
    await audit(user.id, "editar", "Exam", exam.id, { paciente: d.patientId });
  } else {
    const exam = await db.exam.create({
      data: { ...data, patientId: d.patientId, professionalId: viewer.professionalId, authorId: user.id, confidential: false },
    });
    examId = exam.id;
    await audit(user.id, "criar", "Exam", exam.id, { paciente: d.patientId, tipo: d.type });
  }
  revalidatePath(`/pacientes/${d.patientId}/prontuario`);
  redirect(`/pacientes/${d.patientId}/prontuario?salvo=exame#e-${examId}`);
}
