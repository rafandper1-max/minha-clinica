"use server";
/** Bloqueios de agenda e jornada dos profissionais. Cada alteração guarda o usuário e vai para a auditoria. */
import crypto from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { audit, changes } from "@/lib/audit";
import { requireScheduler } from "@/lib/auth";
import { addDays, fmtDateTime, spDateTime } from "@/lib/format";
import { parseHM } from "@/lib/calendar";
import { lockSchedule } from "@/lib/scheduling";

export type BlockState = { ok: boolean; message: string } | null;

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Informe a data");
const time = z.string().regex(/^\d{2}:\d{2}$/);
const BlockSchema = z.object({
  id: z.string().optional(),
  // "clinica", "p:<profissional>" ou "s:<sala>"
  target: z.string().regex(/^(clinica|[ps]:.+)$/, "Escolha o que bloquear"),
  startDate: date,
  startTime: time.optional(),
  endDate: date,
  endTime: time.optional(),
  allDay: z.literal("1").optional(),
  repeatUntil: date.optional(),
  reason: z.string({ message: "Informe o motivo" }).trim().min(2, "Informe o motivo").max(120),
});

const NOT_YOURS = "Você só pode bloquear a sua própria agenda.";
const refresh = () => {
  revalidatePath("/agenda");
  revalidatePath("/bloqueios");
};

export async function saveBlock(_prev: BlockState, form: FormData): Promise<BlockState> {
  const { user, ownProfessionalId } = await requireScheduler();
  const parsed = BlockSchema.safeParse(Object.fromEntries([...form.entries()].filter(([, v]) => v !== "")));
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Dados inválidos" };
  const d = parsed.data;
  const professionalId = d.target.startsWith("p:") ? d.target.slice(2) : null;
  const roomId = d.target.startsWith("s:") ? d.target.slice(2) : null;
  if (ownProfessionalId && professionalId !== ownProfessionalId) return { ok: false, message: NOT_YOURS };
  if (!d.allDay && (!d.startTime || !d.endTime)) return { ok: false, message: "Informe o horário de início e de fim, ou marque dia inteiro." };
  const startsAt = spDateTime(d.startDate, d.allDay ? "00:00" : d.startTime!);
  const endsAt = d.allDay ? spDateTime(addDays(d.endDate, 1), "00:00") : spDateTime(d.endDate, d.endTime!);
  if (endsAt <= startsAt) return { ok: false, message: "O fim precisa ser depois do início." };
  if (endsAt.getTime() - startsAt.getTime() > 366 * 86_400_000) return { ok: false, message: "O bloqueio pode ter no máximo um ano." };
  if (professionalId && !(await db.professional.findUnique({ where: { id: professionalId } }))) return { ok: false, message: "Profissional não encontrado." };
  if (roomId && !(await db.room.findUnique({ where: { id: roomId } }))) return { ok: false, message: "Sala não encontrada." };
  const data = { professionalId, roomId, startsAt, endsAt, reason: d.reason };

  const periods = [{ startsAt, endsAt }];
  if (d.id) {
    const before = await db.scheduleBlock.findFirst({ where: { id: d.id, removedAt: null } });
    if (!before) return { ok: false, message: "Bloqueio não encontrado." };
    if (ownProfessionalId && before.professionalId !== ownProfessionalId) return { ok: false, message: NOT_YOURS };
    await db.$transaction(async (tx) => {
      await lockSchedule(tx);
      await tx.scheduleBlock.update({ where: { id: before.id }, data: { ...data, updatedByName: user.name } });
    });
    await audit(user.id, "editar", "ScheduleBlock", before.id, changes(before, data, ["professionalId", "roomId", "startsAt", "endsAt", "reason"]));
  } else {
    if (d.repeatUntil) {
      if (endsAt.getTime() - startsAt.getTime() > 7 * 86_400_000) return { ok: false, message: "Para repetir toda semana, o bloqueio precisa ter menos de 7 dias." };
      for (let day = addDays(d.startDate, 7), n = 1; day <= d.repeatUntil && n < 104; day = addDays(day, 7), n++) {
        const shift = n * 7 * 86_400_000;
        periods.push({ startsAt: new Date(startsAt.getTime() + shift), endsAt: new Date(endsAt.getTime() + shift) });
      }
    }
    const seriesId = periods.length > 1 ? crypto.randomUUID() : null;
    const first = await db.$transaction(async (tx) => {
      await lockSchedule(tx);
      const rows = await tx.scheduleBlock.createManyAndReturn({
        data: periods.map((p) => ({ ...data, ...p, seriesId, createdById: user.id, createdByName: user.name })),
        select: { id: true, startsAt: true },
      });
      return rows.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())[0];
    });
    await audit(user.id, "bloquear", "ScheduleBlock", first.id, {
      motivo: d.reason, inicio: startsAt.toISOString(), fim: endsAt.toISOString(), alvo: d.target, ...(seriesId ? { serie: seriesId, repeticoes: periods.length } : {}),
    });
  }
  // Atendimentos já marcados no período continuam: a recepção decide o que fazer com cada um
  const affected = await db.appointment.findMany({
    where: {
      status: { in: ["AGENDADO", "CONFIRMADO"] },
      ...(professionalId ? { professionalId } : {}), ...(roomId ? { roomId } : {}),
      OR: periods.map((p) => ({ startsAt: { lt: p.endsAt }, endsAt: { gt: p.startsAt } })),
    },
    include: { patient: { select: { name: true } } },
    orderBy: { startsAt: "asc" },
  });
  refresh();
  const head = periods.length > 1 ? `${periods.length} bloqueios criados.` : d.id ? "Bloqueio alterado." : "Horário bloqueado.";
  const tail = affected.length
    ? ` Atenção: ${affected.length} atendimento(s) já marcado(s) neste período continuam na agenda. Remarque: ${affected.slice(0, 5).map((a) => `${a.patient.name} (${fmtDateTime(a.startsAt)})`).join(", ")}${affected.length > 5 ? "…" : ""}`
    : "";
  return { ok: true, message: head + tail };
}

