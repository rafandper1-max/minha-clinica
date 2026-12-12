"use client";
import { useActionState } from "react";
import { scheduleAppointment } from "../actions/appointments";

type Opt = { id: string; name: string };

export function ScheduleForm(props: {
  date: string;
  patients: Opt[];
  professionals: Opt[];
  rooms: Opt[];
  services: Opt[];
  providers: Opt[];
  defaults: { patientId: string; professionalId: string; roomId: string; serviceId: string; insuranceId: string };
  compensatesId?: string;
  rescheduledFromId?: string;
  refLabel?: string;
}) {
  const [state, action, pending] = useActionState(scheduleAppointment, null);
  const single = !!(props.compensatesId || props.rescheduledFromId);
  const select = (name: string, label: string, opts: Opt[], def: string, required = true) => (
    <div>
      <label className="label" htmlFor={name}>{label}</label>
      <select className="input" id={name} name={name} defaultValue={def} required={required}>
        <option value="">{required ? "Selecione…" : "Particular"}</option>
        {opts.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
      </select>
    </div>
  );
  return (
    <form action={action} className="grid gap-3 md:grid-cols-2">
      {props.refLabel && <p className="rounded bg-amber-50 p-2 text-sm text-amber-800 md:col-span-2">{props.refLabel}</p>}
      {props.compensatesId && <input type="hidden" name="compensatesId" value={props.compensatesId} />}
      {props.rescheduledFromId && <input type="hidden" name="rescheduledFromId" value={props.rescheduledFromId} />}
      {select("patientId", "Paciente", props.patients, props.defaults.patientId)}
      {select("professionalId", "Profissional", props.professionals, props.defaults.professionalId)}
      {select("serviceId", "Serviço", props.services, props.defaults.serviceId)}
      {select("roomId", "Sala", props.rooms, props.defaults.roomId)}
      {select("insuranceId", "Convênio", props.providers, props.defaults.insuranceId, false)}
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="label" htmlFor="date">Data</label>
          <input className="input" id="date" name="date" type="date" defaultValue={props.date} required />
        </div>
        <div>
          <label className="label" htmlFor="time">Hora</label>
          <input className="input" id="time" name="time" type="time" step={300} required />
        </div>
      </div>
      {!single && (
        <div>
          <label className="label" htmlFor="repeat">Repetir semanalmente (nº de sessões)</label>
          <input className="input" id="repeat" name="repeat" type="number" min={1} max={52} defaultValue={1} />
        </div>
      )}
      <div className="md:col-span-2">
        <label className="label" htmlFor="notes">Observação</label>
        <input className="input" id="notes" name="notes" />
      </div>
      {state && <p className={`text-sm md:col-span-2 ${state.ok ? "text-lime-700" : "text-red-600"}`}>{state.message}</p>}
      <div className="md:col-span-2"><button className="btn" disabled={pending}>{pending ? "Agendando…" : "Agendar"}</button></div>
    </form>
  );
}
