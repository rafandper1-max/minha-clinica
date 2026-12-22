"use client";
import { useEffect, useState, useTransition } from "react";
import { fmtHM, WEEKDAY_SHORT, weekday } from "@/lib/calendar";
import { PERIODS } from "@/lib/growth";
import { checkSlot, suggestTimes, type SlotCheck } from "../actions/appointments";

type Slot = Awaited<ReturnType<typeof suggestTimes>>[number];
export type SlotFields = {
  professionalId: string; roomId: string; serviceId: string; insuranceId: string; patientId: string; packageId?: string;
  date: string; time: string; ignoreId?: string;
};

const clean = <T extends object>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v)) as T;

/** Conferência ao vivo do horário escolhido. null = ainda falta preencher algum campo. */
export function useSlotCheck(f: SlotFields): { check: SlotCheck | null; checking: boolean } {
  const key = JSON.stringify(f);
  const [result, setResult] = useState<{ key: string; check: SlotCheck | null } | null>(null);
  const ready = !!(f.professionalId && f.roomId && f.serviceId && f.date && /^\d{2}:\d{2}$/.test(f.time));
  useEffect(() => {
    if (!ready) return;
    let stale = false;
    const t = setTimeout(async () => {
      const check = await checkSlot(clean(JSON.parse(key) as SlotFields)).catch(() => null);
      if (!stale) setResult({ key, check });
    }, 300);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [key, ready]);
  const current = ready && result?.key === key ? result.check : null;
  return { check: current, checking: ready && result?.key !== key };
}

export function SlotStatus({ check, checking, onRoom }: { check: SlotCheck | null; checking: boolean; onRoom: (id: string) => void }) {
  if (checking) return <p className="text-xs text-gray-500" role="status">Conferindo profissional e sala…</p>;
  if (!check) return null;
  return (
    <div className="space-y-1 text-sm" role="status">
      {check.conflicts.length === 0 ? (
        <p className="rounded bg-lime-50 p-2 text-lime-800">
          ✓ Profissional e sala livres. Duração de {check.durationMin} min, termina às {check.ends}.{check.price && ` ${check.price}.`}
        </p>
      ) : (
        <div className="rounded bg-red-50 p-2 text-red-800">
          <p className="font-medium">Horário com conflito</p>
          <ul className="list-disc pl-5">{check.conflicts.map((c) => <li key={c}>{c}</li>)}</ul>
          {check.freeRooms.length > 0 && (
            <p className="mt-1">
              Livre neste horário:{" "}
              {check.freeRooms.map((r) => <button key={r.id} type="button" className="mr-2 font-medium underline" onClick={() => onRoom(r.id)}>{r.name}</button>)}
            </p>
          )}
        </div>
      )}
      {check.warnings.map((w) => <p key={w} className="rounded bg-amber-50 p-2 text-amber-800">{w}</p>)}
    </div>
  );
}

/** Botão "Sugerir horários": cruza a agenda do profissional com as salas livres. */
export function SlotSuggestions(props: { fields: SlotFields; from: string; onPick: (s: Slot) => void }) {
  const { fields: f } = props;
  const [period, setPeriod] = useState("");
  const [slots, setSlots] = useState<Slot[] | null>(null);
  const [pending, start] = useTransition();
  const search = (p: string) => {
    setPeriod(p);
    start(async () => {
      setSlots(await suggestTimes(clean({
        serviceId: f.serviceId, insuranceId: f.insuranceId, professionalId: f.professionalId, patientId: f.patientId,
        from: props.from, period: (p || undefined) as "MANHA" | "TARDE" | "NOITE" | undefined, ignoreAppointmentId: f.ignoreId,
      })));
    });
  };
  return (
    <div className="rounded-md border border-sky-200 bg-sky-50/60 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn" disabled={!f.serviceId || pending} onClick={() => search(period)}>{pending ? "Procurando…" : "Sugerir horários"}</button>
        <select className="input-inline" aria-label="Turno" value={period} onChange={(e) => (slots ? search(e.target.value) : setPeriod(e.target.value))}>
          <option value="">Qualquer turno</option>
          {PERIODS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <span className="text-xs text-gray-600">
          {!f.serviceId ? "Escolha o serviço primeiro." : f.professionalId ? "Profissional e sala livres, a partir da data escolhida." : "Sem profissional escolhido, procura em toda a especialidade."}
        </span>
      </div>
      {slots && !pending && (
        slots.length === 0 ? <p className="mt-2 text-sm text-gray-600">Nenhum horário livre nas próximas 3 semanas com estes filtros.</p> : (
          <ul className="mt-2 grid gap-1.5 sm:grid-cols-3">
            {slots.map((s) => (
              <li key={`${s.date}${s.minutes}${s.professionalId}`}>
                <button type="button" className="w-full rounded-md border border-gray-200 bg-white px-2 py-1.5 text-left hover:border-sky-400" onClick={() => props.onPick(s)}>
                  <span className="block text-sm font-medium">{WEEKDAY_SHORT[weekday(s.date)]} {s.date.slice(8)}/{s.date.slice(5, 7)} às {fmtHM(s.minutes)}</span>
                  <span className="block truncate text-[11px] text-gray-500">{f.professionalId ? "" : `${s.professionalName} · `}{s.roomName}{s.tight && " · sem buraco na agenda"}</span>
                </button>
              </li>
            ))}
          </ul>
        )
      )}
    </div>
  );
}
