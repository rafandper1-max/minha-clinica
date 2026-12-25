import "server-only";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { patientScope } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { canWriteClinical, clinicalViewer, isConfidential } from "@/lib/clinical";
import { spDateOf } from "@/lib/calendar";
import { todaySP } from "@/lib/format";
import type { currentUser } from "@/lib/auth";
import { anonymize, areaEnabled, areaLabel, consentAllows, draftContent } from "./policy";
import { realProviders, testProviders, type Providers } from "./providers";
import { getRecordingSettings, missingRecordingConfig } from "./settings";

type User = NonNullable<Awaited<ReturnType<typeof currentUser>>>;
export type Outcome<T> = ({ ok: true } & T) | { ok: false; status: number; message: string };
const no = (status: number, message: string) => ({ ok: false as const, status, message });

export const KEEP_DAYS = 7;
const STALE_MS = 6 * 60_000;
export const MAX_SEGMENT_SECONDS = 600;
const MAX_SEGMENTS = 120;

export const latestConsent = (patientId: string) =>
  db.recordingConsent.findFirst({ where: { patientId }, orderBy: { createdAt: "desc" } });

/** Quem registra o termo: recepção (cadastro de pacientes) ou profissional que atende o paciente. */
export async function canManageConsent(user: User, patientId: string): Promise<boolean> {
  if (!can(user.role, "patients:write") && !canWriteClinical(clinicalViewer(user))) return false;
  return !!(await db.patient.findFirst({ where: { id: patientId, ...patientScope(user) }, select: { id: true } }));
}

async function minutesThisMonth(): Promise<number> {
  const since = new Date(`${todaySP().slice(0, 7)}-01T00:00:00-03:00`);
  const r = await db.sessionRecording.aggregate({ where: { createdAt: { gte: since }, simulated: false }, _sum: { seconds: true } });
  return Math.ceil((r._sum.seconds ?? 0) / 60);
}
export { minutesThisMonth };

/** Abre (ou retoma) a gravação de um atendimento de hoje do próprio profissional. */
export async function startRecording(user: User, appointmentId: string): Promise<Outcome<{ id: string; nextSeq: number; have: number }>> {
  const viewer = clinicalViewer(user);
  if (!canWriteClinical(viewer)) return no(403, "Só profissionais com cadastro ativo podem gravar.");
  const s = await getRecordingSettings();
  if (!areaEnabled(s, viewer.council)) return no(403, `A gravação está desligada para ${areaLabel(viewer.council)}.`);
  if (s.mode === "ligado" && (!s.termApproved || missingRecordingConfig().length)) return no(503, "A gravação ainda não foi configurada no servidor.");
  const a = await db.appointment.findFirst({
    where: { id: appointmentId, professionalId: viewer.professionalId },
    include: { clinicalNote: { select: { signedAt: true } }, recording: { include: { segments: { select: { seq: true } } } } },
  });
  if (!a) return no(404, "Esse atendimento não é seu.");
  if (spDateOf(a.startsAt) !== todaySP() || ["CANCELADO", "FALTOU", "REAGENDADO"].includes(a.status)) return no(409, "Só dá para gravar um atendimento de hoje.");
  if (a.clinicalNote?.signedAt) return no(409, "Esse atendimento já tem um registro assinado.");
  const consent = await latestConsent(a.patientId);
  if (!consent || !consentAllows(consent, viewer.council)) return no(403, `O paciente não tem termo de gravação vigente para ${areaLabel(viewer.council)}.`);
  const simulated = s.mode === "teste";
  if (!simulated && (await minutesThisMonth()) >= s.monthlyMinutes) return no(429, "O limite de minutos do mês foi atingido. O proprietário pode aumentar em Configurações.");

  const old = a.recording;
  if (old && ["GRAVANDO", "FALHOU"].includes(old.status) && old.simulated === simulated) {
    await db.sessionRecording.update({ where: { id: old.id }, data: { status: "GRAVANDO", error: null, consentId: consent.id } });
    // Pula um número: o último trecho de antes ainda pode estar chegando
    const last = Math.max(-1, ...old.segments.map((x) => x.seq));
    return { ok: true, id: old.id, nextSeq: old.segments.length ? last + 2 : 0, have: old.segments.length };
  }
  if (old?.status === "GERANDO") return no(409, "O rascunho desse atendimento está sendo preparado.");
  const data = { patientId: a.patientId, professionalId: viewer.professionalId, authorId: user.id, consentId: consent.id, simulated, status: "GRAVANDO" as const, error: null, noteId: null };
  // Gravar de novo: começa com texto vazio, mas mantém os segundos já gastos na conta do mês
  const rec = await db.$transaction(async (tx) => {
    if (old) await tx.recordingSegment.deleteMany({ where: { recordingId: old.id } });
    return tx.sessionRecording.upsert({ where: { appointmentId }, create: { ...data, appointmentId }, update: data });
  });
  await audit(user.id, "gravar_sessao", "SessionRecording", rec.id, { paciente: a.patientId, atendimento: appointmentId, teste: simulated });
  return { ok: true, id: rec.id, nextSeq: 0, have: 0 };
}

