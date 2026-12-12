"use client";
import Link from "next/link";
import { useActionState, useEffect, useMemo, useState, useTransition } from "react";
import { canMove, fmtHM, MONTHS, WEEKDAY_SHORT, weekday } from "@/lib/calendar";
import { StatusBadge } from "@/components/status";
import { AttendanceButtons } from "@/components/attendance-buttons";
import { WhatsAppButton } from "@/components/whatsapp-button";
import { rescheduleAppointment, scheduleAppointment, type ActionResult } from "../actions/appointments";
import type { CalEvent, CalendarProps, Opt, Resource } from "./types";

export function Modal(props: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && props.onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [props]);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/30 sm:items-center sm:p-4" onClick={props.onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={props.title}
        className={`max-h-[92vh] w-full overflow-y-auto rounded-t-xl bg-white p-4 shadow-xl sm:rounded-xl ${props.wide ? "sm:max-w-2xl" : "sm:max-w-lg"}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-start justify-between gap-3">
          <h2 className="text-base font-semibold">{props.title}</h2>
          <button type="button" className="rounded px-2 text-lg leading-none text-gray-400 hover:bg-gray-100" onClick={props.onClose} aria-label="Fechar">×</button>
        </div>
        {props.children}
      </div>
    </div>
  );
}

export function longDate(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return `${WEEKDAY_SHORT[weekday(date)]}, ${d} de ${MONTHS[m - 1]} de ${y}`;
}

/* ---------------- Novo agendamento ---------------- */

export function NewAppointmentDialog(props: {
  form: NonNullable<CalendarProps["form"]>;
  professionals: Resource[];
  rooms: Resource[];
  initial: { date: string; time?: string; professionalId?: string; roomId?: string };
  wa: CalendarProps["wa"];
  onClose: () => void;
}) {
  const preset = props.form.preset;
  const [patientId, setPatientId] = useState(preset?.patientId ?? "");
  const [when, setWhen] = useState({ date: props.initial.date, time: props.initial.time ?? "" });
  const [roomId, setRoomId] = useState(props.initial.roomId ?? preset?.roomId ?? "");
  const [state, action, pending] = useActionState<ActionResult, FormData>(scheduleAppointment, null);
  const single = !!(preset?.compensatesId || preset?.rescheduledFromId);
  const [profId, setProfId] = useState(props.initial.professionalId ?? preset?.professionalId ?? "");
  // Mostra primeiro os serviços da especialidade do profissional escolhido
  const profSpecialty = props.professionals.find((p) => p.id === profId)?.sub;
  const services = profSpecialty ? props.form.services.filter((s) => s.specialty === profSpecialty) : props.form.services;
  useEffect(() => {
    if (state?.ok) {
      const t = setTimeout(props.onClose, 900);
      return () => clearTimeout(t);
    }
  }, [state, props.onClose]);

  const sel = (name: string, label: string, opts: Opt[], def: string | undefined, required = true, empty = "Selecione…") => (
    <div>
      <label className="label" htmlFor={`n-${name}`}>{label}</label>
      <select className="input" id={`n-${name}`} name={name} defaultValue={def ?? ""} required={required}>
        <option value="">{empty}</option>
        {opts.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
      </select>
    </div>
  );

  const chosenPatient = props.form.patients.find((p) => p.id === patientId);
  const offer = chosenPatient && when.date && when.time && props.wa.templates.length
    ? { patient: chosenPatient, prof: props.professionals.find((p) => p.id === profId)?.name ?? "", room: props.rooms.find((r) => r.id === roomId)?.name ?? "" }
    : null;
  return (
    <Modal title="Novo agendamento" onClose={props.onClose} wide>
      <form action={action} className="grid gap-3 sm:grid-cols-2">
        {preset?.label && <p className="rounded bg-amber-50 p-2 text-sm text-amber-800 sm:col-span-2">{preset.label}</p>}
        {preset?.compensatesId && <input type="hidden" name="compensatesId" value={preset.compensatesId} />}
        {preset?.rescheduledFromId && <input type="hidden" name="rescheduledFromId" value={preset.rescheduledFromId} />}
        <div className="sm:col-span-2">
          <PatientPicker patients={props.form.patients} defaultId={preset?.patientId} onChange={setPatientId} />
        </div>
        <div>
          <label className="label" htmlFor="n-professionalId">Profissional</label>
          <select className="input" id="n-professionalId" name="professionalId" value={profId} onChange={(e) => setProfId(e.target.value)} required>
            <option value="">Selecione…</option>
            {props.professionals.map((p) => <option key={p.id} value={p.id}>{p.name}{p.sub ? ` · ${p.sub}` : ""}</option>)}
          </select>
        </div>
        {sel("serviceId", "Serviço", services.length ? services : props.form.services, preset?.serviceId)}
        <div>
          <label className="label" htmlFor="n-roomId">Sala</label>
          <select className="input" id="n-roomId" name="roomId" value={roomId} onChange={(e) => setRoomId(e.target.value)} required>
            <option value="">Selecione…</option>
            {props.rooms.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select>
        </div>
        {sel("insuranceId", "Convênio", props.form.providers, preset?.insuranceId, false, "Particular")}
        <div>
          <label className="label" htmlFor="n-date">Data</label>
          <input className="input" id="n-date" name="date" type="date" value={when.date} onChange={(e) => setWhen({ ...when, date: e.target.value })} required />
        </div>
        <div>
          <label className="label" htmlFor="n-time">Hora</label>
          <input className="input" id="n-time" name="time" type="time" step={300} value={when.time} onChange={(e) => setWhen({ ...when, time: e.target.value })} required />
        </div>
        {!single && (
          <div>
            <label className="label" htmlFor="n-repeat">Repetir toda semana (nº de sessões)</label>
            <input className="input" id="n-repeat" name="repeat" type="number" min={1} max={52} defaultValue={1} />
          </div>
        )}
        <div className={single ? "sm:col-span-2" : ""}>
          <label className="label" htmlFor="n-notes">Observação</label>
          <input className="input" id="n-notes" name="notes" />
        </div>
        {state && <p className={`text-sm sm:col-span-2 ${state.ok ? "text-lime-700" : "text-red-600"}`}>{state.message}</p>}
        <div className="flex gap-2 sm:col-span-2">
          <button className="btn" disabled={pending}>{pending ? "Agendando…" : "Agendar"}</button>
          <button type="button" className="btn-ghost px-3 text-sm" onClick={props.onClose}>Fechar</button>
          <Link href="/pacientes/novo" className="ml-auto self-center text-xs text-gray-500 hover:underline">Paciente novo? Cadastrar</Link>
        </div>
        {offer && (
          <div className="border-t border-gray-100 pt-2 sm:col-span-2">
            <p className="mb-1 text-xs text-gray-500">Antes de agendar, quer oferecer este horário ao paciente?</p>
            <WhatsAppButton
              inline
              patientId={offer.patient.id}
              phone={offer.patient.phone ?? null}
              to={offer.patient.phoneTo}
              templates={props.wa.templates}
              suggested="encaixe"
              vars={{ paciente: offer.patient.name, responsavel: offer.patient.phoneTo, data: when.date, hora: when.time, profissional: offer.prof, servico: "", sala: offer.room, clinica: props.wa.clinic }}
            />
          </div>
        )}
      </form>
    </Modal>
  );
}

/** Busca de paciente por nome ou CPF, com lista de sugestões. */
function PatientPicker({ patients, defaultId, onChange }: { patients: (Opt & { hint?: string })[]; defaultId?: string; onChange?: (id: string) => void }) {
  const initial = patients.find((p) => p.id === defaultId);
  const [query, setQuery] = useState(initial?.name ?? "");
  const [chosen, setChosen] = useState<string>(initial?.id ?? "");
  const [open, setOpen] = useState(false);
  const matches = useMemo(() => {
    const norm = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
    const q = norm(query.trim());
    const digits = query.replace(/\D/g, "");
    return patients
      .filter((p) => !q || norm(p.name).includes(q) || (digits.length >= 3 && (p.hint ?? "").replace(/\D/g, "").includes(digits)))
      .slice(0, 8);
  }, [patients, query]);
  return (
    <div className="relative">
      <label className="label" htmlFor="n-patient">Paciente</label>
      <input
        id="n-patient"
        className="input"
        placeholder="Digite o nome ou CPF…"
        autoComplete="off"
        value={query}
        onChange={(e) => { setQuery(e.target.value); setChosen(""); onChange?.(""); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        required
      />
      <input type="hidden" name="patientId" value={chosen} />
      {query && !chosen && !open && <p className="mt-1 text-xs text-red-600">Escolha o paciente na lista.</p>}
      {open && matches.length > 0 && (
        <ul className="absolute z-10 mt-1 max-h-64 w-full overflow-auto rounded-md border border-gray-200 bg-white shadow-lg">
          {matches.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                className="w-full px-3 py-1.5 text-left text-sm hover:bg-gray-50"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => { setChosen(p.id); onChange?.(p.id); setQuery(p.name); setOpen(false); }}
              >
                {p.name}
                {p.hint && <span className="ml-2 text-xs text-gray-500">{p.hint}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* ---------------- Detalhes do atendimento ---------------- */

export function EventDialog(props: {
  ev: CalEvent;
  canWrite: boolean;
  canAttend: boolean;
  professionals: Resource[];
  rooms: Resource[];
  wa: CalendarProps["wa"];
  onClose: () => void;
}) {
  const { ev } = props;
  const [moving, setMoving] = useState(false);
  const time = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" }) : null);
  const journey = [
    ev.arrivedAt && `chegou ${time(ev.arrivedAt)}`,
    ev.startedAt && `iniciou ${time(ev.startedAt)}`,
    ev.finishedAt && `terminou ${time(ev.finishedAt)}`,
  ].filter(Boolean).join(" · ");
  return (
    <Modal title={ev.patientName} onClose={props.onClose}>
      <div className="space-y-3 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={ev.status} />
          {ev.kind === "ENCAIXE" && <span className="rounded bg-amber-100 px-1.5 py-0.5 text-xs text-amber-800">encaixe</span>}
          <span className="text-gray-600">{longDate(ev.date)} · {fmtHM(ev.startMin)}–{fmtHM(ev.endMin)}</span>
        </div>
        {ev.patientAlert && (
          <p className="rounded-md border-l-4 p-2" style={{ borderColor: "var(--cor-destaque2)", background: "#fff7ed" }}>
            <strong>Importante:</strong> {ev.patientAlert}
          </p>
        )}
        <dl className="grid grid-cols-[7rem_1fr] gap-x-3 gap-y-1">
          <dt className="text-gray-500">Serviço</dt><dd>{ev.serviceName}</dd>
          <dt className="text-gray-500">Profissional</dt>
          <dd className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full" style={{ background: ev.professionalColor }} />{ev.professionalName} · {ev.specialtyName}</dd>
          <dt className="text-gray-500">Sala</dt><dd>{ev.roomName}</dd>
          <dt className="text-gray-500">Convênio</dt><dd>{ev.insuranceName ?? "Particular"}</dd>
          {journey && (<><dt className="text-gray-500">Jornada</dt><dd>{journey}</dd></>)}
          {ev.notes && (<><dt className="text-gray-500">Observação</dt><dd>{ev.notes}</dd></>)}
        </dl>

        {props.canAttend && <AttendanceButtons appt={ev} canCancel={props.canWrite} size="md" />}

        <div className="flex flex-wrap gap-2 border-t border-gray-100 pt-3">
          <Link className="btn-ghost px-3 py-1.5 text-sm" href={`/pacientes/${ev.patientId}`}>Abrir ficha</Link>
          {props.wa.templates.length > 0 && (
            <WhatsAppButton
              size="md"
              inline
              appointmentId={ev.id}
              phone={ev.phone}
              to={ev.phoneTo}
              templates={props.wa.templates}
              suggested={ev.status === "FALTOU" ? "falta" : ev.status === "AGENDADO" ? "confirmacao" : "lembrete"}
              vars={{ paciente: ev.patientName, responsavel: ev.phoneTo, data: ev.date, hora: fmtHM(ev.startMin), profissional: ev.professionalName, servico: ev.serviceName, sala: ev.roomName, clinica: props.wa.clinic }}
            />
          )}
          {props.canWrite && canMove(ev) && !moving && (
            <button type="button" className="btn-ghost px-3 py-1.5 text-sm" onClick={() => setMoving(true)}>Remarcar</button>
          )}
          {props.canWrite && ev.status === "FALTOU" && (
            <Link className="btn-ghost px-3 py-1.5 text-sm" href={`/agenda?compensa=${ev.id}&data=${ev.date}`}>Agendar encaixe (repor falta)</Link>
          )}
        </div>

        {moving && <MoveForm ev={ev} professionals={props.professionals} rooms={props.rooms} onDone={props.onClose} />}
      </div>
    </Modal>
  );
}

function MoveForm(props: { ev: CalEvent; professionals: Resource[]; rooms: Resource[]; onDone: () => void }) {
  const { ev } = props;
  const [result, setResult] = useState<ActionResult>(null);
  const [pending, start] = useTransition();
  return (
    <form
      className="grid gap-2 rounded-md bg-gray-50 p-3 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        start(async () => {
          const r = await rescheduleAppointment({
            id: ev.id,
            date: String(f.get("date")),
            time: String(f.get("time")),
            professionalId: String(f.get("professionalId")),
            roomId: String(f.get("roomId")),
          });
          setResult(r);
          if (r?.ok) setTimeout(props.onDone, 900);
        });
      }}
    >
      <p className="text-xs font-medium text-gray-600 sm:col-span-2">Remarcar para:</p>
      <input className="input" name="date" type="date" defaultValue={ev.date} required aria-label="Nova data" />
      <input className="input" name="time" type="time" step={300} defaultValue={fmtHM(ev.startMin)} required aria-label="Novo horário" />
      <select className="input" name="professionalId" defaultValue={ev.professionalId} aria-label="Profissional">
        {props.professionals.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
      <select className="input" name="roomId" defaultValue={ev.roomId} aria-label="Sala">
        {props.rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
      </select>
      {result && <p className={`text-sm sm:col-span-2 ${result.ok ? "text-lime-700" : "text-red-600"}`}>{result.message}</p>}
      <div className="sm:col-span-2"><button className="btn" disabled={pending}>{pending ? "Salvando…" : "Confirmar remarcação"}</button></div>
    </form>
  );
}

/* ---------------- Confirmação ao arrastar ---------------- */

export function ConfirmMoveDialog(props: {
  ev: CalEvent;
  target: { date: string; min: number; professionalId?: string; roomId?: string };
  professionals: Resource[];
  rooms: Resource[];
  onClose: () => void;
}) {
  const { ev, target } = props;
  const [result, setResult] = useState<ActionResult>(null);
  const [pending, start] = useTransition();
  const newProf = props.professionals.find((p) => p.id === (target.professionalId ?? ev.professionalId));
  const newRoom = props.rooms.find((r) => r.id === (target.roomId ?? ev.roomId));
  const duration = ev.endMin - ev.startMin;
  const line = (date: string, min: number, prof?: string, room?: string) =>
    `${longDate(date)}, ${fmtHM(min)}–${fmtHM(min + duration)} · ${prof ?? ""} · ${room ?? ""}`;
  return (
    <Modal title="Remarcar atendimento?" onClose={props.onClose}>
      <div className="space-y-2 text-sm">
        <p className="font-medium">{ev.patientName} · {ev.serviceName}</p>
        <p className="text-gray-500"><span className="inline-block w-10">De:</span>{line(ev.date, ev.startMin, ev.professionalName, ev.roomName)}</p>
        <p><span className="inline-block w-10 text-gray-500">Para:</span><strong>{line(target.date, target.min, newProf?.name, newRoom?.name)}</strong></p>
        {result && <p className={result.ok ? "text-lime-700" : "text-red-600"}>{result.message}</p>}
        <div className="flex gap-2 pt-2">
          <button
            className="btn"
            disabled={pending || !!result?.ok}
            onClick={() =>
              start(async () => {
                const r = await rescheduleAppointment({
                  id: ev.id,
                  date: target.date,
                  time: fmtHM(target.min),
                  professionalId: target.professionalId,
                  roomId: target.roomId,
                });
                setResult(r);
                if (r?.ok) setTimeout(props.onClose, 700);
              })
            }
          >
            {pending ? "Remarcando…" : "Confirmar"}
          </button>
          <button type="button" className="btn-ghost px-3 text-sm" onClick={props.onClose}>Voltar</button>
        </div>
      </div>
    </Modal>
  );
}
