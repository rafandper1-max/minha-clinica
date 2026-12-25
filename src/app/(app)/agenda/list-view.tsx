"use client";
import { fmtHM, weekday, WEEKDAY_SHORT, type ColorBy } from "@/lib/calendar";
import { LightDot } from "@/components/package-light";
import { StatusBadge } from "@/components/status";
import { BLOCK_PATTERN, eventColor } from "./colors";
import type { CalBlock, CalEvent } from "./types";

/**
 * Agenda em lista, para o celular: um cartão por atendimento, agrupado por dia.
 * Tocar no cartão abre o mesmo painel da grade (confirmar, chegada, WhatsApp, remarcar...).
 */
export function ListView(props: {
  days: string[];
  today: string;
  events: CalEvent[];
  blocks: CalBlock[];
  onBlock: (b: CalBlock) => void;
  colorBy: ColorBy;
  canWrite: boolean;
  onOpen: (e: CalEvent) => void;
  onNew: (date: string) => void;
}) {
  const byDay = props.days
    .map((d) => ({ d, evs: props.events.filter((e) => e.date === d).sort((a, b) => a.startMin - b.startMin), blocked: props.blocks.flatMap((b) => b.days.filter((x) => x.date === d).map((x) => ({ b, ...x }))) }))
    .filter((g) => g.evs.length > 0 || g.blocked.length > 0 || props.days.length === 1);

  if (byDay.length === 0) {
    return <div className="card py-8 text-center text-sm text-gray-500">Nenhum atendimento neste período.</div>;
  }

  return (
    <div className="space-y-4">
      {byDay.map(({ d, evs, blocked }) => (
        <section key={d}>
          {props.days.length > 1 && (
            <h2 className={`mb-1.5 text-sm font-semibold ${d === props.today ? "" : "text-gray-700"}`} style={d === props.today ? { color: "var(--cor-primaria)" } : undefined}>
              {WEEKDAY_SHORT[weekday(d)]} {Number(d.slice(8))}/{Number(d.slice(5, 7))}
              {d === props.today && " · hoje"}
              <span className="ml-1 font-normal text-gray-500">({evs.length})</span>
            </h2>
          )}
          <ul className="space-y-2">
            {blocked.map(({ b, startMin, endMin }) => (
              <li key={b.id}>
                <button type="button" onClick={() => props.onBlock(b)} className="w-full rounded-lg border border-gray-200 px-3 py-2 text-left text-xs text-gray-700" style={{ background: BLOCK_PATTERN }}>
                  <span className="rounded bg-white/80 px-1">🔒 {b.allDay ? "Dia inteiro" : `${fmtHM(startMin)} às ${fmtHM(endMin)}`} · {b.reason} · {b.who}</span>
                </button>
              </li>
            ))}
            {evs.map((e) => (
              <li key={e.id}>
                <button
                  type="button"
                  onClick={() => props.onOpen(e)}
                  className={`card flex w-full items-stretch gap-3 p-3 text-left active:bg-gray-50 ${e.status === "CANCELADO" ? "opacity-60" : ""} ${e.kind === "ENCAIXE" ? "outline-2 -outline-offset-2 outline-dashed outline-amber-500" : ""}`}
                >
                  <span className="w-1 shrink-0 rounded-full" style={{ background: eventColor(e, props.colorBy) }} aria-hidden="true" />
                  <span className="w-12 shrink-0">
                    <span className="block text-base font-semibold tabular-nums">{fmtHM(e.startMin)}</span>
                    <span className="block text-[11px] text-gray-500 tabular-nums">{fmtHM(e.endMin)}</span>
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-start justify-between gap-2">
                      <span className="min-w-0 truncate font-medium">{e.packageLight && <><LightDot light={e.packageLight} /> </>}{e.patientName}</span>
                      <StatusBadge status={e.status} />
                    </span>
                    <span className="block truncate text-xs text-gray-600">{e.serviceName}</span>
                    <span className="block truncate text-xs text-gray-500">{e.professionalName} · {e.roomName}</span>
                    <span className="mt-0.5 flex flex-wrap gap-x-2 text-[11px]">
                      {e.kind === "ENCAIXE" && <span className="text-amber-700">encaixe</span>}
                      {e.patientAlert && <span className="text-amber-700">⚠ atenção</span>}
                      {e.arrivedAt && !e.startedAt && <span className="text-lime-700">chegou</span>}
                      {e.startedAt && !e.finishedAt && <span className="text-violet-700">em atendimento</span>}
                      {e.patientReply === "REMARCAR" && <span className="font-medium text-amber-700">pediu para remarcar</span>}
                    </span>
                  </span>
                </button>
              </li>
            ))}
            {evs.length === 0 && (
              <li className="card py-6 text-center text-sm text-gray-500">
                Nenhum atendimento neste dia.
                {props.canWrite && (
                  <button type="button" className="btn mx-auto mt-2 block" onClick={() => props.onNew(d)}>+ Agendar</button>
                )}
              </li>
            )}
          </ul>
        </section>
      ))}
    </div>
  );
}
