"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { appointmentScope, patientScope, requireUser } from "@/lib/auth";
import { spDateTime } from "@/lib/format";
import crypto from "node:crypto";
import { createAppointments, findConflicts, moveAppointment, PackageError, ScheduleConflictError, type NewAppointment } from "@/lib/scheduling";
import { recurringDates } from "@/lib/recurrence";
import { fmtDate, fmtDateTime } from "@/lib/format";

const NewSchema = z.object({
  patientId: z.string().min(1),
  professionalId: z.string().min(1),
  roomId: z.string().min(1),
  serviceId: z.string().min(1),
  insuranceId: z.string().optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  time: z.string().regex(/^\d{2}:\d{2}$/),
  // Recorrência: a cada N semanas (0 = não repete), dias da semana, quantidade e/ou data limite
  everyWeeks: z.coerce.number().int().refine((n) => [0, 1, 2, 4].includes(n)).default(0),
  count: z.coerce.number().int().min(1).max(104).default(1),
  until: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  onConflict: z.enum(["parar", "pular"]).default("parar"),
  packageId: z.string().optional(),
  compensatesId: z.string().optional(),
  rescheduledFromId: z.string().optional(),
  notes: z.string().optional(),
});

export type ActionResult = { ok: boolean; message: string } | null;

export async function scheduleAppointment(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const user = await requireUser("schedule:write");
  const raw = Object.fromEntries([...form.entries()].filter(([, v]) => v !== ""));
  const parsed = NewSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, message: "Preencha paciente, profissional, sala, serviço, data e hora." };
  const d = parsed.data;
  const single = !!(d.compensatesId || d.rescheduledFromId);
  const weekdays = form.getAll("weekdays").map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6);
  const dates = single ? [d.date] : recurringDates(d.date, { everyWeeks: d.everyWeeks, weekdays, count: d.count, until: d.until });
  const seriesId = dates.length > 1 ? crypto.randomUUID() : null;
  let items: NewAppointment[] = dates.map((date) => ({
    patientId: d.patientId,
    professionalId: d.professionalId,
    roomId: d.roomId,
    serviceId: d.serviceId,
    insuranceId: d.insuranceId,
    startsAt: spDateTime(date, d.time),
    compensatesId: d.compensatesId,
    rescheduledFromId: d.rescheduledFromId,
    notes: d.notes,
    packageId: d.packageId,
    seriesId,
  }));
  let skipped: Date[] = [];
  if (items.length > 1 && d.onConflict === "pular") {
    const busy = await findConflicts(items);
    skipped = items.filter((_, i) => busy.has(i)).map((i) => i.startsAt);
    items = items.filter((_, i) => !busy.has(i));
    if (items.length === 0) return { ok: false, message: "Todos os horários da série estão ocupados. Nada foi agendado." };
  }
  try {
    const created = await createAppointments(items);
    await audit(user.id, "agendar", "Appointment", created[0]?.id, {
      ids: created.map((c) => c.id), ...(seriesId ? { serie: seriesId } : {}), ...(d.packageId ? { pacote: d.packageId } : {}),
      ...(skipped.length ? { puladas: skipped.map((x) => x.toISOString()) } : {}),
    });
    revalidatePath("/agenda");
    revalidatePath(`/pacientes/${d.patientId}`);
    const head = created.length > 1 ? `${created.length} sessões agendadas (até ${fmtDate(created[created.length - 1].startsAt)}).` : "Atendimento agendado.";
    const skip = skipped.length ? ` Puladas por conflito: ${skipped.map(fmtDateTime).join(", ")}.` : "";
    return { ok: true, message: head + skip };
  } catch (err) {
    if (err instanceof ScheduleConflictError) {
      const hint = items.length > 1 ? " Para agendar os outros horários, escolha \"pular datas ocupadas\"." : "";
      return { ok: false, message: `Conflito: ${err.which} ocupado(a) em ${fmtDateTime(err.when)}. Nada foi agendado.${hint}` };
    }
    if (err instanceof PackageError) return { ok: false, message: `${err.message} Nada foi agendado.` };
    throw err;
  }
}

/** Cancela as sessões futuras (ainda não iniciadas) de uma série recorrente, a partir de uma sessão. */
export async function cancelSeries(appointmentId: string): Promise<ActionResult> {
  const user = await requireUser("schedule:write");
  const appt = await db.appointment.findUnique({ where: { id: appointmentId } });
  if (!appt?.seriesId) return { ok: false, message: "Este atendimento não faz parte de uma série." };
  const r = await db.appointment.updateMany({
    where: { seriesId: appt.seriesId, startsAt: { gte: appt.startsAt }, status: { in: ["AGENDADO", "CONFIRMADO"] }, arrivedAt: null },
    data: { status: "CANCELADO" },
  });
  await audit(user.id, "cancelar_serie", "Appointment", appt.id, { serie: appt.seriesId, canceladas: r.count });
  revalidatePath("/");
  revalidatePath("/agenda");
  revalidatePath(`/pacientes/${appt.patientId}`);
  return { ok: true, message: `${r.count} sessão(ões) da série cancelada(s) a partir de ${fmtDate(appt.startsAt)}.` };
}

