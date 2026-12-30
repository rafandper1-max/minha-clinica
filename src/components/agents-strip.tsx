import Link from "next/link";
import type { Role } from "@prisma/client";
import { fmtTime } from "@/lib/format";
import { agentsSummary } from "@/lib/agents/run";

/** Resumo dos agentes nas telas Hoje e Painel: o que é crítico aparece sem ninguém precisar procurar. */
export async function AgentsStrip({ role }: { role: Role }) {
  const s = await agentsSummary(role).catch(() => null);
  if (!s) return null;
  const { critico, atencao } = s.counts;
  const calm = !critico && !atencao && !s.failed;
  return (
    <Link href="/agentes" className="card block hover:bg-gray-50" style={{ borderColor: critico || s.failed ? "#dc2626" : atencao ? "#f59e0b" : undefined }}>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-semibold">Agentes de gestão</span>
        {critico > 0 && <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-medium text-red-800">{critico} para resolver já</span>}
        {atencao > 0 && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">{atencao} de atenção</span>}
        {s.failed > 0 && <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-medium text-red-800">{s.failed} agente(s) sem conferir</span>}
        {calm && <span className="rounded-full bg-lime-100 px-2 py-0.5 text-xs font-medium text-lime-800">nada crítico ✓</span>}
        <span className="ml-auto text-xs text-gray-500">conferido às {fmtTime(s.at)}</span>
      </div>
      {s.top.length > 0 && <p className="mt-1 text-xs text-gray-600">{s.top.map((t) => `${t.title} (${t.count})`).join(" · ")}</p>}
    </Link>
  );
}