const own = (user: User, id: string) => db.sessionRecording.findFirst({ where: { id, authorId: user.id }, include: { consent: true, appointment: { include: { professional: true } } } });

/** Transcreve um trecho. O áudio só existe nesta chamada. Repetir o mesmo número não cobra nem duplica. */
export async function addSegment(user: User, id: string, seq: number, seconds: number, audio: Uint8Array, given?: Providers): Promise<Outcome<object>> {
  if (!Number.isInteger(seq) || seq < 0 || seq >= MAX_SEGMENTS || !(seconds >= 0 && seconds <= MAX_SEGMENT_SECONDS)) return no(400, "Trecho inválido.");
  const rec = await own(user, id);
  if (!rec) return no(404, "Gravação não encontrada.");
  if (rec.status !== "GRAVANDO") return no(409, "Essa gravação já foi encerrada.");
  if (rec.consent.revokedAt) return no(403, "O paciente revogou a autorização. Pare a gravação.");
  const key = { recordingId_seq: { recordingId: id, seq } };
  if (await db.recordingSegment.findUnique({ where: key, select: { id: true } })) return { ok: true };
  const p = given ?? (rec.simulated ? testProviders : realProviders);
  let text: string;
  try {
    text = audio.byteLength ? await p.transcribe(audio) : "";
  } catch (e) {
    console.error("transcrição falhou", (e as Error).name);
    return no(502, "A transcrição falhou. O aparelho vai tentar de novo.");
  }
  try {
    const kept = await db.$transaction(async (tx) => {
      // A revogação pode ter chegado durante a transcrição: nesse caso o texto não é guardado
      const open = await tx.sessionRecording.updateMany({
        where: { id, status: "GRAVANDO", consent: { revokedAt: null } }, data: { seconds: { increment: Math.round(seconds) } },
      });
      if (open.count) await tx.recordingSegment.create({ data: { recordingId: id, seq, text } });
      return open.count > 0;
    });
    if (!kept) return no(403, "A gravação foi encerrada ou a autorização foi revogada.");
  } catch (e) {
    if ((e as { code?: string }).code !== "P2002") throw e;
  }
  return { ok: true };
}

