"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { appointmentScope, patientScope, requireScheduler, requireUser, type CurrentUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { originForRole, registerStep, STEPS, type Step } from "@/lib/attendance";
import { findFreeSlots, clinicOpen, hoursMap, type FreeSlot } from "@/lib/free-slots";
import { withinHours } from "@/lib/availability";
import { spMinutesOf } from "@/lib/calendar";
import { getOperationSettings } from "@/lib/settings";
import { loadTerms } from "@/lib/pricing";
import crypto from "node:crypto";
import { conflictsFor, createAppointments, findConflicts, moveAppointment, PackageError, ScheduleConflictError, type NewAppointment } from "@/lib/scheduling";
import { recurringDates } from "@/lib/recurrence";
import { brl, fmtDate, fmtDateTime, fmtTime, spDateTime } from "@/lib/format";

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
  // Encaixe por cima de outro horário ou bloqueio: quem autorizou e por quê
  encaixe: z.literal("1").optional(),
  authorizedBy: z.string().trim().max(120).optional(),
  overbookReason: z.string().trim().max(200).optional(),
});

export type ActionResult = { ok: boolean; message: string } | null;

/**
 * Quem autoriza o encaixe: proprietário, administrador e o profissional (na própria agenda) autorizam ao marcar.
 * A secretária informa quem autorizou, e só vale o profissional da agenda, um administrador ou o proprietário.
 */
async function overbookAuthorizer(user: CurrentUser, professionalId: string, named?: string): Promise<string | null> {
  if (can(user.role, "schedule:overbook")) return user.name;
  if (!named) return null;
  const [pro, manager] = await Promise.all([
    db.professional.findFirst({ where: { id: professionalId, name: named }, select: { id: true } }),
    db.user.findFirst({ where: { name: named, active: true, role: { in: ["PROPRIETARIO", "ADMINISTRADOR"] } }, select: { id: true } }),
  ]);
  return pro || manager ? named : null;
}

const NOT_YOURS = "Você só pode agendar e alterar a sua própria agenda.";

export async function scheduleAppointment(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const { user, ownProfessionalId } = await requireScheduler();
  const raw = Object.fromEntries([...form.entries()].filter(([, v]) => v !== ""));
  const parsed = NewSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, message: "Preencha paciente, profissional, sala, serviço, data e hora." };
  const d = parsed.data;
  if (ownProfessionalId) {
    if (d.professionalId !== ownProfessionalId) return { ok: false, message: NOT_YOURS };
    const patient = await db.patient.findFirst({ where: { id: d.patientId, ...patientScope(user) }, select: { id: true } });
    if (!patient) return { ok: false, message: "Este paciente não está vinculado a você. Peça à recepção para agendar." };
    const refs = [d.compensatesId, d.rescheduledFromId].filter((x): x is string => !!x);
    if (refs.length && (await db.appointment.count({ where: { id: { in: refs }, professionalId: ownProfessionalId } })) !== refs.length) {
      return { ok: false, message: NOT_YOURS };
    }
  }
  const single = !!(d.compensatesId || d.rescheduledFromId || d.encaixe);
  let overbook: NewAppointment["overbook"] = null;
  if (d.encaixe) {
    const authorizedBy = await overbookAuthorizer(user, d.professionalId, d.authorizedBy);
    if (!authorizedBy) return { ok: false, message: "Informe quem autorizou o encaixe: o profissional, um administrador ou o proprietário." };
    overbook = { authorizedBy, reason: d.overbookReason };
  }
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
    overbook,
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
      ...(overbook ? { encaixe: true, autorizadoPor: overbook.authorizedBy, motivo: overbook.reason ?? null, sobreposto: created[0]?.overbooked ?? false } : {}),
      ...(skipped.length ? { puladas: skipped.map((x) => x.toISOString()) } : {}),
    });
    revalidatePath("/agenda");
    revalidatePath(`/pacientes/${d.patientId}`);
    const head = created.length > 1 ? `${created.length} sessões agendadas (até ${fmtDate(created[created.length - 1].startsAt)}).` : overbook ? "Encaixe agendado." : "Atendimento agendado.";
    const skip = skipped.length ? ` Puladas por conflito: ${skipped.map(fmtDateTime).join(", ")}.` : "";
    return { ok: true, message: head + skip };
  } catch (err) {
    if (err instanceof ScheduleConflictError) {
      const hint = items.length > 1 ? " Para agendar os outros horários, escolha \"pular datas ocupadas\"." : " Escolha outro horário ou marque como encaixe.";
      return { ok: false, message: `Conflito em ${fmtDateTime(err.when)}: ${err.message}. Nada foi agendado.${hint}` };
    }
    if (err instanceof PackageError) return { ok: false, message: `${err.message} Nada foi agendado.` };
    throw err;
  }
}

