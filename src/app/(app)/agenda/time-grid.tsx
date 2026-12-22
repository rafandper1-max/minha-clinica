"use client";
import { useEffect, useRef, useState } from "react";
import { canMove, fmtHM, layoutLanes, snap, spDateOf, spMinutesOf, type ColorBy } from "@/lib/calendar";
import { STATUS_LABEL } from "@/components/status";
import { LightDot } from "@/components/package-light";
import { LIGHT_LABEL } from "@/lib/packages";
import { BLOCK_PATTERN, eventColor, tint } from "./colors";
import type { CalBlock, CalEvent } from "./types";

export type Column = {
  key: string;
  label: string;
  sub?: string;
  color?: string;
  date: string;
  highlight?: boolean;
  professionalId?: string;
  roomId?: string;
  match: (e: CalEvent) => boolean;
  /** Jornada do profissional neste dia; ausente = horário da clínica, lista vazia = não atende */
  hours?: { startMin: number; endMin: number }[];
};

/** O bloqueio vale para esta coluna? O da clínica toda vale para todas. */
function blocksColumn(b: CalBlock, col: Column): boolean {
  if (!b.professionalId && !b.roomId) return true;
  return b.professionalId ? b.professionalId === col.professionalId : b.roomId === col.roomId;
}

/** Partes do dia fora da jornada, para sombrear. */
function offHours(hours: Column["hours"], start: number, end: number): { startMin: number; endMin: number }[] {
  if (!hours) return [];
  const out: { startMin: number; endMin: number }[] = [];
  let from = start;
  for (const h of [...hours].sort((a, b) => a.startMin - b.startMin)) {
    if (h.startMin > from) out.push({ startMin: from, endMin: Math.min(h.startMin, end) });
    from = Math.max(from, h.endMin);
  }
  if (from < end) out.push({ startMin: from, endMin: end });
  return out;
}

export type SlotTarget = { date: string; min: number; professionalId?: string; roomId?: string };

const PX_PER_MIN = 1.6; // 1 hora = 96 px

