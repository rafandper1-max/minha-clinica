import Link from "next/link";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { SectionTabs } from "@/components/section-tabs";
import { financeTabs } from "@/lib/navigation";
import { addDays, brl, dayRangeSP, fmtDay, todaySP } from "@/lib/format";
import { addMonths } from "@/lib/money";
import { monthOf } from "@/lib/finance";
import { isParticular } from "@/lib/pricing";
import { billableRows, conciliationRows, moneyOf, summarize } from "@/lib/billing";
import { DIVERGENT, SITUATIONS, type Situation } from "@/lib/conciliation";
import type { Light } from "@/lib/antiglosa";
import { BillingGroup } from "./client";
import { RowGlosa, SituationBadge } from "./shared";

export const metadata = { title: "Convênios" };

const TABS = [["faturar", "A faturar"], ["lotes", "Lotes"], ["conciliacao", "Conciliação"], ["relatorio", "Relatório"]] as const;
type Search = { aba?: string; convenio?: string; de?: string; ate?: string; situacao?: string; sinal?: string };
const isDate = (d?: string) => (d && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d)) ? d : undefined);

export default async function Convenios({ searchParams }: { searchParams: Promise<Search> }) {
  const user = await requireUser("finance:read");
  const sp = await searchParams;
  const tab = TABS.find(([t]) => t === sp.aba)?.[0] ?? "faturar";
  const today = todaySP();
  const providers = (await db.insuranceProvider.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } })).filter((p) => !isParticular(p.name));
  const insuranceId = providers.find((p) => p.id === sp.convenio)?.id;
  // A faturar olha mais para trás, para nada ficar esquecido; os demais abrem nos últimos 3 meses
  const from = isDate(sp.de) ?? (tab === "faturar" ? addDays(today, -180) : addMonths(monthOf(today), -2));
  const to = isDate(sp.ate) ?? today;
  const filter = { insuranceId, from, to };
  return (
    <div className="space-y-4">
      <SectionTabs tabs={financeTabs(user.role)} active="convenios" />
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="h1 mb-0">Convênios</h1>
        <nav className="flex flex-wrap gap-1 text-sm" aria-label="Convênios">
          {TABS.map(([t, l]) => (
            <Link key={t} href={`/financeiro/convenios?aba=${t}${insuranceId ? `&convenio=${insuranceId}` : ""}`} aria-current={t === tab ? "page" : undefined}
              className={`rounded-full border px-3 py-1 ${t === tab ? "border-transparent text-white" : "border-gray-300 bg-white text-gray-700"}`} style={t === tab ? { background: "var(--cor-primaria)" } : undefined}>{l}</Link>
          ))}
        </nav>
      </div>
      <form className="card flex flex-wrap items-end gap-3" action="/financeiro/convenios">
        <input type="hidden" name="aba" value={tab} />
        <div><label className="label" htmlFor="f-conv">Convênio</label>
          <select className="input" id="f-conv" name="convenio" defaultValue={insuranceId ?? ""}><option value="">Todos</option>{providers.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
        {tab !== "lotes" && (
          <>
            <div><label className="label" htmlFor="f-de">Atendidos de</label><input className="input" id="f-de" name="de" type="date" defaultValue={from} /></div>
            <div><label className="label" htmlFor="f-ate">até</label><input className="input" id="f-ate" name="ate" type="date" defaultValue={to} /></div>
          </>
        )}
        {tab === "faturar" && (
          <div><label className="label" htmlFor="f-sinal">Sinal</label>
            <select className="input" id="f-sinal" name="sinal" defaultValue={sp.sinal ?? ""}><option value="">Todos</option><option value="verde">Verde: pronto</option><option value="amarelo">Amarelo: conferir</option><option value="vermelho">Vermelho: impedido</option></select></div>
        )}
        {tab === "conciliacao" && (
          <div><label className="label" htmlFor="f-sit">Situação</label>
            <select className="input" id="f-sit" name="situacao" defaultValue={sp.situacao ?? ""}><option value="">Só divergências</option><option value="todas">Todas</option>{Object.entries(SITUATIONS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
        )}
        <button className="btn">Filtrar</button>
        {(tab === "conciliacao" || tab === "relatorio") && (
          <a className="btn-ghost ml-auto" href={`/financeiro/convenios/planilha?${new URLSearchParams({ de: from, ate: to, ...(insuranceId ? { convenio: insuranceId } : {}) })}`}>Baixar planilha (Excel)</a>
        )}
      </form>
      {tab === "faturar" && <ToBill filter={filter} canWrite={can(user.role, "finance:write")} isOwner={can(user.role, "payouts:approve")} show={(["verde", "amarelo", "vermelho"].includes(sp.sinal ?? "") ? sp.sinal : "") as Light | ""} />}
      {tab === "lotes" && <Batches insuranceId={insuranceId} today={today} />}
      {tab === "conciliacao" && <Conciliation filter={filter} situation={sp.situacao} canWrite={can(user.role, "finance:write")} />}
      {tab === "relatorio" && <Report filter={filter} />}
    </div>
  );
}

type Filter = { insuranceId?: string; from: string; to: string };

async function ToBill({ filter, canWrite, isOwner, show }: { filter: Filter; canWrite: boolean; isOwner: boolean; show: Light | "" }) {
  const [rows, older] = await Promise.all([
    billableRows(filter),
    db.appointment.count({
      where: {
        status: "REALIZADO", insuranceId: filter.insuranceId ?? { not: null }, startsAt: { lt: dayRangeSP(filter.from).start }, claims: { none: { removedAt: null } },
        insurance: { NOT: { name: { equals: "particular", mode: "insensitive" } } }, OR: [{ packageId: null }, { package: { origin: "CONVENIO" } }],
      },
    }),
  ]);
  const groups = new Map<string, typeof rows>();
  for (const r of rows) groups.set(r.insuranceId, [...(groups.get(r.insuranceId) ?? []), r]);
  return (
    <>
      <p className="text-sm text-gray-600">Atendimentos realizados por convênio que ainda não estão em nenhum lote. Só o verde entra no lote; amarelo pede conferência e vermelho precisa de correção.</p>
      {older > 0 && <p className="rounded bg-amber-50 p-2 text-sm text-amber-800">Há {older} atendimento(s) não faturado(s) antes de {fmtDay(new Date(filter.from))}. Mude a data inicial para vê-los.</p>}
      {[...groups.entries()].sort((a, b) => a[1][0].insurance.localeCompare(b[1][0].insurance)).map(([id, list]) => (
        <BillingGroup key={id} insuranceId={id} name={list[0].insurance} canWrite={canWrite} isOwner={isOwner} show={show}
          rows={list.map((r) => ({
            id: r.id, date: r.date, patientId: r.patientId, patient: r.patient, professional: r.professional, service: r.service, billedCents: r.billedCents, contractedCents: r.contractedCents,
            guideNumber: r.guideNumber ?? "", authorizationNumber: r.authorizationNumber ?? "", authorizedOn: r.authorizedOn ?? "", authorizedUntil: r.authorizedUntil ?? "",
            documents: r.documents, requiredDocuments: r.requiredDocuments, reviewNote: r.reviewNote ?? "", reviewedByName: r.reviewedByName ?? "", issues: r.issues, light: r.light,
          }))} />
      ))}
      {rows.length === 0 && <div className="card py-8 text-center text-sm text-gray-500">Nada a faturar neste período. Os atendimentos por convênio aparecem aqui quando são finalizados na agenda.</div>}
    </>
  );
}

const BATCH_LABEL = { ABERTO: "Montado, falta enviar", ENVIADO: "Enviado", CANCELADO: "Cancelado" } as const;

async function Batches({ insuranceId, today }: { insuranceId?: string; today: string }) {
  const batches = await db.insuranceBatch.findMany({
    where: insuranceId ? { insuranceId } : {},
    include: { insurance: true, claims: { where: { removedAt: null }, include: { payments: { where: { receipt: { canceledAt: null } }, select: { paidCents: true } } } } },
    orderBy: { number: "desc" }, take: 200,
  });
  return (
    <div className="card overflow-x-auto">
      <table className="table">
        <thead><tr><th>Lote</th><th>Convênio</th><th className="text-right">Atend.</th><th className="text-right">Faturado</th><th className="text-right">Recebido</th><th className="text-right">Em aberto</th><th>Previsão</th><th>Situação</th></tr></thead>
        <tbody>
          {batches.map((b) => {
            const m = b.claims.map((c) => moneyOf({ ...c, batch: b }, today));
            const open = m.reduce((s, x) => s + x.pendingCents, 0);
            const glosa = m.reduce((s, x) => s + x.openGlosaCents, 0);
            const late = open > 0 && !!b.dueDate && b.dueDate < new Date(today);
            return (
              <tr key={b.id} className={b.status === "CANCELADO" ? "text-gray-400" : ""}>
                <td><Link className="font-medium underline" href={`/financeiro/convenios/lote/${b.id}`}>Lote {b.number}</Link></td>
                <td>{b.insurance.name}</td>
                <td className="text-right">{b.claims.length}</td>
                <td className="text-right">{brl(b.claims.reduce((s, c) => s + c.billedCents, 0))}</td>
                <td className="text-right">{brl(m.reduce((s, x) => s + x.paidCents, 0))}</td>
                <td className="text-right">{brl(open)}</td>
                <td className={late ? "text-red-700" : ""}>{b.dueDate ? fmtDay(b.dueDate) : "—"}</td>
                <td className="text-xs">{b.status === "ENVIADO" && open === 0 ? "Encerrado" : BATCH_LABEL[b.status]}{late && <span className="text-red-700"> · atrasado</span>}{glosa > 0 && <span className="text-red-700"> · glosa {brl(glosa)}</span>}</td>
              </tr>
            );
          })}
          {batches.length === 0 && <tr><td colSpan={8} className="py-6 text-center text-gray-500">Nenhum lote ainda. Monte o primeiro em <Link className="underline" href="/financeiro/convenios">A faturar</Link>.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

function Kpi({ label, value, hint, alert }: { label: string; value: string; hint?: string; alert?: boolean }) {
  return <div className="card"><div className="text-xs text-gray-500">{label}</div><div className={`text-lg font-semibold ${alert ? "text-red-700" : ""}`}>{value}</div>{hint && <div className="text-[11px] text-gray-500">{hint}</div>}</div>;
}

async function Conciliation({ filter, situation, canWrite }: { filter: Filter; situation?: string; canWrite: boolean }) {
  const all = await conciliationRows(filter);
  const t = summarize(all).reduce((s, x) => ({ unbilled: s.unbilled + x.unbilledCents, n: s.n + x.unbilledCount, pending: s.pending + x.pendingCents, late: s.late + x.lateCents, glosa: s.glosa + x.openGlosaCents }), { unbilled: 0, n: 0, pending: 0, late: 0, glosa: 0 });
  // Pago com valor diferente da tabela também é divergência, mesmo quando bate com o faturado
  const offTable = (r: (typeof all)[number]) => r.paidCents > 0 && r.situation === "PAGO" && r.paidCents !== r.contractedCents;
  const rows = all.filter((r) => (situation === "todas" ? true : situation && situation in SITUATIONS ? r.situation === (situation as Situation) : DIVERGENT.includes(r.situation) || r.changed || offTable(r)));
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-4">
        <Kpi label="Realizado e não enviado" value={brl(t.unbilled)} hint={`${t.n} atendimento(s)`} />
        <Kpi label="Faturado em aberto" value={brl(t.pending)} />
        <Kpi label="Atrasado" value={brl(t.late)} alert={t.late > 0} />
        <Kpi label="Glosa a resolver" value={brl(t.glosa)} alert={t.glosa > 0} />
      </div>
      <div className="card overflow-x-auto">
        <table className="table">
          <thead><tr><th>Data</th><th>Paciente</th><th>Convênio</th><th className="text-right">Tabela</th><th className="text-right">Faturado</th><th className="text-right">Recebido</th><th className="text-right">Diferença</th><th>Situação</th><th></th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.claimId ?? r.appointmentId}>
                <td className="whitespace-nowrap">{fmtDay(new Date(r.date))}</td>
                <td><Link href={`/pacientes/${r.patientId}`} className="font-medium hover:underline">{r.patient}</Link><div className="text-[11px] text-gray-500">{r.service}</div></td>
                <td>{r.insurance}{r.batchId && <div className="text-[11px]"><Link className="underline" href={`/financeiro/convenios/lote/${r.batchId}`}>lote {r.batchNumber}</Link></div>}</td>
                <td className="text-right">{brl(r.contractedCents)}</td>
                <td className="text-right">{r.billedCents ? brl(r.billedCents) : "—"}</td>
                <td className="text-right">{r.paidCents ? brl(r.paidCents) : "—"}</td>
                <td className={`text-right ${r.paidCents && r.paidCents !== r.contractedCents ? "font-medium text-red-700" : "text-gray-400"}`}>{r.paidCents ? brl(r.paidCents - r.contractedCents) : "—"}</td>
                <td>
                  <SituationBadge s={r.situation} />
                  {r.glosaReason && <div className="text-[11px] text-gray-600">{r.glosaReason}</div>}
                  {offTable(r) && <div className="text-[11px] text-red-700">valor diferente da tabela</div>}
                  {r.changed && <div className="text-[11px] text-red-700">atendimento não está mais como realizado</div>}
                </td>
                <td>{r.situation === "NAO_FATURADO" ? <Link className="btn-ghost" href={`/financeiro/convenios?convenio=${r.insuranceId}`}>Faturar</Link> : canWrite && <RowGlosa r={r} />}</td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={9} className="py-6 text-center text-gray-500">{all.length ? "Nenhuma divergência neste período." : "Nenhum atendimento por convênio neste período."}</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-gray-500">Diferença = recebido menos o valor da tabela no dia do faturamento.</p>
    </>
  );
}

async function Report({ filter }: { filter: Filter }) {
  const rows = await conciliationRows(filter);
  const sums = summarize(rows);
  const reasons = new Map<string, { count: number; cents: number; open: number; recovered: number }>();
  for (const r of rows.filter((x) => x.glosaCents > 0)) {
    const g = reasons.get(r.glosaReason ?? "Sem motivo") ?? { count: 0, cents: 0, open: 0, recovered: 0 };
    reasons.set(r.glosaReason ?? "Sem motivo", { count: g.count + 1, cents: g.cents + r.glosaCents, open: g.open + r.openGlosaCents, recovered: g.recovered + r.recoveredCents });
  }
  const total = (k: "contractedCents" | "unbilledCents" | "billedCents" | "paidCents" | "pendingCents" | "glosaCents" | "lostCents" | "recoveredCents") => sums.reduce((s, x) => s + x[k], 0);
  const pct = (a: number, b: number) => (b ? `${((a / b) * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%` : "—");
  return (
    <>
      <div className="card overflow-x-auto">
        <h2 className="h2">Por convênio</h2>
        <table className="table">
          <thead><tr><th>Convênio</th><th className="text-right">Atend.</th><th className="text-right">Realizado (tabela)</th><th className="text-right">Não enviado</th><th className="text-right">Faturado</th><th className="text-right">Recebido</th><th className="text-right">Pendente</th><th className="text-right">Glosado</th><th className="text-right">Recuperado</th><th className="text-right">Perdido</th><th className="text-right">% glosa</th></tr></thead>
          <tbody>
            {sums.map((s) => (
              <tr key={s.insuranceId}>
                <td className="font-medium">{s.insurance}</td><td className="text-right">{s.count}</td><td className="text-right">{brl(s.contractedCents)}</td><td className="text-right">{brl(s.unbilledCents)}</td>
                <td className="text-right">{brl(s.billedCents)}</td><td className="text-right">{brl(s.paidCents)}</td><td className="text-right">{brl(s.pendingCents)}</td>
                <td className="text-right">{brl(s.glosaCents)}</td><td className="text-right">{brl(s.recoveredCents)}</td><td className="text-right">{brl(s.lostCents)}</td><td className="text-right">{pct(s.glosaCents, s.billedCents)}</td>
              </tr>
            ))}
            {sums.length === 0 && <tr><td colSpan={11} className="py-6 text-center text-gray-500">Nenhum atendimento por convênio neste período.</td></tr>}
          </tbody>
          {sums.length > 1 && (
            <tfoot><tr className="font-medium [&>td]:px-2 [&>td]:py-1.5"><td>Total</td><td className="text-right">{rows.length}</td>
              {(["contractedCents", "unbilledCents", "billedCents", "paidCents", "pendingCents", "glosaCents", "recoveredCents", "lostCents"] as const).map((k) => <td key={k} className="text-right">{brl(total(k))}</td>)}
              <td className="text-right">{pct(total("glosaCents"), total("billedCents"))}</td></tr></tfoot>
          )}
        </table>
        <p className="mt-2 text-xs text-gray-500">O período é o da data do atendimento. Pendente inclui a glosa ainda em discussão. A planilha traz o histórico atendimento por atendimento.</p>
      </div>
      <div className="card overflow-x-auto">
        <h2 className="h2">Glosas por motivo</h2>
        <table className="table">
          <thead><tr><th>Motivo</th><th className="text-right">Quantidade</th><th className="text-right">Glosado</th><th className="text-right">A resolver</th><th className="text-right">Recuperado</th></tr></thead>
          <tbody>
            {[...reasons.entries()].sort((a, b) => b[1].cents - a[1].cents).map(([k, g]) => <tr key={k}><td>{k}</td><td className="text-right">{g.count}</td><td className="text-right">{brl(g.cents)}</td><td className="text-right">{brl(g.open)}</td><td className="text-right">{brl(g.recovered)}</td></tr>)}
            {reasons.size === 0 && <tr><td colSpan={5} className="py-6 text-center text-gray-500">Nenhuma glosa registrada neste período.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