/** Remove um bloqueio (ou ele e os seguintes da série). O registro fica guardado, com quem removeu. */
export async function removeBlock(id: string, scope: "um" | "seguintes"): Promise<BlockState> {
  const { user, ownProfessionalId } = await requireScheduler();
  const b = await db.scheduleBlock.findFirst({ where: { id, removedAt: null } });
  if (!b) return { ok: false, message: "Bloqueio não encontrado." };
  if (ownProfessionalId && b.professionalId !== ownProfessionalId) return { ok: false, message: NOT_YOURS };
  const series = scope === "seguintes" && b.seriesId;
  const r = await db.scheduleBlock.updateMany({
    where: {
      removedAt: null,
      ...(series ? { seriesId: b.seriesId, startsAt: { gte: b.startsAt }, ...(ownProfessionalId ? { professionalId: ownProfessionalId } : {}) } : { id }),
    },
    data: { removedAt: new Date(), removedByName: user.name },
  });
  await audit(user.id, "desbloquear", "ScheduleBlock", id, { motivo: b.reason, removidos: r.count, ...(series ? { serie: b.seriesId } : {}) });
  refresh();
  return { ok: true, message: r.count > 1 ? `${r.count} bloqueios removidos.` : "Bloqueio removido." };
}

/** Jornada do profissional: até dois períodos por dia (campos d<dia>-<n>-i e d<dia>-<n>-f). Tudo vazio = horário da clínica. */
export async function saveWorkingHours(_prev: BlockState, form: FormData): Promise<BlockState> {
  const { user, ownProfessionalId } = await requireScheduler();
  const professionalId = String(form.get("professionalId") ?? "");
  if (ownProfessionalId && professionalId !== ownProfessionalId) return { ok: false, message: "Você só pode alterar o seu próprio horário." };
  const pro = await db.professional.findUnique({ where: { id: professionalId }, include: { workingHours: true } });
  if (!pro) return { ok: false, message: "Profissional não encontrado." };
  const rows: { professionalId: string; weekday: number; startMin: number; endMin: number }[] = [];
  for (let wd = 0; wd < 7; wd++) {
    const day = [1, 2].flatMap((n) => {
      const i = String(form.get(`d${wd}-${n}-i`) ?? "");
      const f = String(form.get(`d${wd}-${n}-f`) ?? "");
      return i || f ? [{ i, f }] : [];
    });
    for (const p of day) {
      if (!time.safeParse(p.i).success || !time.safeParse(p.f).success) return { ok: false, message: "Preencha o início e o fim de cada período." };
      if (parseHM(p.f) <= parseHM(p.i)) return { ok: false, message: "O fim do período precisa ser depois do início." };
      if (rows.some((r) => r.weekday === wd && parseHM(p.i) < r.endMin && parseHM(p.f) > r.startMin)) return { ok: false, message: "Os dois períodos do mesmo dia se sobrepõem." };
      rows.push({ professionalId, weekday: wd, startMin: parseHM(p.i), endMin: parseHM(p.f) });
    }
  }
  await db.$transaction([db.workingHour.deleteMany({ where: { professionalId } }), db.workingHour.createMany({ data: rows })]);
  const text = (l: { weekday: number; startMin: number; endMin: number }[]) => l.map((h) => `${h.weekday}:${h.startMin}-${h.endMin}`).sort().join(" ") || "horário da clínica";
  await audit(user.id, "editar", "Professional", professionalId, { jornada: { de: text(pro.workingHours), para: text(rows) } });
  refresh();
  return { ok: true, message: rows.length ? `Horário de ${pro.name} salvo.` : `${pro.name} volta a seguir o horário da clínica.` };
}
