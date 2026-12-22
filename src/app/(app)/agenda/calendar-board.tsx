"use client";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { fmtHM, shiftDate, viewTitle, weekday, WEEKDAY_SHORT, type CalendarView, type ColorBy, type GroupBy } from "@/lib/calendar";
import { STATUS_LABEL } from "@/components/status";
import { BLOCK_PATTERN, STATUS_COLOR } from "./colors";
import { ConfirmMoveDialog, EventDialog, NewAppointmentDialog } from "./dialogs";
import { BlockDialog, type BlockDraft } from "./block-dialog";
import { MonthGrid } from "./month-grid";
import { ListView } from "./list-view";
import { NEW_APPOINTMENT_EVENT } from "@/components/bottom-nav";
import { TimeGrid, type Column, type SlotTarget } from "./time-grid";
import type { CalBlock, CalEvent, CalendarProps } from "./types";

type Params = { data: string; v: CalendarView; por: GroupBy; cor: ColorBy; prof: string; sala: string; cancelados: boolean };

export function CalendarBoard(props: CalendarProps) {
  const router = useRouter();
  const current: Params = {
    data: props.date, v: props.view, por: props.groupBy, cor: props.colorBy,
    prof: props.filterProf, sala: props.filterRoom, cancelados: props.showCancelled,
  };
  const go = (over: Partial<Params>) => {
    const p = { ...current, ...over };
    const q = new URLSearchParams({ data: p.data, v: p.v });
    if (p.por !== "prof") q.set("por", p.por);
    if (p.cor !== "especialidade") q.set("cor", p.cor);
    if (p.prof) q.set("prof", p.prof);
    if (p.sala) q.set("sala", p.sala);
    if (p.cancelados) q.set("cancelados", "1");
    router.push(`/agenda?${q}`);
  };

  const [openId, setOpenId] = useState<string | null>(null);
  const [newAt, setNewAt] = useState<null | { date: string; time?: string; professionalId?: string; roomId?: string }>(
    props.form?.preset ? { date: props.date } : null,
  );
  // Botão "+" da barra de baixo do celular
  useEffect(() => {
    const open = () => setNewAt({ date: props.date });
    window.addEventListener(NEW_APPOINTMENT_EVENT, open);
    return () => window.removeEventListener(NEW_APPOINTMENT_EVENT, open);
  }, [props.date]);
  const [move, setMove] = useState<null | { ev: CalEvent; target: SlotTarget }>(null);
  const [blocking, setBlocking] = useState<null | { block?: CalBlock; draft?: BlockDraft }>(null);
  const closeBlock = useCallback(() => setBlocking(null), []);
  const closeNew = useCallback(() => setNewAt(null), []);
  const closeOpen = useCallback(() => setOpenId(null), []);
  const closeMove = useCallback(() => setMove(null), []);
  const opened = openId ? props.events.find((e) => e.id === openId) : undefined;

  // Celular: dia e semana abrem em lista (cartões); a grade continua disponível no botão "Grade"
  const [layout, setLayout] = useState<"grade" | "lista">("grade");
  useEffect(() => {
    const saved = localStorage.getItem("mc-agenda-layout");
    if (saved === "grade" || saved === "lista") setLayout(saved);
    else if (window.matchMedia("(max-width: 767px)").matches) setLayout("lista");
  }, []);
  const chooseLayout = (v: string) => {
    const l = v === "lista" ? "lista" : "grade";
    setLayout(l);
    localStorage.setItem("mc-agenda-layout", l);
  };
  const asList = layout === "lista" && props.view !== "mes";
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filterCount = [props.filterProf, props.filterRoom, props.showCancelled ? "1" : ""].filter(Boolean).length;

  const columns = buildColumns(props);
  const activeCount = props.events.filter((e) => e.status !== "CANCELADO").length;

  return (
    <div className="space-y-3">
      {/* Barra de navegação */}
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-2 text-xl font-semibold">Agenda</h1>
        <div className="flex items-center rounded-md border border-gray-300 bg-white">
          <button className="px-2.5 py-1 text-sm hover:bg-gray-50" onClick={() => go({ data: shiftDate(props.view, props.date, -1) })} aria-label="Anterior">‹</button>
          <button className="border-x border-gray-300 px-3 py-1 text-sm font-medium hover:bg-gray-50" onClick={() => go({ data: props.today })}>Hoje</button>
          <button className="px-2.5 py-1 text-sm hover:bg-gray-50" onClick={() => go({ data: shiftDate(props.view, props.date, 1) })} aria-label="Próximo">›</button>
        </div>
        <input
          type="date"
          className="input-inline"
          value={props.date}
          onChange={(e) => e.target.value && go({ data: e.target.value })}
          aria-label="Ir para a data"
        />
        <span className="text-sm font-medium text-gray-700">{capitalize(viewTitle(props.view, props.date))}</span>
        <span className="text-xs text-gray-500">· {activeCount} atendimento{activeCount === 1 ? "" : "s"}</span>

        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Segmented
            value={props.view}
            options={[["dia", "Dia"], ["semana", "Semana"], ["mes", "Mês"]]}
            onChange={(v) => go({ v: v as CalendarView })}
          />
          {props.canWrite && props.form && (
            // No celular o "+" fica na barra de baixo
            <span className="hidden md:inline-flex md:gap-2">
              <button className="btn-ghost px-3 py-1.5 text-sm" onClick={() => setBlocking({ draft: { date: props.date, professionalId: props.filterProf || undefined, roomId: props.filterRoom || undefined } })}>Bloquear</button>
              <button className="btn" onClick={() => setNewAt({ date: props.date })}>+ Agendar</button>
            </span>
          )}
        </div>
      </div>

      {/* Filtros */}
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {props.view !== "mes" && (
          <Segmented value={layout} options={[["lista", "Lista"], ["grade", "Grade"]]} onChange={chooseLayout} />
        )}
        {props.view === "dia" && !asList && (
          <Segmented
            value={props.groupBy}
            options={[["prof", "Por profissional"], ["sala", "Por sala"]]}
            onChange={(v) => go({ por: v as GroupBy })}
          />
        )}
        {/* Celular: filtros recolhidos para a agenda aparecer logo */}
        <span className="md:hidden">
          <button type="button" className="btn-ghost px-3 py-1.5 text-sm" aria-expanded={filtersOpen} onClick={() => setFiltersOpen(!filtersOpen)}>
            Filtros{filterCount > 0 ? ` (${filterCount})` : ""} {filtersOpen ? "▴" : "▾"}
          </button>
        </span>
        <div className={`${filtersOpen ? "flex" : "hidden"} w-full flex-wrap items-center gap-2 md:flex md:w-auto`}>
        {props.professionals.length > 1 && (
          <select className="input-inline" value={props.filterProf} onChange={(e) => go({ prof: e.target.value })} aria-label="Profissional">
            <option value="">Todos os profissionais</option>
            {props.professionals.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        )}
        <select className="input-inline" value={props.filterRoom} onChange={(e) => go({ sala: e.target.value })} aria-label="Sala">
          <option value="">Todas as salas</option>
          {props.rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
        </select>
        <label className="flex items-center gap-1.5 text-xs text-gray-600">
          Cores por
          <select className="input-inline" value={props.colorBy} onChange={(e) => go({ cor: e.target.value as ColorBy })}>
            <option value="especialidade">especialidade</option>
            <option value="profissional">profissional</option>
            <option value="status">situação</option>
          </select>
        </label>
        <label className="flex items-center gap-1.5 text-xs text-gray-600">
          <input type="checkbox" checked={props.showCancelled} onChange={(e) => go({ cancelados: e.target.checked })} />
          mostrar cancelados
        </label>
        </div>
      </div>

      {props.view === "mes" ? (
        <MonthGrid
          days={props.days}
          month={props.date.slice(0, 7)}
          today={props.today}
          events={props.events}
          blocks={props.blocks}
          colorBy={props.colorBy}
          onDay={(d) => go({ v: "dia", data: d })}
          onOpen={(e) => setOpenId(e.id)}
        />
      ) : asList ? (
        <ListView
          days={props.days}
          today={props.today}
          events={props.events}
          blocks={props.blocks}
          onBlock={(b) => setBlocking({ block: b })}
          colorBy={props.colorBy}
          canWrite={props.canWrite && !!props.form}
          onOpen={(e) => setOpenId(e.id)}
          onNew={(d) => setNewAt({ date: d })}
        />
      ) : columns.length === 0 ? (
        <div className="card py-10 text-center text-sm text-gray-500">
          Nenhum {props.groupBy === "sala" ? "sala ativa" : "profissional ativo"} para mostrar. Cadastre em Configurações.
        </div>
      ) : (
        <TimeGrid
          columns={columns}
          events={props.events}
          blocks={props.blocks}
          onBlock={(b) => setBlocking({ block: b })}
          start={props.hours.start}
          end={props.hours.end}
          step={props.hours.step}
          colorBy={props.colorBy}
          canWrite={props.canWrite && !!props.form}
          showColumnSub={props.view === "dia"}
          onSlot={(t) => setNewAt({ date: t.date, time: fmtHM(t.min), professionalId: t.professionalId, roomId: t.roomId })}
          onOpen={(e) => setOpenId(e.id)}
          onDrop={(ev, target) => {
            const same = ev.date === target.date && ev.startMin === target.min
              && (!target.professionalId || target.professionalId === ev.professionalId)
              && (!target.roomId || target.roomId === ev.roomId);
            if (!same) setMove({ ev, target });
          }}
        />
      )}

      {!asList && <Legend {...props} />}

      {newAt && props.form && (
        <NewAppointmentDialog wa={props.wa} form={props.form} professionals={props.professionals} rooms={props.rooms} initial={newAt} today={props.today} onClose={closeNew} />
      )}
      {blocking && props.canWrite && (!blocking.block || !props.ownOnly || props.professionals.some((p) => p.id === blocking.block!.professionalId)) && (
        <BlockDialog {...blocking} professionals={props.professionals} rooms={props.rooms} ownOnly={props.ownOnly} onClose={closeBlock} />
      )}
      {opened && (
        <EventDialog ev={opened} wa={props.wa} canWrite={props.canWrite} canAttend={props.canAttend} professionals={props.professionals} rooms={props.rooms} onClose={closeOpen} />
      )}
      {move && (
        <ConfirmMoveDialog ev={move.ev} target={move.target} professionals={props.professionals} rooms={props.rooms} onClose={closeMove} />
      )}
    </div>
  );
}

function buildColumns(props: CalendarProps): Column[] {
  if (props.view === "dia") {
    if (props.groupBy === "sala") {
      return props.rooms
        .filter((r) => !props.filterRoom || r.id === props.filterRoom)
        .map((r) => ({ key: r.id, label: r.name, sub: r.sub, date: props.date, roomId: r.id, match: (e) => e.roomId === r.id }));
    }
    return props.professionals
      .filter((p) => !props.filterProf || p.id === props.filterProf)
      .map((p) => ({
        key: p.id, label: p.name, sub: p.sub, date: props.date, professionalId: p.id,
        // A bolinha do cabeçalho segue a mesma regra de cor dos cartões e da legenda
        color: props.colorBy === "profissional" ? p.color : props.colorBy === "especialidade" ? props.specialties.find((s) => s.name === p.sub)?.color : undefined,
        match: (e) => e.professionalId === p.id,
        hours: props.hoursByProfessional[p.id]?.filter((h) => h.weekday === weekday(props.date)),
      }));
  }
  // Semana: uma coluna por dia (sábado/domingo só se a clínica abre ou se houver atendimento)
  return props.days
    .filter((d) => {
      const wd = weekday(d);
      if (wd === 6 && !props.hours.showSat) return props.events.some((e) => e.date === d);
      if (wd === 0 && !props.hours.showSun) return props.events.some((e) => e.date === d);
      return true;
    })
    .map((d) => ({
      key: d,
      label: `${WEEKDAY_SHORT[weekday(d)]} ${Number(d.slice(8))}/${Number(d.slice(5, 7))}`,
      date: d,
      highlight: d === props.today,
      professionalId: props.filterProf || undefined,
      roomId: props.filterRoom || undefined,
      match: (e) => e.date === d,
      hours: props.filterProf ? props.hoursByProfessional[props.filterProf]?.filter((h) => h.weekday === weekday(d)) : undefined,
    }));
}

function Segmented(props: { value: string; options: [string, string][]; onChange: (v: string) => void }) {
  return (
    <div className="inline-flex overflow-hidden rounded-md border border-gray-300 bg-white text-sm">
      {props.options.map(([v, label]) => (
        <button
          key={v}
          type="button"
          onClick={() => props.onChange(v)}
          className={`px-3 py-1 ${props.value === v ? "font-medium text-white" : "text-gray-700 hover:bg-gray-50"}`}
          style={props.value === v ? { background: "var(--cor-primaria)" } : undefined}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

function Legend(props: CalendarProps) {
  const items =
    props.colorBy === "status"
      ? (["AGENDADO", "CONFIRMADO", "REALIZADO", "FALTOU", "CANCELADO"] as const).map((s) => ({ name: STATUS_LABEL[s], color: STATUS_COLOR[s] }))
      : props.colorBy === "profissional"
        ? props.professionals.map((p) => ({ name: p.name, color: p.color ?? "#999" }))
        : props.specialties.map((s) => ({ name: s.name, color: s.color ?? "#999" }));
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-600">
      {items.map((i) => (
        <span key={i.name} className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: i.color }} />{i.name}</span>
      ))}
      <span className="ml-auto flex flex-wrap gap-x-3 text-gray-500">
        <span><span className="text-sky-600">✓</span> confirmado</span>
        <span><span className="inline-block h-2 w-2 rounded-full bg-lime-500" /> chegou</span>
        <span><span className="inline-block h-2 w-2 rounded-full bg-violet-500" /> em atendimento</span>
        <span><span className="text-lime-700">✔</span> realizado</span>
        <span><span className="text-rose-600">✖</span> faltou</span>
        <span><span className="inline-block h-2.5 w-2.5 rounded-sm border-2 border-dashed border-amber-500 align-middle" /> encaixe</span>
        <span><span className="inline-block h-2.5 w-2.5 rounded-sm align-middle" style={{ background: BLOCK_PATTERN }} /> bloqueado</span>
        {props.canWrite && <span>· clique num horário vazio para agendar · arraste para remarcar</span>}
      </span>
    </div>
  );
}

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