/** Cancela as sessões futuras (ainda não iniciadas) de uma série recorrente, a partir de uma sessão. */
export async function cancelSeries(appointmentId: string): Promise<ActionResult> {
  const { user, ownProfessionalId } = await requireScheduler();
  const appt = await db.appointment.findUnique({ where: { id: appointmentId } });
  if (ownProfessionalId && appt?.professionalId !== ownProfessionalId) return { ok: false, message: NOT_YOURS };
  if (!appt?.seriesId) return { ok: false, message: "Este atendimento não faz parte de uma série." };
  const r = await db.appointment.updateMany({
    where: { seriesId: appt.seriesId, ...(ownProfessionalId ? { professionalId: ownProfessionalId } : {}), startsAt: { gte: appt.startsAt }, status: { in: ["AGENDADO", "CONFIRMADO"] }, arrivedAt: null },
    data: { status: "CANCELADO" },
  });
  await audit(user.id, "cancelar_serie", "Appointment", appt.id, { serie: appt.seriesId, canceladas: r.count });
  revalidatePath("/");
  revalidatePath("/agenda");
  revalidatePath(`/pacientes/${appt.patientId}`);
  return { ok: true, message: `${r.count} sessão(ões) da série cancelada(s) a partir de ${fmtDate(appt.startsAt)}.` };
}

export async function updateAttendance(form: FormData) {
  const user = await requireUser("attendance:update");
  const id = String(form.get("id"));
  const step = String(form.get("step")) as Step;
  if (!STEPS.includes(step)) throw new Error("Ação inválida");
  if (step === "cancelar") await requireScheduler();
  const appt = await db.appointment.findFirst({ where: { id, ...appointmentScope(user) }, select: { patientId: true } });
  if (!appt) throw new Error("Atendimento não encontrado");
  await registerStep(id, step, { userId: user.id, origin: originForRole(user.role) });
  revalidatePath("/");
  revalidatePath("/agenda");
  revalidatePath("/faltas");
  revalidatePath(`/pacientes/${appt.patientId}`);
}

const CheckSchema = z.object({
  professionalId: z.string().min(1),
  roomId: z.string().min(1),
  serviceId: z.string().min(1),
  insuranceId: z.string().optional(),
  patientId: z.string().optional(),
  packageId: z.string().optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  time: z.string().regex(/^\d{2}:\d{2}$/),
  ignoreId: z.string().optional(),
});

export type SlotCheck = {
  durationMin: number;
  ends: string;
  /** Impedem o agendamento (só um encaixe autorizado passa por cima) */
  conflicts: string[];
  /** Avisos que não impedem: fora da jornada, sem preço na tabela, falta autorização, faltas recorrentes */
  warnings: string[];
  freeRooms: { id: string; name: string }[];
  /** "R$ 80,00 · tabela do convênio" (só para quem recebe no caixa) */
  price: string | null;
};