export function TimeGrid(props: {
  columns: Column[];
  events: CalEvent[];
  blocks: CalBlock[];
  onBlock: (b: CalBlock) => void;
  start: number;
  end: number;
  step: number;
  colorBy: ColorBy;
  canWrite: boolean;
  showColumnSub: boolean;
  onSlot: (t: SlotTarget) => void;
  onOpen: (e: CalEvent) => void;
  onDrop: (e: CalEvent, t: SlotTarget) => void;
}) {
  const { columns, start, end, step } = props;
  const height = (end - start) * PX_PER_MIN;
  const [hover, setHover] = useState<{ col: string; min: number } | null>(null);
  const [dragging, setDragging] = useState(0); // duração (min) do atendimento sendo arrastado
  const drag = useRef<{ id: string; grabMin: number } | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const now = useNow();

  // Ao abrir, rola até perto da hora atual (ou do primeiro atendimento)
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const first = props.events.length ? Math.min(...props.events.map((e) => e.startMin)) : spMinutesOf(new Date());
    el.scrollTop = Math.max(0, (Math.max(first, start) - start - 30) * PX_PER_MIN);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [columns.map((c) => c.key).join(), start]);

  const minuteAt = (e: React.MouseEvent | React.DragEvent, el: HTMLElement, grab = 0) => {
    const y = e.clientY - el.getBoundingClientRect().top;
    const raw = start + y / PX_PER_MIN - grab;
    return Math.min(Math.max(snap(raw, step), start), end - step);
  };

  const hours: number[] = [];
  for (let m = Math.ceil(start / 60) * 60; m < end; m += 60) hours.push(m);
  const lines: number[] = [];
  for (let m = start; m < end; m += step) lines.push(m);

  const minColWidth = columns.length > 4 ? 150 : 0;
  const today = now ? spDateOf(now) : "";
  const nowMin = now ? spMinutesOf(now) : -1;

  return (
    <div ref={scroller} className="panel relative max-h-[calc(100vh-14rem)] overflow-auto p-0">
      <div className="flex min-w-fit">
        {/* Eixo das horas */}
        <div className="sticky left-0 z-20 w-14 shrink-0 bg-white">
          <div className="sticky top-0 z-10 h-12 border-b border-gray-200 bg-white" />
          <div className="relative" style={{ height }}>
            {hours.map((m) => (
              <div key={m} className="absolute right-2 -translate-y-1/2 text-[11px] text-gray-400" style={{ top: (m - start) * PX_PER_MIN }}>
                {m === start ? "" : fmtHM(m)}
              </div>
            ))}
          </div>
        </div>

        {columns.map((col) => {
          const evs = props.events.filter(col.match);
          const lanes = layoutLanes(evs);
          return (
            <div key={col.key} className="flex-1 border-l border-gray-200" style={{ minWidth: minColWidth }}>
              <div
                className={`sticky top-0 z-10 flex h-12 flex-col justify-center border-b border-gray-200 px-2 ${col.highlight ? "bg-sky-50" : "bg-white"}`}
              >
                <div className="flex items-center gap-1.5 truncate text-sm font-medium">
                  {col.color && <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: col.color }} />}
                  <span className="truncate">{col.label}</span>
                </div>
                {props.showColumnSub && col.sub && <div className="truncate text-[11px] text-gray-500">{col.sub}</div>}
              </div>
              <div
                className={`relative ${props.canWrite ? "cursor-pointer" : ""}`}
                style={{ height }}
                onClick={(e) => {
                  if (!props.canWrite || e.target !== e.currentTarget) return;
                  props.onSlot({ date: col.date, min: minuteAt(e, e.currentTarget), professionalId: col.professionalId, roomId: col.roomId });
                }}
                onMouseMove={(e) => {
                  if (!props.canWrite || e.target !== e.currentTarget) return setHover(null);
                  setHover({ col: col.key, min: minuteAt(e, e.currentTarget) });
                }}
                onMouseLeave={() => setHover(null)}
                onDragOver={(e) => {
                  if (!drag.current) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = "move";
                  setHover({ col: col.key, min: minuteAt(e, e.currentTarget, drag.current.grabMin) });
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  const d = drag.current;
                  drag.current = null;
                  setDragging(0);
                  setHover(null);
                  const ev = d && props.events.find((x) => x.id === d.id);
                  if (!ev) return;
                  const min = minuteAt(e, e.currentTarget, d.grabMin);
                  props.onDrop(ev, { date: col.date, min, professionalId: col.professionalId, roomId: col.roomId });
                }}
              >
                {lines.map((m) => (
                  <div
                    key={m}
                    className={`pointer-events-none absolute inset-x-0 border-t ${m % 60 === 0 ? "border-gray-200" : "border-dashed border-gray-100"}`}
                    style={{ top: (m - start) * PX_PER_MIN }}
                  />
                ))}

                {offHours(col.hours, start, end).map((o) => (
                  <div key={o.startMin} title="Fora do horário do profissional" className="pointer-events-none absolute inset-x-0 bg-gray-100/80" style={{ top: (o.startMin - start) * PX_PER_MIN, height: (o.endMin - o.startMin) * PX_PER_MIN }} />
                ))}

                {props.blocks.filter((b) => blocksColumn(b, col)).flatMap((b) => b.days.filter((d) => d.date === col.date && d.endMin > start && d.startMin < end).map((d) => {
                  const top = Math.max(d.startMin, start);
                  return (
                    <button
                      key={`${b.id}-${d.date}`}
                      type="button"
                      onClick={() => props.onBlock(b)}
                      title={`Bloqueado: ${b.reason} (${b.who})`}
                      className="absolute inset-x-0 z-[1] flex items-start overflow-hidden border-y border-gray-300 px-1.5 text-left text-[11px] text-gray-600"
                      style={{ top: (top - start) * PX_PER_MIN, height: (Math.min(d.endMin, end) - top) * PX_PER_MIN, background: BLOCK_PATTERN }}
                    >
                      <span className="rounded bg-white/80 px-1 font-medium">🔒 {b.reason}</span>
                    </button>
                  );
                }))}

                {hover?.col === col.key && (
                  <div
                    className="pointer-events-none absolute inset-x-1 z-0 rounded border border-dashed px-1 text-[11px]"
                    style={{ top: (hover.min - start) * PX_PER_MIN, height: (dragging || step) * PX_PER_MIN, borderColor: "var(--cor-primaria)", color: "var(--cor-primaria)", background: "#2eaaf50d" }}
                  >
                    {fmtHM(hover.min)}{!dragging && " · + agendar"}
                  </div>
                )}

                {col.date === today && nowMin >= start && nowMin < end && (
                  <div className="pointer-events-none absolute inset-x-0 z-10 border-t-2 border-rose-500" style={{ top: (nowMin - start) * PX_PER_MIN }}>
                    <span className="absolute -left-1 -top-[5px] h-2 w-2 rounded-full bg-rose-500" />
                  </div>
                )}

                {evs.map((ev) => {
                  const l = lanes.get(ev.id) ?? { lane: 0, lanes: 1 };
                  const top = (Math.max(ev.startMin, start) - start) * PX_PER_MIN;
                  const h = Math.max((Math.min(ev.endMin, end) - Math.max(ev.startMin, start)) * PX_PER_MIN - 2, 18);
                  const movable = props.canWrite && canMove(ev);
                  return (
                    <EventCard
                      key={ev.id}
                      ev={ev}
                      color={eventColor(ev, props.colorBy)}
                      style={{ top, height: h, left: `calc(${(l.lane / l.lanes) * 100}% + 2px)`, width: `calc(${100 / l.lanes}% - 4px)` }}
                      draggable={movable}
                      onDragStart={(e) => {
                        const rect = e.currentTarget.getBoundingClientRect();
                        drag.current = { id: ev.id, grabMin: (e.clientY - rect.top) / PX_PER_MIN };
                        e.dataTransfer.effectAllowed = "move";
                        e.dataTransfer.setData("text/plain", ev.id);
                        setDragging(ev.endMin - ev.startMin);
                      }}
                      onDragEnd={() => { drag.current = null; setDragging(0); setHover(null); }}
                      onClick={() => props.onOpen(ev)}
                      compact={h < 40}
                      showProfessional={!col.professionalId}
                      showRoom={!col.roomId}
                    />
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function EventCard(props: {
  ev: CalEvent;
  color: string;
  style: React.CSSProperties;
  draggable: boolean;
  compact: boolean;
  showProfessional: boolean;
  showRoom: boolean;
  onClick: () => void;
  onDragStart: (e: React.DragEvent<HTMLButtonElement>) => void;
  onDragEnd: () => void;
}) {
  const { ev, color } = props;
  const faded = ev.status === "REALIZADO" || ev.status === "CANCELADO";
  const struck = ev.status === "FALTOU" || ev.status === "CANCELADO";
  const details = [ev.serviceName, props.showProfessional && ev.professionalName, props.showRoom && ev.roomName].filter(Boolean).join(" · ");
  return (
    <button
      type="button"
      draggable={props.draggable}
      onDragStart={props.onDragStart}
      onDragEnd={props.onDragEnd}
      onClick={props.onClick}
      title={`${fmtHM(ev.startMin)}–${fmtHM(ev.endMin)} · ${ev.patientName}\n${details}\n${STATUS_LABEL[ev.status]}${ev.kind === "ENCAIXE" ? "\nEncaixe" : ""}${ev.packageLight && ev.packageLight !== "verde" ? `\nPacote ${LIGHT_LABEL[ev.packageLight]}` : ""}${props.draggable ? "\nArraste para remarcar" : ""}`}
      className={`absolute z-[5] overflow-hidden rounded-md border-l-4 px-1.5 py-0.5 text-left text-xs shadow-sm transition hover:z-20 hover:shadow-md ${props.draggable ? "cursor-grab active:cursor-grabbing" : ""} ${faded ? "opacity-60" : ""} ${ev.status === "CANCELADO" ? "border-dashed" : ""} ${ev.kind === "ENCAIXE" ? "outline-2 -outline-offset-2 outline-dashed outline-amber-500" : ""}`}
      style={{
        ...props.style,
        borderLeftColor: color,
        background: ev.status === "FALTOU" ? "repeating-linear-gradient(45deg,#fff1f2,#fff1f2 6px,#ffe4e6 6px,#ffe4e6 12px)" : `linear-gradient(${tint(color)}, ${tint(color)}), #fff`,
      }}
    >
      <div className="flex items-center gap-1 leading-tight">
        <span className="font-semibold text-gray-800">{fmtHM(ev.startMin)}</span>
        <StatusIcon ev={ev} />
        {ev.packageLight && <LightDot light={ev.packageLight} />}
        <span className={`truncate font-medium text-gray-900 ${struck ? "line-through" : ""}`}>{ev.patientName}</span>
      </div>
      {!props.compact && <div className="truncate leading-tight text-gray-600">{details}</div>}
      {!props.compact && (ev.kind === "ENCAIXE" || ev.patientAlert) && (
        <div className="mt-0.5 flex gap-1">
          {ev.kind === "ENCAIXE" && <span className="rounded bg-amber-100 px-1 text-[10px] text-amber-800">encaixe</span>}
          {ev.patientAlert && <span className="rounded bg-orange-100 px-1 text-[10px] text-orange-800">⚠ atenção</span>}
        </div>
      )}
    </button>
  );
}

export function StatusIcon({ ev }: { ev: CalEvent }) {
  if (ev.status === "REALIZADO") return <span title="Realizado" className="text-lime-700">✔</span>;
  if (ev.status === "FALTOU") return <span title="Faltou" className="text-rose-600">✖</span>;
  if (ev.status === "CANCELADO") return <span title="Cancelado" className="text-gray-500">⊘</span>;
  if (ev.startedAt) return <span title="Em atendimento" className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-violet-500" />;
  if (ev.arrivedAt) return <span title="Chegou (na clínica)" className="h-2 w-2 shrink-0 rounded-full bg-lime-500" />;
  if (ev.status === "CONFIRMADO") return <span title="Confirmado" className="text-sky-600">✓</span>;
  return null;
}

function useNow() {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const t = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(t);
  }, []);
  return now;
}
