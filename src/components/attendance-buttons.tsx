import type { Appointment } from "@prisma/client";
import { updateAttendance } from "@/app/(app)/actions/appointments";

/** Botões da jornada do atendimento: confirmar, chegada, início, fim, falta, cancelamento. */
export function AttendanceButtons({ appt, canCancel }: { appt: Appointment; canCancel: boolean }) {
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
      {steps.map((s) => (
        <form key={s.step} action={updateAttendance}>
          <input type="hidden" name="id" value={appt.id} />
          <input type="hidden" name="step" value={s.step} />
          <button className="btn-ghost">{s.label}</button>
        </form>
      ))}
    </div>
  );
}