/** Confere, enquanto a pessoa preenche o agendamento, se profissional, sala e paciente estão livres. */
export async function checkSlot(input: z.input<typeof CheckSchema>): Promise<SlotCheck | null> {
  const { user, ownProfessionalId } = await requireScheduler();
  const parsed = CheckSchema.safeParse(input);
  if (!parsed.success) return null;
  const d = parsed.data;
  if (ownProfessionalId && d.professionalId !== ownProfessionalId) return null;
  const [service, professional, insurance, settings, rooms] = await Promise.all([
    db.service.findUnique({ where: { id: d.serviceId } }),
    db.professional.findUnique({ where: { id: d.professionalId }, include: { workingHours: true } }),
    d.insuranceId ? db.insuranceProvider.findUnique({ where: { id: d.insuranceId }, include: { contract: true } }) : null,
    getOperationSettings(),
    db.room.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  if (!service || !professional) return null;
  const terms = (await loadTerms(db, [d]))(d);
  const startsAt = spDateTime(d.date, d.time);
  const endsAt = new Date(startsAt.getTime() + terms.durationMin * 60_000);
  const slot = { professionalId: d.professionalId, patientId: d.patientId, startsAt, endsAt };
  const conflicts = await conflictsFor(db, { ...slot, roomId: d.roomId }, d.ignoreId);
  const allowed = rooms.filter((r) => !service.roomIds.length || service.roomIds.includes(r.id));
  let freeRooms: SlotCheck["freeRooms"] = [];
  if (conflicts.some((c) => c.which === "sala" || c.which === "bloqueio")) {
    const checks = await Promise.all(allowed.map((r) => conflictsFor(db, { ...slot, roomId: r.id }, d.ignoreId)));
    freeRooms = allowed.filter((_, i) => checks[i].length === 0);
  }

  const warnings: string[] = [];
  const startMin = spMinutesOf(startsAt);
  const endMin = startMin + terms.durationMin;
  if (!withinHours(hoursMap(professional.workingHours), d.date, { startMin, endMin }, clinicOpen())) warnings.push(`Fora do horário de atendimento de ${professional.name}.`);
  if (service.roomIds.length && !service.roomIds.includes(d.roomId)) warnings.push(`${service.name} costuma ser feito em: ${allowed.map((r) => r.name).join(", ") || "outra sala"}.`);
  if (insurance) {
    if (terms.source === "CONVENIO_SEM_TABELA") warnings.push(`${service.name} não está na tabela de preços de ${insurance.name}: vale o preço e a duração do particular.`);
    const needsAuth = terms.requiresAuthorization ?? insurance.contract?.requiresAuthorization ?? false;
    if (needsAuth && !d.packageId) warnings.push(`${insurance.name} exige autorização para este serviço. Registre as sessões autorizadas na ficha do paciente.`);
  }
  if (d.patientId) {
    const absences = await db.appointment.count({
      where: { patientId: d.patientId, status: "FALTOU", startsAt: { gte: new Date(Date.now() - settings.absenceDays * 86_400_000) } },
    });
    if (absences >= settings.absenceLimit) warnings.push(`Faltas recorrentes: ${absences} nos últimos ${settings.absenceDays} dias.`);
  }
  const seesPrice = can(user.role, "cashier:receive");
  return {
    durationMin: terms.durationMin, ends: fmtTime(endsAt), conflicts: conflicts.map((c) => c.text), warnings, freeRooms,
    price: seesPrice ? `${brl(terms.priceCents)} · ${terms.source === "CONVENIO" ? `tabela ${insurance?.name}` : "tabela particular"}` : null,
  };
}

const SuggestSchema = z.object({
  serviceId: z.string().min(1),
  insuranceId: z.string().optional(),
  professionalId: z.string().optional(),
  patientId: z.string().optional(),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  period: z.enum(["MANHA", "TARDE", "NOITE"]).optional(),
  ignoreAppointmentId: z.string().optional(),
});

/** Melhores horários livres, cruzando profissional, sala, bloqueios e duração do serviço. */
export async function suggestTimes(input: z.input<typeof SuggestSchema>): Promise<FreeSlot[]> {
  const { ownProfessionalId } = await requireScheduler();
  const parsed = SuggestSchema.safeParse(input);
  if (!parsed.success) return [];
  return findFreeSlots({ ...parsed.data, professionalId: ownProfessionalId ?? parsed.data.professionalId, days: 21, limit: 9 });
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
  const { user, ownProfessionalId } = await requireScheduler();
  const parsed = MoveSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Data ou hora inválida." };
  const d = parsed.data;
  if (ownProfessionalId) {
    const mine = await db.appointment.findFirst({ where: { id: d.id, professionalId: ownProfessionalId }, select: { id: true } });
    if (!mine || (d.professionalId && d.professionalId !== ownProfessionalId)) return { ok: false, message: NOT_YOURS };
  }
  const startsAt = spDateTime(d.date, d.time);
  try {
    const r = await moveAppointment(d.id, { startsAt, professionalId: d.professionalId, roomId: d.roomId });
    await audit(user.id, "remarcar", "Appointment", d.id, { antes: r.before, depois: r.after });
    revalidatePath("/");
    revalidatePath("/agenda");
    revalidatePath(`/pacientes/${r.patientId}`);
    const again = r.before.startsAt !== r.after.startsAt ? " Peça a confirmação de novo para o novo horário." : "";
    return { ok: true, message: `Remarcado para ${fmtDateTime(startsAt)}.${again}` };
  } catch (err) {
    if (err instanceof ScheduleConflictError) {
      return { ok: false, message: `Não foi possível em ${fmtDateTime(err.when)}: ${err.message}.` };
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
