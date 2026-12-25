"use client";
import { keepValues } from "@/lib/keep-form";
import Link from "next/link";
import { useActionState, useEffect, useMemo, useState, useTransition } from "react";
import { canMove, fmtHM, MONTHS, WEEKDAY_SHORT, weekday } from "@/lib/calendar";
import { StatusBadge } from "@/components/status";
import { AttendanceButtons } from "@/components/attendance-buttons";
import { WhatsAppButton } from "@/components/whatsapp-button";
import { cancelSeries, rescheduleAppointment, scheduleAppointment, type ActionResult } from "../actions/appointments";
import { quickCreatePatient } from "../actions/patients";
import { recurringDates } from "@/lib/recurrence";
import { LightDot } from "@/components/package-light";
import { LIGHT_LABEL } from "@/lib/packages";
import { SlotStatus, SlotSuggestions, useSlotCheck } from "./slot-assistant";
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
        className={`dialog-sheet max-h-[92dvh] w-full overflow-y-auto rounded-t-xl bg-white p-4 shadow-xl sm:rounded-xl ${props.wide ? "sm:max-w-2xl" : "sm:max-w-lg"}`}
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
  today: string;
  onClose: () => void;
}) {
  const preset = props.form.preset;
  // Pacientes cadastrados aqui mesmo (cadastro rápido) entram na lista sem recarregar a agenda
  const [created, setCreated] = useState<NonNullable<CalendarProps["form"]>["patients"]>([]);
  const patients = useMemo(() => [...created, ...props.form.patients], [created, props.form.patients]);
  const [patientId, setPatientId] = useState(preset?.patientId ?? "");
  const [when, setWhen] = useState({ date: props.initial.date, time: props.initial.time ?? "" });
  const [roomId, setRoomId] = useState(props.initial.roomId ?? preset?.roomId ?? "");
  const [state, action, pending] = useActionState<ActionResult, FormData>(scheduleAppointment, null);
  const [overbook, setOverbook] = useState(false);
  // Marcar "encaixe" responde ao erro de conflito: ele some até a próxima tentativa
  const [answered, setAnswered] = useState<ActionResult>(null);
  const single = !!(preset?.compensatesId || preset?.rescheduledFromId || overbook);
  const [profId, setProfId] = useState(props.initial.professionalId ?? preset?.professionalId ?? props.form.packages.find((p) => p.id === preset?.packageId)?.professionalId ?? (props.professionals.length === 1 ? props.professionals[0].id : ""));
  const presetPkg = props.form.packages.find((p) => p.id === preset?.packageId);
  const [serviceId, setServiceId] = useState(preset?.serviceId ?? presetPkg?.serviceId ?? "");
  const [insuranceId, setInsuranceId] = useState(preset?.insuranceId ?? presetPkg?.insuranceId ?? "");
  const [packageId, setPackageId] = useState(presetPkg?.id ?? "");
  const [rec, setRec] = useState(() =>
    !single && presetPkg && presetPkg.available > 1
      ? { everyWeeks: 1, weekdays: [] as number[], count: presetPkg.available, until: "" }
      : { everyWeeks: 0, weekdays: [] as number[], count: 1, until: "" },
  );
  // Mostra primeiro os serviços da especialidade do profissional escolhido
  const profSpecialty = props.professionals.find((p) => p.id === profId)?.sub;
  const services = profSpecialty ? props.form.services.filter((s) => s.specialty === profSpecialty) : props.form.services;
  const patientPackages = props.form.packages.filter((p) => p.patientId === patientId);
  const pkg = patientPackages.find((p) => p.id === packageId);
  const slot = { professionalId: profId, roomId, serviceId, insuranceId, patientId, packageId, date: when.date, time: when.time, ignoreId: preset?.rescheduledFromId };
  const { check, checking } = useSlotCheck(slot);
  // Sem nenhum pacote com sessão livre: avisa que é hora de renovar
  const spent = patientPackages.length > 0 && patientPackages.every((p) => p.available === 0);
  useEffect(() => {
    if (state?.ok) {
      const t = setTimeout(props.onClose, 1500);
      return () => clearTimeout(t);
    }
  }, [state, props.onClose]);

  const choosePackage = (id: string) => {
    setPackageId(id);
    const p = props.form.packages.find((x) => x.id === id);
    if (!p) return;
    setServiceId(p.serviceId);
    if (p.professionalId && !profId) setProfId(p.professionalId);
    setInsuranceId(p.insuranceId ?? "");
    // Sugere agendar todas as sessões livres do pacote, toda semana
    if (!single && p.available > 1) setRec((r) => ({ ...r, everyWeeks: r.everyWeeks || 1, count: p.available }));
  };

  const dates = useMemo(
    () => (when.date && !single ? recurringDates(when.date, { ...rec, until: rec.until || null }) : when.date ? [when.date] : []),
    [when.date, rec, single],
  );
  const overPackage = pkg && dates.length > pkg.available;
  const afterExpiry = pkg?.expiresOn ? dates.filter((d) => d > pkg.expiresOn!) : [];
  const dm = (d: string) => d.slice(8, 10) + "/" + d.slice(5, 7);

  const chosenPatient = patients.find((p) => p.id === patientId);
  const offer = chosenPatient && when.date && when.time && props.wa.templates.length
    ? { patient: chosenPatient, prof: props.professionals.find((p) => p.id === profId)?.name ?? "", room: props.rooms.find((r) => r.id === roomId)?.name ?? "" }
    : null;
  return (
    <Modal title="Novo agendamento" onClose={props.onClose} wide>
      <form onSubmit={keepValues(action)} className="grid gap-3 sm:grid-cols-2">
        {preset?.label && <p className="rounded bg-amber-50 p-2 text-sm text-amber-800 sm:col-span-2">{preset.label}</p>}
        {preset?.compensatesId && <input type="hidden" name="compensatesId" value={preset.compensatesId} />}
        {preset?.rescheduledFromId && <input type="hidden" name="rescheduledFromId" value={preset.rescheduledFromId} />}
        <div className="sm:col-span-2">
          <PatientPicker
            patients={patients}
            defaultId={preset?.patientId}
            canCreate={!!props.form.canCreatePatient}
            onCreated={(p) => setCreated((c) => [{ id: p.id, name: p.name, phone: p.phone, phoneTo: null, hint: "cadastrado agora" }, ...c])}
            onChange={(id) => { setPatientId(id); setPackageId(""); }}
          />
        </div>
        {patientId && (
          <div className="sm:col-span-2">
            <label className="label" htmlFor="n-packageId">Pacote / autorização</label>
            <select className="input" id="n-packageId" name="packageId" value={packageId} onChange={(e) => choosePackage(e.target.value)}>
              <option value="">Avulso (sem pacote)</option>
              {patientPackages.map((p) => <option key={p.id} value={p.id} disabled={p.available === 0}>{LIGHT_EMOJI[p.light]} {p.label}{p.expired ? " (vencido)" : ""}</option>)}
            </select>
            {pkg && <p className="mt-1 flex items-center gap-1.5 text-xs text-gray-600"><LightDot light={pkg.light} /> Pacote com {LIGHT_LABEL[pkg.light]}.</p>}
            {spent && (
              <p className="mt-1 rounded bg-red-50 p-2 text-xs text-red-800">
                Paciente sem saldo: nenhuma sessão livre nos pacotes. <Link href={`/pacientes/${patientId}#pacotes`} className="font-medium underline">Renovar pacote</Link>
              </p>
            )}
            {patientPackages.length === 0 && (
              <p className="mt-0.5 text-[11px] text-gray-500">
                Este paciente não tem pacote com saldo. <Link href={`/pacientes/${patientId}#pacotes`} className="underline">Abrir pacote na ficha</Link>
              </p>
            )}
          </div>
        )}
        <div>
          <label className="label" htmlFor="n-professionalId">Profissional</label>
          <select className="input" id="n-professionalId" name="professionalId" value={profId} onChange={(e) => setProfId(e.target.value)} required>
            <option value="">Selecione…</option>
            {props.professionals.map((p) => <option key={p.id} value={p.id}>{p.name}{p.sub ? ` · ${p.sub}` : ""}</option>)}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="n-serviceId">Serviço</label>
          <select className="input" id="n-serviceId" name="serviceId" value={serviceId} onChange={(e) => setServiceId(e.target.value)} required disabled={!!pkg}>
            <option value="">Selecione…</option>
            {(pkg || !services.length ? props.form.services : services).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select>
          {pkg && <input type="hidden" name="serviceId" value={serviceId} />}
        </div>
        <div className="sm:col-span-2">
          <SlotSuggestions
            fields={slot}
            from={when.date && when.date > props.today ? when.date : props.today}
            onPick={(x) => { setProfId(x.professionalId); setRoomId(x.roomId); setWhen({ date: x.date, time: fmtHM(x.minutes) }); }}
          />
        </div>
        <div>
          <label className="label" htmlFor="n-roomId">Sala</label>
          <select className="input" id="n-roomId" name="roomId" value={roomId} onChange={(e) => setRoomId(e.target.value)} required>
            <option value="">Selecione…</option>
            {props.rooms.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="n-insuranceId">Convênio</label>
          <select className="input" id="n-insuranceId" name="insuranceId" value={insuranceId} onChange={(e) => setInsuranceId(e.target.value)}>
            <option value="">Particular</option>
            {props.form.providers.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="n-date">{single || !rec.everyWeeks ? "Data" : "1ª sessão"}</label>
          <input className="input" id="n-date" name="date" type="date" value={when.date} onChange={(e) => setWhen({ ...when, date: e.target.value })} required />
        </div>
        <div>
          <label className="label" htmlFor="n-time">Hora</label>
          <input className="input" id="n-time" name="time" type="time" step={300} value={when.time} onChange={(e) => setWhen({ ...when, time: e.target.value })} required />
        </div>

        <div className="sm:col-span-2"><SlotStatus check={check} checking={checking} onRoom={setRoomId} /></div>

        <fieldset className={`rounded-md border p-3 text-sm sm:col-span-2 ${overbook ? "border-dashed border-amber-500 bg-amber-50" : "border-gray-200"}`}>
          <label className="flex items-center gap-2 font-medium">
            <input type="checkbox" name="encaixe" value="1" checked={overbook} onChange={(e) => { setOverbook(e.target.checked); setAnswered(state); }} />
            Encaixe {check?.conflicts.length ? "(marcar mesmo com o conflito acima)" : "(permite horário já ocupado ou bloqueado, com autorização)"}
          </label>
          {overbook && (
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              {props.form.overbookManagers === null ? (
                <p className="self-center text-xs text-amber-900">O encaixe fica registrado como autorizado por você.</p>
              ) : (
                <div>
                  <label className="label" htmlFor="n-auth">Quem autorizou *</label>
                  <select className="input" id="n-auth" name="authorizedBy" required defaultValue="">
                    <option value="">Selecione…</option>
                    {[...new Set([props.professionals.find((p) => p.id === profId)?.name, ...props.form.overbookManagers])].filter(Boolean).map((n) => <option key={n} value={n}>{n}</option>)}
                  </select>
                </div>
              )}
              <div>
                <label className="label" htmlFor="n-why">Motivo</label>
                <input className="input" id="n-why" name="overbookReason" maxLength={200} placeholder="Ex.: urgência" />
              </div>
            </div>
          )}
        </fieldset>

        {!single && (
          <fieldset className="grid gap-2 rounded-md border border-gray-200 p-3 sm:col-span-2 sm:grid-cols-3">
            <legend className="px-1 text-xs font-medium text-gray-600">Agendamento recorrente</legend>
            <div>
              <label className="label" htmlFor="n-everyWeeks">Repetir</label>
              <select className="input" id="n-everyWeeks" name="everyWeeks" value={rec.everyWeeks} onChange={(e) => setRec({ ...rec, everyWeeks: Number(e.target.value), count: Number(e.target.value) ? Math.max(rec.count, pkg?.available ?? 4) : 1 })}>
                <option value={0}>Não repete</option>
                <option value={1}>Toda semana</option>
                <option value={2}>A cada 2 semanas</option>
                <option value={4}>A cada 4 semanas</option>
              </select>
            </div>
            {rec.everyWeeks > 0 && (
              <>
                <div>
                  <label className="label" htmlFor="n-count">Nº de sessões</label>
                  <input className="input" id="n-count" name="count" type="number" min={1} max={104} value={rec.count} onChange={(e) => setRec({ ...rec, count: Number(e.target.value) || 1 })} />
                </div>
                <div>
                  <label className="label" htmlFor="n-until">Até (opcional)</label>
                  <input className="input" id="n-until" name="until" type="date" value={rec.until} min={when.date} onChange={(e) => setRec({ ...rec, until: e.target.value })} />
                </div>
                <div className="sm:col-span-3">
                  <span className="label">Dias da semana</span>
                  <div className="flex flex-wrap gap-1">
                    {WEEKDAY_SHORT.map((w, i) => {
                      const on = rec.weekdays.length ? rec.weekdays.includes(i) : when.date ? weekday(when.date) === i : false;
                      return (
                        <label key={w} className={`cursor-pointer rounded border px-2 py-1 text-xs ${on ? "border-transparent text-white" : "border-gray-300 text-gray-600"}`} style={on ? { background: "var(--cor-primaria)" } : undefined}>
                          <input
                            type="checkbox" name="weekdays" value={i} checked={on} className="sr-only"
                            onChange={() => {
                              const base = rec.weekdays.length ? rec.weekdays : when.date ? [weekday(when.date)] : [];
                              const next = base.includes(i) ? base.filter((x) => x !== i) : [...base, i].sort();
                              setRec({ ...rec, weekdays: next });
                            }}
                          />
                          {w}
                        </label>
                      );
                    })}
                  </div>
                </div>
                <div className="sm:col-span-3">
                  <span className="label">Se algum horário estiver ocupado</span>
                  <div className="flex flex-wrap gap-3 text-sm">
                    <label className="flex items-center gap-1"><input type="radio" name="onConflict" value="parar" defaultChecked /> não agendar nada e me avisar</label>
                    <label className="flex items-center gap-1"><input type="radio" name="onConflict" value="pular" /> pular as datas ocupadas</label>
                  </div>
                </div>
              </>
            )}
            {dates.length > 1 && (
              <p className="text-xs text-gray-600 sm:col-span-3">
                <strong>{dates.length} sessões:</strong> {dates.slice(0, 12).map(dm).join(", ")}{dates.length > 12 && ` … até ${dm(dates[dates.length - 1])}`}
              </p>
            )}
          </fieldset>
        )}
        {pkg && (
          <p className={`rounded p-2 text-xs sm:col-span-2 ${overPackage || afterExpiry.length ? "bg-red-50 text-red-700" : "bg-sky-50 text-sky-800"}`}>
            Pacote: {pkg.available} sessão(ões) livre(s) de {pkg.total}. Este agendamento usa {dates.length}
            {overPackage && `: passa do saldo em ${dates.length - pkg.available}. Diminua a quantidade ou abra um novo pacote.`}
            {afterExpiry.length > 0 && `. ${afterExpiry.length} data(s) depois do vencimento do pacote.`}
            {!overPackage && !afterExpiry.length && `; restarão ${pkg.available - dates.length} livre(s).`}
          </p>
        )}
        <div className="sm:col-span-2">
          <label className="label" htmlFor="n-notes">Observação</label>
          <input className="input" id="n-notes" name="notes" />
        </div>
        {state && state !== answered && <p className={`text-sm sm:col-span-2 ${state.ok ? "text-lime-700" : "text-red-600"}`}>{state.message}</p>}
        <div className="flex gap-2 sm:col-span-2">
          <button className="btn" disabled={pending || !!state?.ok}>{pending ? "Agendando…" : overbook ? "Marcar encaixe" : dates.length > 1 ? `Agendar ${dates.length} sessões` : "Agendar"}</button>
          <button type="button" className="btn-ghost px-3 text-sm" onClick={props.onClose}>Fechar</button>
          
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

const LIGHT_EMOJI = { verde: "🟢", amarelo: "🟡", vermelho: "🔴" } as const;

/** Busca de paciente por nome ou CPF, com lista de sugestões. */
function PatientPicker({ patients, defaultId, onChange, canCreate, onCreated }: {
  patients: (Opt & { hint?: string })[];
  defaultId?: string;
  onChange?: (id: string) => void;
  canCreate?: boolean;
  onCreated?: (p: { id: string; name: string; phone: string | null }) => void;
}) {
  const initial = patients.find((p) => p.id === defaultId);
  const [query, setQuery] = useState(initial?.name ?? "");
  const [chosen, setChosen] = useState<string>(initial?.id ?? "");
  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState<null | { name: string; phone: string; birthDate: string; cpf: string; guardianName: string; error?: string; existing?: { id: string; name: string; usable: boolean }[]; canForce?: boolean }>(null);
  const blank = (name: string) => ({ name, phone: "", birthDate: "", cpf: "", guardianName: "" });
  const edit = (over: object) => setCreating((c) => c && { ...c, ...over, error: undefined, existing: undefined, canForce: undefined });
  const [saving, startSaving] = useTransition();
  const pick = (id: string, name: string) => { setChosen(id); onChange?.(id); setQuery(name); setOpen(false); setCreating(null); };
  const create = (confirmedNew = false) => {
    if (!creating) return;
    startSaving(async () => {
      const r = await quickCreatePatient({ name: creating.name, phone: creating.phone, birthDate: creating.birthDate, cpf: creating.cpf, guardianName: creating.guardianName, confirmedNew });
      if (r.ok) { onCreated?.(r); pick(r.id, r.name); }
      else setCreating({ ...creating, error: r.message, existing: r.existing, canForce: r.canForce });
    });
  };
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
      {query && !chosen && !open && !creating && (
        <p className="mt-1 text-xs text-red-600">
          Escolha o paciente na lista.
          {canCreate && query.trim().length >= 3 && (
            <> Não achou? <button type="button" className="font-medium underline" onClick={() => setCreating(blank(query.trim()))}>Cadastrar “{query.trim()}”</button></>
          )}
        </p>
      )}
      {creating && (
        <div className="mt-2 grid gap-2 rounded-md border border-sky-200 bg-sky-50 p-3 sm:grid-cols-2">
          <p className="text-sm font-medium sm:col-span-2">Paciente novo</p>
          <div>
            <label className="label" htmlFor="qp-name">Nome completo *</label>
            <input className="input" id="qp-name" value={creating.name} onChange={(e) => edit({ name: e.target.value })} />
          </div>
          <div>
            <label className="label" htmlFor="qp-phone">WhatsApp (do paciente ou responsável)</label>
            <input className="input" id="qp-phone" type="tel" inputMode="tel" placeholder="(16) 99999-9999" value={creating.phone} onChange={(e) => edit({ phone: e.target.value })} />
          </div>
          <div>
            <label className="label" htmlFor="qp-birth">Nascimento</label>
            <input className="input" id="qp-birth" type="date" value={creating.birthDate} onChange={(e) => edit({ birthDate: e.target.value })} />
          </div>
          <div>
            <label className="label" htmlFor="qp-cpf">CPF</label>
            <input className="input" id="qp-cpf" inputMode="numeric" value={creating.cpf} onChange={(e) => edit({ cpf: e.target.value })} />
          </div>
          <div className="sm:col-span-2">
            <label className="label" htmlFor="qp-resp">Responsável (se for criança)</label>
            <input className="input" id="qp-resp" value={creating.guardianName} onChange={(e) => edit({ guardianName: e.target.value })} />
          </div>
          {creating.error && (
            <div className="rounded bg-amber-50 p-2 text-sm text-amber-900 sm:col-span-2" role="alert">
              <p>{creating.error}</p>
              {creating.existing?.map((x) => (
                <p key={x.id} className="mt-1">
                  {x.usable ? <button type="button" className="btn" onClick={() => pick(x.id, x.name)}>Usar a ficha de {x.name}</button> : <Link className="underline" href={`/pacientes/${x.id}`}>Abrir a ficha de {x.name}</Link>}
                </p>
              ))}
              {creating.canForce && <button type="button" className="mt-2 text-xs underline" disabled={saving} onClick={() => create(true)}>É outra pessoa (irmão, por exemplo): cadastrar mesmo assim</button>}
            </div>
          )}
          <div className="flex gap-1 sm:col-span-2">
            <button type="button" className="btn" disabled={saving} onClick={() => create()}>{saving ? "Salvando…" : "Cadastrar e continuar"}</button>
            <button type="button" className="btn-ghost" onClick={() => setCreating(null)}>Cancelar</button>
          </div>
          <p className="text-[11px] text-gray-600 sm:col-span-2">O sistema confere se já existe ficha com o mesmo CPF, telefone ou nome. A ficha fica marcada como incompleta até alguém preencher o resto em Pacientes.</p>
        </div>
      )}
      {open && (matches.length > 0 || (canCreate && query.trim().length >= 3)) && (
        <ul className="absolute z-10 mt-1 flex max-h-64 w-full flex-col overflow-auto rounded-md border border-gray-200 bg-white shadow-lg">
          {canCreate && query.trim().length >= 3 && !chosen && (
            <li className="order-last border-t border-gray-100">
              <button
                type="button"
                className="w-full px-3 py-1.5 text-left text-sm font-medium hover:bg-sky-50"
                style={{ color: "var(--cor-primaria)" }}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => { setOpen(false); setCreating(blank(query.trim())); }}
              >
                + Cadastrar “{query.trim()}” como paciente novo
              </button>
            </li>
          )}
          {matches.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                className="w-full px-3 py-1.5 text-left text-sm hover:bg-gray-50"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(p.id, p.name)}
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
          {ev.packageLabel && (<><dt className="text-gray-500">Pacote</dt><dd>{ev.packageLight && <><LightDot light={ev.packageLight} /> </>}{ev.packageLabel}</dd></>)}
          {ev.confirmation && (<><dt className="text-gray-500">Confirmado</dt><dd>{ev.confirmation}</dd></>)}
          {ev.overbookInfo && (<><dt className="text-gray-500">Encaixe</dt><dd>{ev.overbookInfo}</dd></>)}
          {ev.seriesId && (<><dt className="text-gray-500">Recorrência</dt><dd>faz parte de uma série</dd></>)}
          {journey && (<><dt className="text-gray-500">Jornada</dt><dd>{journey}</dd></>)}
          {ev.notes && (<><dt className="text-gray-500">Observação</dt><dd>{ev.notes}</dd></>)}
        </dl>

        {ev.notifyProfessional && (
          <a className="btn-ghost border-green-600 px-3 py-1.5 text-sm text-green-700" href={ev.notifyProfessional} target="_blank" rel="noreferrer">Avisar {ev.professionalName} no WhatsApp</a>
        )}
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
              vars={{ paciente: ev.patientName, responsavel: ev.phoneTo, data: ev.date, hora: fmtHM(ev.startMin), profissional: ev.professionalName, servico: ev.serviceName, sala: ev.roomName, clinica: props.wa.clinic, link: ev.confirmLink }}
            />
          )}
          {props.canWrite && canMove(ev) && !moving && (
            <button type="button" className="btn-ghost px-3 py-1.5 text-sm" onClick={() => setMoving(true)}>Remarcar</button>
          )}
          {props.canWrite && ev.status === "FALTOU" && (
            <Link className="btn-ghost px-3 py-1.5 text-sm" href={`/agenda?compensa=${ev.id}&data=${ev.date}`}>Agendar encaixe (repor falta)</Link>
          )}
        </div>

        {props.canWrite && ev.seriesId && ["AGENDADO", "CONFIRMADO"].includes(ev.status) && <CancelSeries id={ev.id} onDone={props.onClose} />}

        {moving && <MoveForm ev={ev} professionals={props.professionals} rooms={props.rooms} onDone={props.onClose} />}
      </div>
    </Modal>
  );
}

function CancelSeries(props: { id: string; onDone: () => void }) {
  const [result, setResult] = useState<ActionResult>(null);
  const [pending, start] = useTransition();
  return (
    <div className="text-sm">
      <button
        type="button"
        className="btn-ghost px-3 py-1.5 text-sm text-red-700"
        disabled={pending || !!result?.ok}
        onClick={() =>
          window.confirm("Cancelar esta sessão e todas as seguintes da série (as que ainda não aconteceram)?") &&
          start(async () => {
            const r = await cancelSeries(props.id);
            setResult(r);
            if (r?.ok) setTimeout(props.onDone, 1200);
          })
        }
      >
        {pending ? "Cancelando…" : "Cancelar esta e as próximas da série"}
      </button>
      {result && <p className={result.ok ? "text-lime-700" : "text-red-600"}>{result.message}</p>}
    </div>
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
