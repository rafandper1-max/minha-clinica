import { confirmLinkBuilder } from "@/lib/confirm-link";
import { SectionTabs } from "@/components/section-tabs";
import { agendaTabs } from "@/lib/navigation";
import { db } from "@/lib/db";
import { appointmentScope, patientScope, requireUser } from "@/lib/auth";
import { can, canSchedule } from "@/lib/permissions";
import { ORIGIN_CONFIRM_LABEL } from "@/lib/attendance";
import { splitByDay } from "@/lib/availability";
import { isParticular } from "@/lib/pricing";
import { getOperationSettings } from "@/lib/settings";
import { arrivalLink } from "@/lib/whatsapp";
import { getClient } from "@/lib/branding";
import { dayRangeSP, fmtDate, fmtDateTime, fmtDay, fmtTime, todaySP } from "@/lib/format";
import { fmtHM, parseHM, spDateOf, spMinutesOf, viewRange, type CalendarView, type ColorBy, type GroupBy } from "@/lib/calendar";
import { formatCpf } from "@/lib/cpf";
import { pickWhatsApp } from "@/lib/whatsapp";
import { formatPhone } from "@/lib/contacts";
import { CalendarBoard } from "./calendar-board";
import { PACKAGE_APPTS, packageBalance, packageLight } from "@/lib/packages";

function packageLine(p: { sessionsTotal: number; noShowConsumes: boolean; origin: string; authorization: string | null; plan: { name: string } | null } & { appointments: Parameters<typeof packageBalance>[2] }) {
  const b = packageBalance(p.sessionsTotal, p.noShowConsumes, p.appointments);
  const name = p.plan?.name ?? (p.origin === "CONVENIO" ? `Autorização do convênio${p.authorization ? ` nº ${p.authorization}` : ""}` : "Pacote");
  return `${name} · ${b.used} usada(s), ${b.scheduled} agendada(s), ${b.available} livre(s) de ${b.total}`;
}
import type { CalBlock, CalendarProps, CalEvent } from "./types";

export const metadata = { title: "Agenda" };

type Search = {
  data?: string; v?: string; por?: string; cor?: string; prof?: string; sala?: string; cancelados?: string;
  paciente?: string; compensa?: string; reagenda?: string; pacote?: string; novo?: string;
};

const pick = <T extends string>(value: string | undefined, allowed: readonly T[], fallback: T): T =>
  allowed.includes(value as T) ? (value as T) : fallback;

