"use client";
import { fmtHM, WEEKDAY_SHORT, type ColorBy } from "@/lib/calendar";
import { eventColor } from "./colors";
import { StatusIcon } from "./time-grid";
import type { CalBlock, CalEvent } from "./types";

const MAX_PER_DAY = 4;

export function MonthGrid(props: {
  days: string[];
  month: string; // YYYY-MM
  today: string;
  events: CalEvent[];
  blocks: CalBlock[];
  colorBy: ColorBy;
  onDay: (date: string) => void;
  onOpen: (e: CalEvent) => void;
}) {
  const byDay = new Map<string, CalEvent[]>();
  for (const e of props.events) byDay.set(e.date, [...(byDay.get(e.date) ?? []), e]);
  const header = [1, 2, 3, 4, 5, 6, 0].map((d) => WEEKDAY_SHORT[d]);
  return (
    <div className="panel overflow-x-auto">
      <div className="grid min-w-[700px] grid-cols-7">
        {header.map((h) => (
          <div key={h} className="border-b border-gray-200 px-2 py-1.5 text-xs font-medium uppercase text-gray-500">{h}</div>
        ))}
        {props.days.map((d) => {
          const list = (byDay.get(d) ?? []).sort((a, b) => a.startMin - b.startMin);
          const out = !d.startsWith(props.month);
          const blocked = props.blocks.filter((b) => b.days.some((x) => x.date === d));
          const active = list.filter((e) => e.status !== "CANCELADO");
          return (
            <div
              key={d}
              role="button"
              tabIndex={0}
              onClick={() => props.onDay(d)}
              onKeyDown={(e) => e.key === "Enter" && props.onDay(d)}
              className={`min-h-28 cursor-pointer border-b border-l border-gray-100 p-1.5 hover:bg-gray-50 ${out ? "bg-gray-50/60 text-gray-400" : ""}`}
            >
              <div className="mb-1 flex items-center justify-between">
                <span
                  className={`flex h-6 w-6 items-center justify-center rounded-full text-xs font-medium ${d === props.today ? "text-white" : ""}`}
                  style={d === props.today ? { background: "var(--cor-primaria)" } : undefined}
                >
                  {Number(d.slice(8))}
                </span>
                {active.length > 0 && <span className="text-[11px] text-gray-500">{active.length} atend.</span>}
              </div>
              {blocked.length > 0 && (
                <p className="mb-0.5 truncate rounded bg-gray-200 px-1 text-[11px] text-gray-600" title={blocked.map((b) => `${b.who}: ${b.reason}`).join("\n")}>
                  🔒 {blocked.length === 1 ? `${blocked[0].reason} · ${blocked[0].who}` : `${blocked.length} bloqueios`}
                </p>
              )}
              <div className="space-y-0.5">
                {list.slice(0, MAX_PER_DAY).map((e) => (
                  <button
                    key={e.id}
                    type="button"
                    onClick={(ev) => { ev.stopPropagation(); props.onOpen(e); }}
                    className={`flex w-full items-center gap-1 truncate rounded px-1 text-left text-[11px] hover:bg-white ${e.status === "CANCELADO" || e.status === "FALTOU" ? "line-through opacity-60" : ""}`}
                  >
                    <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: eventColor(e, props.colorBy) }} />
                    <span className="text-gray-500">{fmtHM(e.startMin)}</span>
                    <StatusIcon ev={e} />
                    <span className="truncate text-gray-800">{e.patientName}</span>
                  </button>
                ))}
                {list.length > MAX_PER_DAY && <p className="px-1 text-[11px] font-medium text-gray-500">+ {list.length - MAX_PER_DAY} mais</p>}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
