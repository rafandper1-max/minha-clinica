import type { Metadata } from "next";
import { db } from "@/lib/db";
import { getClient } from "@/lib/branding";
import { readSurveyToken } from "@/lib/confirm-link";
import { getGrowthSettings } from "@/lib/settings";
import { surveyOpen } from "@/lib/survey";
import { BrandMark } from "@/components/brand-mark";
import { answerSurvey } from "./actions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Pesquisa de satisfação", robots: { index: false, follow: false } };

const tone = (n: number) => (n <= 6 ? "#dc2626" : n <= 8 ? "#d97706" : "#16a34a");

/**
 * Página pública da pesquisa de satisfação (link enviado pelo WhatsApp depois do atendimento).
 * Mostra só o primeiro nome e o profissional. Quem dá 9 ou 10 recebe o convite para avaliar no Google.
 */
export default async function Avaliar({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const c = getClient();
  const id = readSurveyToken(token);
  const appt = id
    ? await db.appointment.findUnique({ where: { id }, select: { status: true, startsAt: true, npsAt: true, npsScore: true, npsComment: true, patient: { select: { name: true } }, professional: { select: { name: true } } } })
    : null;
  const { reviewUrl } = await getGrowthSettings();

  const shell = (body: React.ReactNode) => (
    <main className="flex min-h-screen items-center justify-center bg-gray-50 p-4">
      <div className="card w-full max-w-md space-y-4">
        <div className="flex items-center gap-3">
          <BrandMark size={34} />
          <p className="text-sm font-semibold leading-tight">{c.nome}</p>
        </div>
        {body}
      </div>
    </main>
  );

  if (!appt) return shell(<p className="text-sm text-gray-700">Este link não é válido. Fale com a recepção da clínica.</p>);
  const first = appt.patient.name.trim().split(/\s+/)[0];
  const open = surveyOpen(appt);

  if (appt.npsScore !== null) {
    return shell(
      <>
        <p className="text-lg font-semibold">Obrigado, {first}!</p>
        <p className="text-sm text-gray-700">Recebemos sua nota <b>{appt.npsScore}</b>. Ela ajuda toda a equipe a melhorar.</p>
        {appt.npsScore >= 9 && reviewUrl && (
          <div className="rounded-lg bg-green-50 p-3 text-sm text-green-900">
            <p className="mb-2">Que bom que gostou! Pode contar isso no Google? Leva um minuto e ajuda outras famílias a nos encontrar.</p>
            <a className="btn w-full justify-center py-2.5" style={{ background: "#16a34a" }} href={reviewUrl} target="_blank" rel="noopener noreferrer">
              Avaliar no Google
            </a>
          </div>
        )}
        {appt.npsScore <= 6 && <p className="rounded bg-amber-50 p-3 text-sm text-amber-900">Sentimos muito. A coordenação vai ler seu comentário com atenção.</p>}
        {open && !appt.npsComment && (
          <form action={answerSurvey} className="space-y-2">
            <input type="hidden" name="token" value={token} />
            <input type="hidden" name="nota" value={appt.npsScore} />
            <label className="label" htmlFor="comentario">Quer deixar um comentário?</label>
            <textarea className="input" id="comentario" name="comentario" rows={3} maxLength={500} />
            <button className="btn-ghost w-full">Enviar comentário</button>
          </form>
        )}
      </>,
    );
  }

  if (!open) return shell(<p className="text-sm text-gray-700">Esta pesquisa já foi encerrada. Obrigado!</p>);

  return shell(
    <form action={answerSurvey} className="space-y-4">
      <input type="hidden" name="token" value={token} />
      <div>
        <p className="text-lg font-semibold">Olá, {first}!</p>
        <p className="text-sm text-gray-700">
          De 0 a 10, quanto você recomendaria o atendimento com <b>{appt.professional.name}</b> a um amigo ou familiar?
        </p>
      </div>
      <div className="grid grid-cols-6 gap-1.5 sm:grid-cols-11">
        {Array.from({ length: 11 }, (_, n) => (
          <button key={n} name="nota" value={n} className="rounded-lg border-2 py-2.5 text-base font-semibold" style={{ borderColor: tone(n), color: tone(n) }}>
            {n}
          </button>
        ))}
      </div>
      <div className="flex justify-between text-[11px] text-gray-500"><span>0 = não recomendaria</span><span>10 = com certeza</span></div>
      <div>
        <label className="label" htmlFor="comentario">Comentário (opcional, escreva antes de tocar na nota)</label>
        <textarea className="input" id="comentario" name="comentario" rows={3} maxLength={500} />
      </div>
      <p className="text-[11px] text-gray-500">Sua resposta vai só para a clínica.</p>
    </form>,
  );
}
