import type { Metadata } from "next";
import { db } from "@/lib/db";
import { getClient } from "@/lib/branding";
import { readConfirmToken } from "@/lib/confirm-link";
import { canAnswer } from "@/lib/patient-reply";
import { spDateOf, spMinutesOf, fmtHM, weekday } from "@/lib/calendar";
import { BrandMark } from "@/components/brand-mark";
import { answerAppointment } from "./actions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Confirmação de atendimento", robots: { index: false, follow: false } };

const WEEKDAYS = ["domingo", "segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado"];

/**
 * Página pública que o paciente abre pelo link do lembrete. Mostra só o necessário
 * (primeiro nome, dia, hora, profissional) e dois botões. Abrir a página não muda nada:
 * só o toque num botão registra a resposta (o WhatsApp abre links para gerar a prévia).
 */
export default async function Confirmar({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const c = getClient();
  const id = readConfirmToken(token);
  const appt = id
    ? await db.appointment.findUnique({ where: { id }, include: { patient: { select: { name: true } }, professional: { select: { name: true } }, service: { select: { name: true } } } })
    : null;

  const shell = (body: React.ReactNode) => (
    <main className="flex min-h-screen items-center justify-center bg-gray-50 p-4">
      <div className="card w-full max-w-sm space-y-4">
        <div className="flex items-center gap-3">
          <BrandMark size={34} />
          <p className="text-sm font-semibold leading-tight">{c.nome}</p>
        </div>
        {body}
      </div>
    </main>
  );

  if (!appt) return shell(<p className="text-sm text-gray-700">Este link não é válido. Fale com a recepção da clínica.</p>);

  const date = spDateOf(appt.startsAt);
  const [, m, d] = date.split("-");
  const when = `${WEEKDAYS[weekday(date)]}, ${d}/${m}, às ${fmtHM(spMinutesOf(appt.startsAt))}`;
  const first = appt.patient.name.trim().split(/\s+/)[0];
  const open = canAnswer(appt);

  return shell(
    <>
      <div>
        <p className="text-lg font-semibold">Olá, {first}!</p>
        <p className="text-sm text-gray-700">
          Seu atendimento de <b>{appt.service.name}</b> com <b>{appt.professional.name}</b> está marcado para <b>{when}</b>.
        </p>
      </div>
      {appt.status === "CANCELADO" || appt.status === "REAGENDADO" ? (
        <p className="rounded bg-amber-50 p-3 text-sm text-amber-800">Este horário foi cancelado ou remarcado. Se tiver dúvida, fale com a recepção.</p>
      ) : !open ? (
        <p className="rounded bg-gray-100 p-3 text-sm text-gray-700">Este atendimento não aceita mais resposta por aqui. Fale com a recepção se precisar.</p>
      ) : (
        <>
          {appt.patientReply === "CONFIRMOU" && <p className="rounded bg-green-50 p-3 text-sm text-green-800">Presença confirmada. Obrigado! Até lá.</p>}
          {appt.patientReply === "REMARCAR" && (
            <p className="rounded bg-sky-50 p-3 text-sm text-sky-800">Recebemos seu pedido. A recepção vai falar com você para combinar um novo horário.</p>
          )}
          <form action={answerAppointment} className="grid gap-2">
            <input type="hidden" name="token" value={token} />
            {appt.patientReply !== "CONFIRMOU" && (
              <button name="resposta" value="confirmar" className="btn w-full py-3 text-base" style={{ background: "#16a34a" }}>
                Confirmo minha presença
              </button>
            )}
            {appt.patientReply !== "REMARCAR" && (
              <button name="resposta" value="remarcar" className="btn-ghost w-full py-3 text-base">
                Preciso remarcar
              </button>
            )}
          </form>
          <p className="text-[11px] text-gray-500">Ao tocar, a clínica recebe sua resposta na hora.</p>
        </>
      )}
    </>,
  );
}