const TRANSITIONS = ["confirmar", "chegou", "iniciar", "finalizar", "faltou", "cancelar"] as const;
type Transition = (typeof TRANSITIONS)[number];

export async function updateAttendance(form: FormData) {
  const user = await requireUser("attendance:update");
  const id = String(form.get("id"));
  const step = String(form.get("step")) as Transition;
  if (!TRANSITIONS.includes(step)) throw new Error("Ação inválida");
  if (step === "cancelar") await requireUser("schedule:write");
  const appt = await db.appointment.findFirst({ where: { id, ...appointmentScope(user) } });
  if (!appt) throw new Error("Atendimento não encontrado");
  const now = new Date();
  const data = {
    confirmar: { status: "CONFIRMADO" as const },
    chegou: { arrivedAt: now, status: appt.status === "AGENDADO" ? ("CONFIRMADO" as const) : appt.status },
    iniciar: { startedAt: now, arrivedAt: appt.arrivedAt ?? now },
    finalizar: { finishedAt: now, status: "REALIZADO" as const, startedAt: appt.startedAt ?? now },
    faltou: { status: "FALTOU" as const },
    cancelar: { status: "CANCELADO" as const },
  }[step];
  await db.appointment.update({ where: { id }, data });
  await audit(user.id, step, "Appointment", id);
  revalidatePath("/");
  revalidatePath("/agenda");
  revalidatePath(`/pacientes/${appt.patientId}`);
}

const MoveSchema = z.object({
  id: z.string().min(1),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  time: z.string().regex(/^\d{2}:\d{2}$/),
  professionalId: z.string().optional(),
  roomId: z.string().optional(),
});

/** Remarca um atendimento (arrastar na grade ou formulário "Remarcar"), com auditoria do antes e depois. */
export async function rescheduleAppointment(input: {
  id: string; date: string; time: string; professionalId?: string; roomId?: string;
}): Promise<ActionResult> {
  const user = await requireUser("schedule:write");
  const parsed = MoveSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Data ou hora inválida." };
  const d = parsed.data;
  const startsAt = spDateTime(d.date, d.time);
  try {
    const r = await moveAppointment(d.id, { startsAt, professionalId: d.professionalId, roomId: d.roomId });
    await audit(user.id, "remarcar", "Appointment", d.id, { antes: r.before, depois: r.after });
    revalidatePath("/");
    revalidatePath("/agenda");
    revalidatePath(`/pacientes/${r.patientId}`);
    return { ok: true, message: `Remarcado para ${fmtDateTime(startsAt)}.` };
  } catch (err) {
    if (err instanceof ScheduleConflictError) {
      return { ok: false, message: `Não foi possível: ${err.which} já ocupado(a) em ${fmtDateTime(err.when)}.` };
    }
    if (err instanceof Error && err.message.startsWith("Só é possível")) return { ok: false, message: err.message };
    throw err;
  }
}

/** Registra na auditoria que alguém abriu o WhatsApp com uma mensagem para o paciente. */
export async function logWhatsApp(template: string, ref: { appointmentId?: string; patientId?: string }) {
  const user = await requireUser("schedule:read");
  if (ref.appointmentId) {
    const appt = await db.appointment.findFirst({ where: { id: ref.appointmentId, ...appointmentScope(user) }, select: { id: true } });
    if (appt) await audit(user.id, "whatsapp", "Appointment", appt.id, { modelo: template });
  } else if (ref.patientId) {
    const p = await db.patient.findFirst({ where: { id: ref.patientId, ...patientScope(user) }, select: { id: true } });
    if (p) await audit(user.id, "whatsapp", "Patient", p.id, { modelo: template });
  }
}

/** Marca (ou desmarca) que o lembrete da véspera foi enviado pelo WhatsApp. */
export async function markReminder(id: string, sent: boolean): Promise<{ sentAt: string | null; sentBy: string | null }> {
  const user = await requireUser("schedule:write");
  const appt = await db.appointment.findFirst({ where: { id, ...appointmentScope(user) }, select: { id: true } });
  if (!appt) throw new Error("Atendimento não encontrado");
  const data = sent ? { reminderSentAt: new Date(), reminderSentBy: user.name } : { reminderSentAt: null, reminderSentBy: null };
  await db.appointment.update({ where: { id }, data });
  await audit(user.id, sent ? "lembrete_enviado" : "lembrete_desfeito", "Appointment", id);
  revalidatePath("/lembretes");
  revalidatePath("/");
  return { sentAt: data.reminderSentAt?.toISOString() ?? null, sentBy: data.reminderSentBy };
}

/** A recepção tratou o pedido de remarcação feito pelo link (já ligou ou remarcou). */
export async function markReplyHandled(form: FormData) {
  const user = await requireUser("schedule:write");
  const id = String(form.get("id"));
  await db.appointment.update({ where: { id }, data: { replyHandledAt: new Date() } });
  await audit(user.id, "pedido_remarcacao_tratado", "Appointment", id);
  revalidatePath("/");
  revalidatePath("/painel");
}
