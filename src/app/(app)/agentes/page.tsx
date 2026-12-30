import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { getClient } from "@/lib/branding";
import { brl, fmtDate, fmtTime, todaySP } from "@/lib/format";
import { agentsFor, canReview, centsOf, countBySeverity, reviewKey, SEVERITY_LABEL, summaryText, type AgentReport, type Group, type Severity } from "@/lib/agents/catalog";
import { rememberSummary, runAgents } from "@/lib/agents/run";
import { reopenAgentItem } from "../actions/agents";
import { ReviewForm } from "./review-form";

export const metadata = { title: "Agentes de gestão" };

const TONE: Record<Severity, { badge: string; border: string }> = {
  critico: { badge: "bg-red-100 text-red-800", border: "#dc2626" },
  atencao: { badge: "bg-amber-100 text-amber-800", border: "#f59e0b" },
  aviso: { badge: "bg-sky-100 text-sky-800", border: "#7dd3fc" },
};
const FIRST = 8;

/** Agentes de gestão: cada um confere uma área e mostra o que está errado, quanto custa e o que fazer. */
export default async function Agentes({ searchParams }: { searchParams: Promise<{ agente?: string }> }) {
  const user = await requireUser();
  if (!agentsFor(user.role).length) redirect("/?negado=1");
  const { agente } = await searchParams;
  const now = new Date();
  const reports = await runAgents(user.role, now);
  rememberSummary(user.role, reports, now);
  const chosen = reports.find((r) => r.agent.key === agente);
  const shown = chosen ? [chosen] : reports;
  const total = countBySeverity(reports);
  const reviewed = shown.flatMap((r) => r.reviewed);
  const [y, m, d] = todaySP(now).split("-");
  const text = summaryText(getClient().nomeCurto, `${d}/${m}/${y}`, reports);
  const button = (on: boolean) => `card block p-3 hover:border-gray-400 ${on ? "ring-2 ring-sky-300" : ""}`;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="max-w-3xl">
          <h1 className="h1 mb-0">Agentes de gestão</h1>
          <p className="text-sm text-gray-600">
            Cada agente confere uma área da clínica e aponta o que está errado, quanto custa e o que fazer. Eles não alteram dados, não pagam e não enviam mensagens.
          </p>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <span className="text-xs text-gray-500">conferido às {fmtTime(now)}</span>
          <a className="btn-ghost" href={chosen ? `/agentes?agente=${chosen.agent.key}` : "/agentes"}>Conferir de novo</a>
          <a className="btn" style={{ background: "#15803d" }} href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer">Mandar resumo no WhatsApp</a>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-3">
        {(Object.keys(total) as Severity[]).map((s) => (
          <div key={s} className="card p-3"><p className="text-xs text-gray-500">{SEVERITY_LABEL[s]}</p><p className="text-2xl font-semibold" style={{ color: s === "critico" && total[s] ? "#b91c1c" : undefined }}>{total[s]}</p></div>
        ))}
      </div>

      <nav aria-label="Agentes" className="grid grid-cols-2 gap-2 md:grid-cols-5">
        {reports.map((r) => <AgentTile key={r.agent.key} r={r} on={r === chosen} className={button(r === chosen)} />)}
      </nav>
      {chosen && <Link className="text-sm underline" href="/agentes">Ver todos os agentes</Link>}

      {shown.map((r) => (r.failed || r.groups.length > 0 || r === chosen) && (
        <section key={r.agent.key} className="space-y-2">
          <div><h2 className="h2 mb-0">{r.agent.name}</h2><p className="text-xs text-gray-600">{r.agent.mission}.</p></div>
          {r.failed && <p className="card text-sm text-red-800" style={{ borderColor: "#dc2626" }}>Este agente não conseguiu conferir agora. Isso não quer dizer que está tudo certo: tente de novo e, se continuar, avise o suporte.</p>}
          {!r.failed && r.groups.length === 0 && <p className="card text-sm text-gray-600">Nada pendente nesta área.</p>}
          {r.groups.map((g) => <GroupCard key={g.check} g={g} agent={r.agent.key} review={canReview(user.role, g)} />)}
        </section>
      ))}

      {!chosen && reports.every((r) => !r.failed && !r.groups.length) && <p className="card text-center text-gray-600">Nenhuma pendência encontrada em nenhuma área.</p>}

      {reviewed.length > 0 && (
        <details className="card">
          <summary className="cursor-pointer text-sm font-medium">Já conferidos ({reviewed.length})</summary>
          <p className="mt-1 text-xs text-gray-600">Saíram da lista com um motivo. Voltam sozinhos se o dado mudar ou quando o prazo acabar.</p>
          <ul className="mt-2 divide-y divide-gray-100 text-sm">
            {reviewed.map((i) => (
              <li key={reviewKey(i.check, i)} className="flex flex-wrap items-center gap-2 py-1.5">
                <div className="min-w-0 flex-1">
                  <Link className="font-medium hover:underline" href={i.href}>{i.label}</Link> <span className="text-xs text-gray-600">{i.title}</span>
                  <p className="text-xs text-gray-600">“{i.note}” · {i.byName}, {fmtDate(i.reviewedAt)}{i.until ? ` · volta em ${fmtDate(i.until)}` : ""}</p>
                </div>
                <form action={reopenAgentItem}><input type="hidden" name="key" value={reviewKey(i.check, i)} /><button className="btn-ghost">Voltar para a lista</button></form>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function AgentTile({ r, on, className }: { r: AgentReport; on: boolean; className: string }) {
  const n = countBySeverity([r]);
  const worst = (Object.keys(n) as Severity[]).find((s) => n[s]);
  return (
    <Link href={on ? "/agentes" : `/agentes?agente=${r.agent.key}`} aria-current={on ? "true" : undefined} className={className}>
      <p className="text-sm font-medium leading-tight">{r.agent.name}</p>
      {r.failed ? <span className="text-xs font-medium text-red-700">não conseguiu conferir</span>
        : worst ? <span className={`mt-1 inline-block rounded-full px-2 py-0.5 text-xs font-medium ${TONE[worst].badge}`}>{n[worst]} · {SEVERITY_LABEL[worst].toLowerCase()}</span>
        : <span className="mt-1 inline-block rounded-full bg-lime-100 px-2 py-0.5 text-xs font-medium text-lime-800">em dia ✓</span>}
    </Link>
  );
}

function GroupCard({ g, agent, review }: { g: Group; agent: string; review: boolean }) {
  const cents = centsOf(g);
  const row = (i: Group["items"][number]) => (
    <li key={i.key} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5">
      <div className="min-w-0 flex-1 basis-56">
        <Link className="font-medium hover:underline" href={i.href}>{i.label}</Link>
        <p className="text-xs text-gray-600">{i.detail}</p>
      </div>
      {i.cents ? <span className="whitespace-nowrap font-medium tabular-nums">{brl(i.cents)}</span> : null}
      <Link className="btn-ghost" href={i.href}>Abrir</Link>
      {review && <ReviewForm agent={agent} check={g.check} item={i.key} label={i.label} />}
    </li>
  );
  return (
    <details className="card border-l-4" style={{ borderLeftColor: TONE[g.severity].border }} open={g.severity === "critico"}>
      <summary className="cursor-pointer">
        <span className="text-sm font-medium">{g.title}</span>{" "}
        <span className={`ml-1 rounded-full px-2 py-0.5 text-xs font-medium ${TONE[g.severity].badge}`}>{g.items.length}</span>
        {cents > 0 && <span className="ml-2 text-sm font-semibold tabular-nums">{brl(cents)}</span>}
        <span className="mt-0.5 block text-xs text-gray-600">{g.action}</span>
      </summary>
      <ul className="mt-2 divide-y divide-gray-100 text-sm">{g.items.slice(0, FIRST).map(row)}</ul>
      {g.items.length > FIRST && (
        <details className="mt-1">
          <summary className="cursor-pointer text-xs underline">Mostrar mais {g.items.length - FIRST}</summary>
          <ul className="divide-y divide-gray-100 text-sm">{g.items.slice(FIRST).map(row)}</ul>
        </details>
      )}
    </details>
  );
}