export default async function Agenda({ searchParams }: { searchParams: Promise<Search> }) {
  const user = await requireUser("schedule:read");
  const sp = await searchParams;
  const client = getClient();
  const cfg = client.agenda;
  const today = todaySP();
  const date = sp.data && /^\d{4}-\d{2}-\d{2}$/.test(sp.data) ? sp.data : today;
  const view = pick<CalendarView>(sp.v, ["dia", "semana", "mes"], "dia");
  const groupBy = pick<GroupBy>(sp.por, ["prof", "sala"], "prof");
  const colorBy = pick<ColorBy>(sp.cor, ["especialidade", "profissional", "status"], "especialidade");
  const showCancelled = sp.cancelados === "1";
  const { from, to, days } = viewRange(view, date);

  // Profissional sem acesso a todos os pacientes vê só a própria agenda
  const ownOnly = !can(user.role, "patients:read-all");
  const filterProf = ownOnly ? (user.professional?.id ?? "") : (sp.prof ?? "");
  const filterRoom = sp.sala ?? "";

  const [rooms, professionals, specialties, appts, blockRows, limits] = await Promise.all([
    db.room.findMany({ where: { active: true }, orderBy: { name: "asc" } }),
    db.professional.findMany({
      where: { active: true, ...(ownOnly ? { id: filterProf || "__nenhum__" } : {}) },
      include: { specialty: true, workingHours: true },
      orderBy: { name: "asc" },
    }),
    db.specialty.findMany({ orderBy: { name: "asc" } }),
    db.appointment.findMany({
      where: {
        startsAt: { gte: dayRangeSP(from).start, lt: dayRangeSP(to).start },
        status: showCancelled ? { not: "REAGENDADO" } : { notIn: ["CANCELADO", "REAGENDADO"] },
        ...(filterProf ? { professionalId: filterProf } : {}),
        ...(filterRoom ? { roomId: filterRoom } : {}),
        ...appointmentScope(user),
      },
      include: {
        patient: { include: { contacts: true, guardians: true } },
        professional: { include: { specialty: true } }, room: true, service: true, insurance: true, confirmedBy: { select: { name: true } },
        package: { include: { ...PACKAGE_APPTS, plan: true } },
      },
      orderBy: { startsAt: "asc" },
    }),
    db.scheduleBlock.findMany({
      where: {
        removedAt: null, startsAt: { lt: dayRangeSP(to).start }, endsAt: { gt: dayRangeSP(from).start },
        // Profissional vê os próprios bloqueios, os das salas e os da clínica toda
        ...(ownOnly || filterProf ? { OR: [{ professionalId: filterProf || "__nenhum__" }, { professionalId: null }] } : {}),
      },
      include: { professional: { select: { name: true } }, room: { select: { name: true } } },
      orderBy: { startsAt: "asc" },
    }),
    getOperationSettings(),
  ]);
  const expired = (d: Date | null) => !!d && d.toISOString().slice(0, 10) < today;
  const seesAll = can(user.role, "schedule:write");

  const confirmLink = await confirmLinkBuilder();
  const events: CalEvent[] = appts.map((a) => {
    const wa = pickWhatsApp(a.patient.contacts, a.patient.guardians);
    const startMin = spMinutesOf(a.startsAt);
    const sameDay = spDateOf(a.endsAt) === spDateOf(a.startsAt);
    return {
      id: a.id,
      date: spDateOf(a.startsAt),
      startMin,
      endMin: sameDay ? spMinutesOf(a.endsAt) : 24 * 60,
      status: a.status,
      kind: a.kind,
      patientId: a.patientId,
      patientName: a.patient.name,
      patientAlert: a.patient.alerts,
      professionalId: a.professionalId,
      professionalName: a.professional.name,
      professionalColor: a.professional.color,
      specialtyName: a.professional.specialty.name,
      specialtyColor: a.professional.specialty.color,
      roomId: a.roomId,
      roomName: a.room.name,
      serviceName: a.service.name,
      insuranceName: a.insurance?.name ?? null,
      notes: a.notes,
      arrivedAt: a.arrivedAt?.toISOString() ?? null,
      startedAt: a.startedAt?.toISOString() ?? null,
      finishedAt: a.finishedAt?.toISOString() ?? null,
      phone: wa?.phone ?? null,
      phoneTo: wa?.to ?? null,
      seriesId: a.seriesId,
      packageLabel: a.package ? packageLine(a.package) : null,
      packageLight: a.package ? packageLight(packageBalance(a.package.sessionsTotal, a.package.noShowConsumes, a.package.appointments), limits, expired(a.package.expiresOn)) : null,
      overbooked: a.overbooked,
      overbookInfo: a.overbookedBy ? `autorizado por ${a.overbookedBy}${a.overbookReason ? `: ${a.overbookReason}` : ""}` : null,
      confirmation: a.confirmedAt && a.confirmationOrigin
        ? [fmtDateTime(a.confirmedAt), ORIGIN_CONFIRM_LABEL[a.confirmationOrigin], a.confirmedBy?.name].filter(Boolean).join(" · ")
        : null,
      notifyProfessional: seesAll && a.arrivedAt && !a.startedAt && a.professional.phone
        ? arrivalLink(a.professional.phone, { paciente: a.patient.name, hora: fmtHM(startMin), sala: a.room.name })
        : null,
      confirmLink: confirmLink(a.id),
      patientReply: a.replyHandledAt ? null : a.patientReply,
    };
  });

  const blocks: CalBlock[] = blockRows.map((b) => {
    const days = splitByDay(b.startsAt, b.endsAt);
    const allDay = days.every((d) => d.startMin === 0 && d.endMin === 24 * 60);
    return {
      id: b.id, professionalId: b.professionalId, roomId: b.roomId, reason: b.reason,
      who: b.professional?.name ?? b.room?.name ?? "Clínica toda",
      startDate: days[0].date, startTime: fmtHM(spMinutesOf(b.startsAt)),
      endDate: allDay ? days[days.length - 1].date : spDateOf(b.endsAt), endTime: fmtHM(spMinutesOf(b.endsAt)),
      allDay, series: !!b.seriesId, createdBy: b.createdByName, updatedBy: b.updatedByName,
      days: days.filter((d) => d.date >= from && d.date < to),
    };
  });

  // A grade se estende se houver atendimento fora do horário configurado
  let start = parseHM(cfg.inicio);
  let end = parseHM(cfg.fim);
  for (const e of events) {
    start = Math.min(start, Math.floor(e.startMin / 60) * 60);
    end = Math.max(end, Math.ceil(e.endMin / 60) * 60);
  }

  const canWrite = canSchedule(user.role) && (seesAll || !!user.professional?.active);
  let form: CalendarProps["form"] = null;
  if (canWrite) {
    const [patients, services, providers] = await Promise.all([
      db.patient.findMany({
        where: { ...patientScope(user), active: true },
        select: {
          id: true, name: true, cpf: true, birthDate: true,
          contacts: { select: { kind: true, value: true } }, guardians: { select: { name: true, phone: true, isLegal: true } },
        },
        orderBy: { name: "asc" },
      }),
      db.service.findMany({ where: { active: true, kind: { not: "PRODUTO" } }, include: { specialty: true }, orderBy: { name: "asc" } }),
      db.insuranceProvider.findMany({ where: { active: true }, orderBy: { name: "asc" } }),
    ]);
    const openPackages = await db.sessionPackage.findMany({
      where: { status: "ATIVO", patient: { ...patientScope(user), active: true } },
      include: { ...PACKAGE_APPTS, service: true, plan: true, insurance: true },
      orderBy: { startsOn: "asc" },
    });
    const ref = sp.compensa ?? sp.reagenda;
    const refAppt = ref ? await db.appointment.findFirst({ where: { id: ref, ...appointmentScope(user) } }) : null;
    const managers = can(user.role, "schedule:overbook")
      ? null
      : (await db.user.findMany({ where: { active: true, role: { in: ["PROPRIETARIO", "ADMINISTRADOR"] } }, select: { name: true }, orderBy: { name: "asc" } })).map((u) => u.name);
    form = {
      patients: patients.map((p) => ({
        id: p.id,
        name: p.name,
        phone: pickWhatsApp(p.contacts, p.guardians)?.phone ?? null,
        phoneTo: pickWhatsApp(p.contacts, p.guardians)?.to ?? null,
        hint: [
          pickWhatsApp(p.contacts, p.guardians)?.phone ? formatPhone(pickWhatsApp(p.contacts, p.guardians)!.phone) : null,
          p.cpf && `CPF ${formatCpf(p.cpf)}`,
          p.birthDate && `nasc. ${fmtDay(p.birthDate)}`,
        ].filter(Boolean).join(" · "),
      })),
      canCreatePatient: canWrite,
      overbookManagers: managers,
      services: services.map((s) => ({ id: s.id, name: `${s.name} · ${s.specialty.name} (${s.durationMin} min)`, durationMin: s.durationMin, specialty: s.specialty.name })),
      providers: providers.filter((p) => !isParticular(p.name)).map((p) => ({ id: p.id, name: p.name })),
      packages: openPackages.flatMap((p) => {
        const b = packageBalance(p.sessionsTotal, p.noShowConsumes, p.appointments);
        const expires = p.expiresOn ? p.expiresOn.toISOString().slice(0, 10) : null;
        const isExpired = expired(p.expiresOn);
        // Pacote antigo sem saldo não aparece se o paciente já tem outro mais novo do mesmo serviço
        if ((b.available === 0 || isExpired) && openPackages.some((x) => x.patientId === p.patientId && x.serviceId === p.serviceId && x.createdAt > p.createdAt)) return [];
        const name = p.plan?.name ?? (p.origin === "CONVENIO" ? `Autorização ${p.insurance?.name ?? "convênio"}${p.authorization ? ` nº ${p.authorization}` : ""}` : `Pacote ${p.service.name}`);
        return [{
          id: p.id, patientId: p.patientId, serviceId: p.serviceId, professionalId: p.professionalId, insuranceId: p.insuranceId,
          label: `${name} · ${b.available} livre(s) de ${b.total}${expires ? ` · vence ${fmtDay(p.expiresOn!)}` : ""}`,
          available: isExpired ? 0 : b.available, total: b.total, expiresOn: expires, light: packageLight(b, limits, isExpired), expired: isExpired,
        }];
      }),
      // ?novo=1 (atalho da busca rápida e do Hoje) abre o "Novo agendamento" direto
      preset:
        sp.paciente || refAppt || sp.novo
          ? {
              patientId: sp.paciente ?? refAppt?.patientId,
              professionalId: refAppt?.professionalId,
              roomId: refAppt?.roomId,
              serviceId: refAppt?.serviceId,
              insuranceId: refAppt?.insuranceId ?? undefined,
              compensatesId: sp.compensa,
              rescheduledFromId: sp.reagenda,
              packageId: refAppt?.packageId ?? sp.pacote ?? undefined,
              label: refAppt
                ? `${sp.compensa ? "Encaixe para repor a falta" : "Reagendando o atendimento"} de ${fmtDate(refAppt.startsAt)} ${fmtTime(refAppt.startsAt)}`
                : undefined,
            }
          : undefined,
    };
  }

  const props: CalendarProps = {
    view, date, today, groupBy, colorBy, filterProf: ownOnly ? "" : filterProf, filterRoom, showCancelled, days,
    hours: { start, end, step: cfg.intervaloMin, showSat: cfg.sabado, showSun: cfg.domingo },
    events,
    blocks,
    hoursByProfessional: Object.fromEntries(professionals.filter((p) => p.workingHours.length).map((p) => [p.id, p.workingHours.map((h) => ({ weekday: h.weekday, startMin: h.startMin, endMin: h.endMin }))])),
    ownOnly: !seesAll,
    professionals: professionals.map((p) => ({ id: p.id, name: p.name, color: p.color, sub: p.specialty.name })),
    rooms: rooms.map((r) => ({ id: r.id, name: r.name, sub: r.description ?? undefined })),
    specialties: specialties.map((s) => ({ id: s.id, name: s.name, color: s.color })),
    canWrite,
    canAttend: can(user.role, "attendance:update"),
    wa: {
      clinic: client.nomeCurto,
      templates: (await db.messageTemplate.findMany({ where: { active: true }, orderBy: { name: "asc" } })).map((t) => ({ key: t.key, name: t.name, body: t.body })),
    },
    form,
  };
  return (
    <>
      <SectionTabs tabs={agendaTabs(user.role)} active="agenda" />
      <CalendarBoard {...props} />
    </>
  );
}
