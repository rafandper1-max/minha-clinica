"use server";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { readConfirmToken } from "@/lib/confirm-link";
import { confirmAppointment } from "@/lib/attendance";
import { canAnswer } from "@/lib/patient-reply";

/** Resposta do paciente pelo link do WhatsApp. Sem login: o código assinado no link é a autorização. */
export async function answerAppointment(form: FormData) {
  const token = String(form.get("token") ?? "");
  const choice = String(form.get("resposta") ?? "");
  const id = readConfirmToken(token);
  if (!id || (choice !== "confirmar" && choice !== "remarcar")) return;
  const appt = await db.appointment.findUnique({ where: { id } });
  if (!appt || !canAnswer(appt)) return;
  const now = new Date();
  await db.appointment.update({
    where: { id },
    data:
      choice === "confirmar"
        ? { patientReply: "CONFIRMOU", patientReplyAt: now, replyHandledAt: null }
        : { patientReply: "REMARCAR", patientReplyAt: now, replyHandledAt: null },
  });
  if (choice === "confirmar") await confirmAppointment(id, { origin: "LINK_PACIENTE" }, now);
  await audit(null, choice === "confirmar" ? "paciente_confirmou_link" : "paciente_pediu_remarcacao", "Appointment", id);
  revalidatePath("/");
  revalidatePath("/lembretes");
  revalidatePath("/agenda");
  revalidatePath(`/c/${token}`);
}
