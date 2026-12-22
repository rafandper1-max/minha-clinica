import { SectionTabs } from "@/components/section-tabs";
import { agendaTabs } from "@/lib/navigation";
import { requireScheduler } from "@/lib/auth";
import { db } from "@/lib/db";
import { getClient } from "@/lib/branding";
import { dayRangeSP, fmtDate, fmtDateTime, todaySP } from "@/lib/format";
import { splitByDay } from "@/lib/availability";
import { fmtHM, spDateOf, spMinutesOf } from "@/lib/calendar";
import { BlockList, HoursForm } from "./client";

export const metadata = { title: "Bloqueios e horários" };

export default async function Bloqueios() {
  const { user, ownProfessionalId } = await requireScheduler();
  const today = todaySP();
  const [professionals, rooms, blocks] = await Promise.all([
    db.professional.findMany({
      where: { active: true, ...(ownProfessionalId ? { id: ownProfessionalId } : {}) },
      include: { workingHours: true, specialty: true }, orderBy: { name: "asc" },
    }),
    db.room.findMany({ where: { active: true }, orderBy: { name: "asc" } }),
    db.scheduleBlock.findMany({
      where: {
        removedAt: null, endsAt: { gt: dayRangeSP(today).start },
        ...(ownProfessionalId ? { OR: [{ professionalId: ownProfessionalId }, { professionalId: null }] } : {}),
      },
      include: { professional: { select: { name: true } }, room: { select: { name: true } } },
      orderBy: { startsAt: "asc" }, take: 200,
    }),
  ]);
  const agenda = getClient().agenda;
  return (
    <div className="space-y-4">
      <SectionTabs tabs={agendaTabs(user.role)} active="bloqueios" />
      <h1 className="h1 mb-0">Bloqueios e horários</h1>
      <BlockList
        today={today}
        ownOnly={!!ownProfessionalId}
        professionals={professionals.map((p) => ({ id: p.id, name: p.name, sub: p.specialty.name }))}
        rooms={rooms.map((r) => ({ id: r.id, name: r.name }))}
        blocks={blocks.map((b) => {
          const days = splitByDay(b.startsAt, b.endsAt);
          const last = days[days.length - 1].date;
          const allDay = days.every((d) => d.startMin === 0 && d.endMin === 24 * 60);
          const endDate = allDay ? last : spDateOf(b.endsAt);
          const oneDay = days.length === 1;
          const lastDay = fmtDate(new Date(b.endsAt.getTime() - 1));
          return {
            id: b.id, professionalId: b.professionalId, roomId: b.roomId, who: b.professional?.name ?? b.room?.name ?? "Clínica toda", reason: b.reason,
            startDate: days[0].date, startTime: fmtHM(spMinutesOf(b.startsAt)), endDate, endTime: fmtHM(spMinutesOf(b.endsAt)),
            allDay, series: !!b.seriesId, createdBy: b.createdByName, updatedBy: b.updatedByName, days,
            period: allDay
              ? `${fmtDate(b.startsAt)}${oneDay ? "" : ` a ${lastDay}`}, dia inteiro`
              : oneDay ? `${fmtDate(b.startsAt)}, ${fmtHM(days[0].startMin)} às ${fmtHM(days[0].endMin)}` : `${fmtDateTime(b.startsAt)} a ${fmtDateTime(b.endsAt)}`,
            editable: !ownProfessionalId || b.professionalId === ownProfessionalId,
          };
        })}
      />
      <section className="space-y-2">
        <div>
          <h2 className="text-base font-semibold">Horário de atendimento dos profissionais</h2>
          <p className="text-xs text-gray-500">As sugestões de horário só usam estes períodos, e a agenda sombreia o que fica fora.</p>
        </div>
        {professionals.map((p) => (
          <HoursForm key={p.id} id={p.id} name={p.name} clinicHours={`${agenda.inicio} às ${agenda.fim}`} hours={p.workingHours.map((h) => ({ weekday: h.weekday, startMin: h.startMin, endMin: h.endMin }))} />
        ))}
      </section>
    </div>
  );
}
