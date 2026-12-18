"use server";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { readSurveyToken } from "@/lib/confirm-link";
import { surveyOpen } from "@/lib/survey";

/** Nota da pesquisa de satisfação. Sem login: o código assinado no link é a autorização. */
export async function answerSurvey(form: FormData) {
  const token = String(form.get("token") ?? "");
  const id = readSurveyToken(token);
  const score = Number(form.get("nota"));
  if (!id || !Number.isInteger(score) || score < 0 || score > 10) return;
  const appt = await db.appointment.findUnique({ where: { id }, select: { id: true, status: true, startsAt: true, npsAt: true } });
  if (!appt || !surveyOpen(appt)) return;
  const comment = String(form.get("comentario") ?? "").trim().slice(0, 500) || null;
  await db.appointment.update({ where: { id }, data: { npsScore: score, npsComment: comment, npsAt: appt.npsAt ?? new Date() } });
  await audit(null, "paciente_avaliou", "Appointment", id, { nota: score });
  revalidatePath(`/a/${token}`);
  revalidatePath("/oportunidades");
}
