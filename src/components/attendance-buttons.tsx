"use client";
import type { AppointmentStatus } from "@prisma/client";
import { updateAttendance } from "@/app/(app)/actions/appointments";

type Appt = { id: string; status: AppointmentStatus; arrivedAt: Date | string | null; startedAt: Date | string | null };

const CONFIRM: Record<string, string> = {
  faltou: "Registrar FALTA deste atendimento?",
  cancelar: "Cancelar este atendimento? O horário ficará livre.",
};

/** Botões da jornada do atendimento: confirmar, chegada, início, fim, falta, cancelamento. */
export function AttendanceButtons({ appt, canCancel, size = "sm", only }: { appt: Appt; canCancel: boolean; size?: "sm" | "md"; only?: string[] }) {
  if (["REALIZADO", "CANCELADO", "REAGENDADO", "FALTOU"].includes(appt.status)) return null;
  const steps: { step: string; label: string }[] = [];
  if (appt.status === "AGENDADO") steps.push({ step: "confirmar", label: "Confirmar" });
  if (!appt.arrivedAt) steps.push({ step: "chegou", label: "Chegou" });
  if (!appt.startedAt) steps.push({ step: "iniciar", label: "Iniciar" });
  steps.push({ step: "finalizar", label: "Finalizar" });
  if (!appt.arrivedAt) steps.push({ step: "faltou", label: "Faltou" });
  if (canCancel) steps.push({ step: "cancelar", label: "Cancelar" });
  return (
    <div className="flex flex-wrap gap-1">
      {steps.filter((s) => !only || only.includes(s.step)).map((s) => (
        <form
          key={s.step}
          action={updateAttendance}
          onSubmit={(e) => {
            if (CONFIRM[s.step] && !window.confirm(CONFIRM[s.step])) e.preventDefault();
          }}
        >
          <input type="hidden" name="id" value={appt.id} />
          <input type="hidden" name="step" value={s.step} />
          <button className={size === "md" ? "btn-ghost px-3 py-1.5 text-sm" : "btn-ghost"}>{s.label}</button>
        </form>
      ))}
    </div>
  );
}
