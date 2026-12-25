"use client";
import { useActionState, useEffect, useState, useTransition } from "react";
import { keepValues } from "@/lib/keep-form";
import { removeBlock, saveBlock, type BlockState } from "../actions/blocks";
import { Modal } from "./dialogs";
import type { CalBlock, Resource } from "./types";

export type BlockDraft = { date: string; time?: string; endTime?: string; professionalId?: string; roomId?: string };

/** Criar, editar ou remover um bloqueio de agenda (almoço, férias, reunião, manutenção de sala). */
export function BlockDialog(props: {
  block?: CalBlock;
  draft?: BlockDraft;
  professionals: Resource[];
  rooms: Resource[];
  /** Profissional: só bloqueia a própria agenda */
  ownOnly: boolean;
  onClose: () => void;
}) {
  const { block: b, draft: d, onClose } = props;
  const [state, action, pending] = useActionState<BlockState, FormData>(saveBlock, null);
  const [removed, setRemoved] = useState<BlockState>(null);
  const [removing, start] = useTransition();
  const [allDay, setAllDay] = useState(b?.allDay ?? false);
  const [startDate, setStartDate] = useState(b?.startDate ?? d?.date ?? "");
  const [endDate, setEndDate] = useState(b?.endDate ?? d?.date ?? "");
  const [repeat, setRepeat] = useState(false);
  const target = b
    ? b.professionalId ? `p:${b.professionalId}` : b.roomId ? `s:${b.roomId}` : "clinica"
    : d?.professionalId ? `p:${d.professionalId}` : d?.roomId && !props.ownOnly ? `s:${d.roomId}` : props.professionals[0] ? `p:${props.professionals[0].id}` : "clinica";
  const result = removed ?? state;
  // Fecha sozinho, a não ser que haja atendimentos no período para a pessoa ler
  const calm = result?.ok && !result.message.includes("Atenção");
  useEffect(() => {
    if (!calm) return;
    const t = setTimeout(onClose, 1000);
    return () => clearTimeout(t);
  }, [calm, onClose]);
  const remove = (scope: "um" | "seguintes") => {
    if (!window.confirm(scope === "um" ? "Remover este bloqueio e liberar o horário?" : "Remover este bloqueio e todos os seguintes da série?")) return;
    start(async () => setRemoved(await removeBlock(b!.id, scope)));
  };
  return (
    <Modal title={b ? "Bloqueio de agenda" : "Bloquear agenda"} onClose={onClose}>
      <form onSubmit={keepValues(action)} className="grid gap-3 sm:grid-cols-2">
        {b && <input type="hidden" name="id" value={b.id} />}
        <div className="sm:col-span-2">
          <label className="label" htmlFor="b-target">O que bloquear</label>
          <select className="input" id="b-target" name="target" defaultValue={target}>
            {!props.ownOnly && <option value="clinica">Clínica toda (feriado, recesso)</option>}
            <optgroup label="Profissional">{props.professionals.map((p) => <option key={p.id} value={`p:${p.id}`}>{p.name}</option>)}</optgroup>
            {!props.ownOnly && <optgroup label="Sala">{props.rooms.map((r) => <option key={r.id} value={`s:${r.id}`}>{r.name}</option>)}</optgroup>}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="b-start">De</label>
          <input className="input" id="b-start" type="date" name="startDate" required value={startDate} onChange={(e) => { setStartDate(e.target.value); if (!endDate || endDate < e.target.value) setEndDate(e.target.value); }} />
        </div>
        <div>
          <label className="label" htmlFor="b-end">Até</label>
          <input className="input" id="b-end" type="date" name="endDate" required min={startDate} value={endDate} onChange={(e) => setEndDate(e.target.value)} />
        </div>
        <label className="flex items-center gap-2 text-sm sm:col-span-2">
          <input type="checkbox" name="allDay" value="1" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} /> Dia inteiro
        </label>
        {!allDay && (
          <>
            <div>
              <label className="label" htmlFor="b-st">Hora de início</label>
              <input className="input" id="b-st" type="time" step={300} name="startTime" required defaultValue={b?.startTime ?? d?.time ?? ""} />
            </div>
            <div>
              <label className="label" htmlFor="b-et">Hora de fim</label>
              <input className="input" id="b-et" type="time" step={300} name="endTime" required defaultValue={b?.endTime ?? d?.endTime ?? ""} />
            </div>
            {endDate > startDate && <p className="text-xs text-gray-500 sm:col-span-2">O bloqueio é contínuo, do início no primeiro dia ao fim no último. Para o mesmo horário toda semana, use um dia só e marque a repetição.</p>}
          </>
        )}
        <div className="sm:col-span-2">
          <label className="label" htmlFor="b-reason">Motivo</label>
          <input className="input" id="b-reason" name="reason" required maxLength={120} list="b-reasons" defaultValue={b?.reason ?? ""} placeholder="Almoço, férias, reunião…" />
          <datalist id="b-reasons">{["Almoço", "Férias", "Reunião", "Feriado", "Curso", "Consulta médica", "Manutenção da sala"].map((x) => <option key={x} value={x} />)}</datalist>
        </div>
        {!b && (
          <div className="flex flex-wrap items-center gap-2 text-sm sm:col-span-2">
            <label className="flex items-center gap-2"><input type="checkbox" checked={repeat} onChange={(e) => setRepeat(e.target.checked)} /> Repetir toda semana até</label>
            {repeat && <input className="input-inline" type="date" name="repeatUntil" required min={startDate} aria-label="Repetir até" />}
          </div>
        )}
        {b && (
          <p className="text-xs text-gray-500 sm:col-span-2">
            Criado por {b.createdBy}{b.updatedBy && `, alterado por ${b.updatedBy}`}{b.series && " · faz parte de uma série semanal"}
          </p>
        )}
        {result && <p className={`text-sm sm:col-span-2 ${result.ok ? "text-lime-700" : "text-red-600"}`}>{result.message}</p>}
        <div className="flex flex-wrap gap-2 sm:col-span-2">
          <button className="btn" disabled={pending || removing || !!result?.ok}>{pending ? "Salvando…" : b ? "Salvar" : "Bloquear"}</button>
          {b && <button type="button" className="btn-ghost px-3 text-sm text-red-700" disabled={removing || !!result?.ok} onClick={() => remove("um")}>Remover bloqueio</button>}
          {b?.series && <button type="button" className="btn-ghost px-3 text-sm text-red-700" disabled={removing || !!result?.ok} onClick={() => remove("seguintes")}>Remover este e os seguintes</button>}
          <button type="button" className="btn-ghost px-3 text-sm" onClick={onClose}>Fechar</button>
        </div>
      </form>
    </Modal>
  );
}