/** Gera o rascunho do prontuário. "count" é quantos trechos o aparelho gravou: faltando algum, não resume. */
export async function finishRecording(user: User, id: string, count: number, given?: Providers): Promise<Outcome<{ noteId: string; patientId: string }>> {
  const rec = await own(user, id);
  if (!rec) return no(404, "Gravação não encontrada.");
  if (rec.status === "RASCUNHO" && rec.noteId) return { ok: true, noteId: rec.noteId, patientId: rec.patientId };
  if (rec.consent.revokedAt) return no(403, "O paciente revogou a autorização. O texto foi apagado.");
  const segments = await db.recordingSegment.findMany({ where: { recordingId: id }, orderBy: { seq: "asc" } });
  if (!count || segments.length < count) return no(409, "Ainda faltam trechos para transcrever.");
  const claim = await db.sessionRecording.updateMany({
    where: { id, OR: [{ status: { in: ["GRAVANDO", "FALHOU"] } }, { status: "GERANDO", updatedAt: { lt: new Date(Date.now() - STALE_MS) } }] },
    data: { status: "GERANDO", error: null },
  });
  if (!claim.count) return no(409, "O rascunho já está sendo preparado.");
  const fail = async (message: string, status = 502) => {
    await db.sessionRecording.updateMany({ where: { id, status: "GERANDO" }, data: { status: "FALHOU", error: message } });
    return no(status, message);
  };

  const raw = segments.map((s) => s.text).filter(Boolean).join("\n");
  if (raw.length < 20) return fail("Nenhuma fala foi entendida na gravação. Escreva o registro à mão.", 422);
  const patient = await db.patient.findUniqueOrThrow({ where: { id: rec.patientId }, include: { guardians: { select: { name: true } } } });
  const pro = rec.appointment.professional;
  const text = anonymize(raw, [
    { name: patient.name, as: "[PACIENTE]" },
    ...patient.guardians.map((g) => ({ name: g.name, as: "[RESPONSÁVEL]" })),
    { name: pro.name, as: "[PROFISSIONAL]" },
  ]);
  const p = given ?? (rec.simulated ? testProviders : realProviders);
  let draft;
  try {
    draft = await p.summarize(text, areaLabel(pro.council));
  } catch (e) {
    console.error("resumo falhou", (e as Error).name);
    return fail("O rascunho não pôde ser gerado agora. O texto da sessão está guardado: tente de novo.");
  }
  const content = draftContent(draft, rec.simulated).slice(0, 20000);
  const plan = draft.conduta.trim().slice(0, 5000) || null;

  const noteId = await db.$transaction(async (tx) => {
    const still = await tx.sessionRecording.updateMany({ where: { id, status: "GERANDO", consent: { revokedAt: null } }, data: { status: "RASCUNHO" } });
    if (!still.count) return null;
    const existing = await tx.clinicalNote.findUnique({ where: { appointmentId: rec.appointmentId } });
    if (existing?.signedAt) throw new Error("registro assinado durante a gravação");
    const note = existing
      // O que o profissional já tinha escrito fica no começo
      ? await tx.clinicalNote.update({
          where: { id: existing.id },
          data: { content: `${existing.content}\n\n${content}`.slice(0, 20000), plan: [existing.plan, plan].filter(Boolean).join("\n").slice(0, 5000) || null, aiAssisted: true },
        })
      : await tx.clinicalNote.create({
          data: {
            patientId: rec.patientId, professionalId: rec.professionalId, authorId: rec.authorId, appointmentId: rec.appointmentId,
            date: new Date(`${spDateOf(rec.appointment.startsAt)}T00:00:00Z`), content, plan, confidential: isConfidential(pro.council), aiAssisted: true,
          },
        });
    await tx.sessionRecording.update({ where: { id }, data: { noteId: note.id } });
    return note.id;
  }).catch(async (e) => {
    await fail("Não foi possível salvar o rascunho.");
    throw e;
  });
  if (!noteId) return no(403, "A gravação foi descartada ou a autorização foi revogada.");
  await audit(user.id, "gerar_rascunho_ia", "ClinicalNote", noteId, { paciente: rec.patientId, gravacao: id, teste: rec.simulated });
  return { ok: true, noteId, patientId: rec.patientId };
}

/** Apaga o texto e encerra. Usada ao descartar a gravação. */
export async function discardRecording(user: User, id: string): Promise<Outcome<object>> {
  const rec = await own(user, id);
  if (!rec) return no(404, "Gravação não encontrada.");
  if (rec.status === "CONCLUIDA") return no(409, "Esse registro já foi assinado.");
  await closeRecordings({ id }, "DESCARTADA");
  await audit(user.id, "descartar_gravacao", "SessionRecording", id, { paciente: rec.patientId });
  return { ok: true };
}

async function closeRecordings(where: { id?: string; noteId?: string; consentId?: string }, status: "CONCLUIDA" | "DESCARTADA") {
  await db.$transaction([
    db.recordingSegment.deleteMany({ where: { recording: where } }),
    db.sessionRecording.updateMany({ where: { ...where, status: { not: "CONCLUIDA" } }, data: { status } }),
  ]);
}

/** Registro assinado ou rascunho descartado: a transcrição não tem mais motivo para existir. */
export const closeForNote = (noteId: string, signed: boolean) => closeRecordings({ noteId }, signed ? "CONCLUIDA" : "DESCARTADA");

/** Revogação: apaga na hora todo texto ainda guardado do paciente. */
export async function revokeConsent(user: User, consentId: string) {
  const r = await db.recordingConsent.updateMany({ where: { id: consentId, granted: true, revokedAt: null }, data: { revokedAt: new Date(), revokedBy: user.name } });
  if (!r.count) return;
  await closeRecordings({ consentId }, "DESCARTADA");
  await audit(user.id, "revogar_termo_gravacao", "RecordingConsent", consentId);
}

/** Prazo máximo da transcrição, mesmo sem assinatura. Roda na tarefa agendada e ao abrir o prontuário. */
export async function purgeOldTranscripts(now = new Date()): Promise<number> {
  const r = await db.recordingSegment.deleteMany({ where: { createdAt: { lt: new Date(now.getTime() - KEEP_DAYS * 86400_000) } } });
  return r.count;
}
