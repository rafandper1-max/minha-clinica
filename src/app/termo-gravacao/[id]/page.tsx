import { notFound, redirect } from "next/navigation";
import { db } from "@/lib/db";
import { currentUser, patientScope } from "@/lib/auth";
import { getClient } from "@/lib/branding";
import { canManageConsent } from "@/lib/recording/service";
import { getRecordingSettings } from "@/lib/recording/settings";
import { fillTerm } from "@/lib/recording/policy";
import { BrandMark } from "@/components/brand-mark";
import { PrintButton } from "../../recibo/[id]/print-button";

export const metadata = { title: "Termo de gravação" };

/** Termo de gravação da sessão, para imprimir e assinar. */
export default async function Termo({ params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) redirect("/login");
  const { id } = await params;
  if (!(await canManageConsent(user, id))) redirect("/?negado=1");
  const patient = await db.patient.findFirst({ where: { id, ...patientScope(user) }, select: { name: true } });
  if (!patient) notFound();
  const c = getClient();
  const s = await getRecordingSettings();
  return (
    <main className="mx-auto max-w-2xl p-6 print:p-0">
      <div className="card space-y-5 print:border-0 print:shadow-none">
        <div className="flex items-center gap-3 border-b border-gray-200 pb-3">
          <BrandMark size={40} />
          <p className="font-semibold">{c.nome}</p>
          <p className="ml-auto text-xs text-gray-500">Versão {s.termVersion}</p>
        </div>
        {!s.termApproved && <p className="rounded bg-amber-50 p-2 text-sm text-amber-800">Texto ainda não revisado pelo advogado. Use só para teste.</p>}
        <p className="whitespace-pre-line text-sm leading-relaxed">{fillTerm(s.term, { paciente: patient.name, clinica: c.nome })}</p>
        <div className="space-y-2 text-sm">
          <p className="font-medium">Minha decisão:</p>
          {s.fono && <p>( &nbsp; ) Autorizo a gravação das sessões de fonoaudiologia.</p>}
          {s.psico && <p>( &nbsp; ) Autorizo a gravação das sessões de psicologia.</p>}
          <p>( &nbsp; ) Não autorizo a gravação.</p>
        </div>
        <div className="grid grid-cols-2 gap-8 pt-10 text-center text-xs">
          <div className="border-t border-gray-400 pt-1">Assinatura do paciente ou responsável legal</div>
          <div className="border-t border-gray-400 pt-1">Nome completo e CPF de quem assina</div>
        </div>
        <p className="pt-4 text-sm">Data: ____ / ____ / ________</p>
      </div>
      <div className="mt-4 text-center"><PrintButton /></div>
    </main>
  );
}
