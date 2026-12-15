import Link from "next/link";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { addDays, brl, fmtDay, todaySP } from "@/lib/format";
import { addMonths } from "@/lib/money";
import { CATEGORIES, cashflow, dateOnly, monthOf, pendingPay } from "@/lib/finance";
import { fmtHours, PAY_MODEL_LABEL } from "@/lib/payroll";
import { MONTHS } from "@/lib/calendar";
import {
  ClosePeriodButton, EntryActions, NewEntryButton, PayoutActions, RemoveWorkLog, WorkLogForm,
} from "./forms";
import { ReceitaSaudeTab } from "./receita-saude-tab";

const TABS = [
  ["fluxo", "Fluxo de caixa"],
  ["lancamentos", "Contas a pagar e receber"],
  ["profissionais", "Pagamento de profissionais"],
  ["receita-saude", "Receita Saúde e notas"],
] as const;

type Search = { aba?: string; mes?: string; meses?: string; agenda?: string; tipo?: string; situacao?: string };

const monthName = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1].slice(0, 3)}/${m.slice(2, 4)}`;
const money = (c: number) => (c ? brl(c) : <span className="text-gray-300">—</span>);

export default async function Financeiro({ searchParams }: { searchParams: Promise<Search> }) {
  const user = await requireUser("finance:read");
  const sp = await searchParams;
  const tab = TABS.find(([t]) => t === sp.aba)?.[0] ?? "fluxo";
  const today = todaySP();
  const canWrite = can(user.role, "finance:write");
  return (
    <div className="space-y-4">
      <h1 className="h1 mb-2">Financeiro</h1>
      <nav className="flex flex-wrap gap-1 border-b border-gray-200">
        {TABS.map(([t, label]) => (
          <Link
            key={t}
            href={`/financeiro?aba=${t}`}
            className={`-mb-px border-b-2 px-3 py-2 text-sm ${t === tab ? "font-medium" : "border-transparent text-gray-600 hover:text-gray-900"}`}
            style={t === tab ? { borderColor: "var(--cor-primaria)", color: "var(--cor-primaria)" } : undefined}
          >
            {label}
          </Link>
        ))}
      </nav>
      {tab === "fluxo" && <Flow sp={sp} today={today} />}
      {tab === "lancamentos" && <Entries sp={sp} today={today} canWrite={canWrite} />}
      {tab === "receita-saude" && <ReceitaSaudeTab mes={sp.mes} today={today} />}
      {tab === "profissionais" && <Professionals today={today} canWrite={canWrite} canApprove={can(user.role, "payouts:approve")} />}
    </div>
  );
}

/* ============================ Fluxo de caixa ============================ */

async function Flow({ sp, today }: { sp: Search; today: string }) {
  const first = sp.mes && /^\d{4}-\d{2}$/.test(sp.mes) ? `${sp.mes}-01` : monthOf(today);
  const months = Math.min(12, Math.max(1, Number(sp.meses) || 6));
  const includeAgenda = sp.agenda !== "0";
  const [{ rows, opening }, open, pending, cashNow] = await Promise.all([
    cashflow(first, months, { includeAgenda }),
    db.cashEntry.groupBy({ by: ["type"], where: { status: "PREVISTO" }, _sum: { amountCents: true } }),
    pendingPay({ until: today }),
    db.cashEntry.groupBy({ by: ["type"], where: { status: "REALIZADO" }, _sum: { amountCents: true } }),
  ]);
  const sum = (g: { type: string; _sum: { amountCents: number | null } }[], t: string) => g.find((x) => x.type === t)?._sum.amountCents ?? 0;
  const balance = sum(cashNow, "ENTRADA") - sum(cashNow, "SAIDA");
  const pendingTotal = pending.reduce((s, p) => s + p.grossCents, 0);
  const overdue = await db.cashEntry.count({ where: { status: "PREVISTO", dueDate: { lt: new Date(today) } } });
  const nav = (m: string) => `/financeiro?aba=fluxo&mes=${m.slice(0, 7)}&meses=${months}${includeAgenda ? "" : "&agenda=0"}`;
  const max = Math.max(1, ...rows.map((r) => Math.max(r.inDone + r.inPlanned + r.projectedRevenue, r.outDone + r.outPlanned + r.provisionPay)));

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-4">
        <Kpi label="Saldo em caixa (realizado)" value={brl(balance)} tone={balance < 0 ? "red" : undefined} />
        <Kpi label="A receber (em aberto)" value={brl(sum(open, "ENTRADA"))} />
        <Kpi label="A pagar (em aberto)" value={brl(sum(open, "SAIDA"))} hint={overdue ? `${overdue} vencido(s)` : undefined} />
        <Kpi label="Profissionais: apurado não fechado" value={brl(pendingTotal)} hint="provisão" href="/financeiro?aba=profissionais" />
      </div>

      <div className="card">
        <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
          <Link className="btn-ghost" href={nav(addMonths(first, -months))}>◀</Link>
          <span className="font-medium">{monthName(first)} a {monthName(addMonths(first, months - 1))}</span>
          <Link className="btn-ghost" href={nav(addMonths(first, months))}>▶</Link>
          <Link className="btn-ghost" href={nav(monthOf(today))}>Hoje</Link>
          <span className="ml-auto flex gap-2 text-xs">
            {[3, 6, 12].map((n) => (
              <Link key={n} href={`/financeiro?aba=fluxo&mes=${first.slice(0, 7)}&meses=${n}${includeAgenda ? "" : "&agenda=0"}`} className={n === months ? "font-semibold underline" : "text-gray-600"}>{n} meses</Link>
            ))}
            <Link href={`/financeiro?aba=fluxo&mes=${first.slice(0, 7)}&meses=${months}${includeAgenda ? "&agenda=0" : ""}`} className="text-gray-600">
              {includeAgenda ? "☑" : "☐"} incluir previsões da agenda
            </Link>
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="table">
            <thead>
              <tr>
                <th>Mês</th>
                <th className="text-right">Entradas<br />realizadas</th>
                <th className="text-right">A receber</th>
                {includeAgenda && <th className="text-right" title="Atendimentos particulares avulsos agendados (sem pacote e sem convênio)">Receita<br />estimada (agenda)</th>}
                <th className="text-right">Saídas<br />realizadas</th>
                <th className="text-right">A pagar</th>
                {includeAgenda && <th className="text-right" title="Apurado e não fechado (mês atual) + custo dos atendimentos agendados">Provisão<br />profissionais</th>}
                <th className="text-right">Saldo do mês</th>
                <th className="text-right">Acumulado</th>
                <th className="w-40"></th>
              </tr>
            </thead>
            <tbody>
              <tr className="text-gray-500"><td colSpan={includeAgenda ? 8 : 6}>Saldo inicial (realizado antes de {monthName(first)})</td><td className="text-right">{brl(opening)}</td><td /></tr>
              {rows.map((r) => {
                const inn = r.inDone + r.inPlanned + r.projectedRevenue;
                const out = r.outDone + r.outPlanned + r.provisionPay;
                return (
                  <tr key={r.month} className={r.month === monthOf(today) ? "bg-sky-50/40" : ""}>
                    <td className="font-medium"><Link href={`/financeiro?aba=lancamentos&mes=${r.month.slice(0, 7)}`} className="hover:underline">{monthName(r.month)}</Link></td>
                    <td className="text-right text-lime-700">{money(r.inDone)}</td>
                    <td className="text-right">{money(r.inPlanned)}</td>
                    {includeAgenda && <td className="text-right text-gray-500">{money(r.projectedRevenue)}</td>}
                    <td className="text-right text-red-700">{money(r.outDone)}</td>
                    <td className="text-right">{money(r.outPlanned)}</td>
                    {includeAgenda && <td className="text-right text-gray-500">{money(r.provisionPay)}</td>}
                    <td className={`text-right font-medium ${r.net < 0 ? "text-red-700" : ""}`}>{brl(r.net)}</td>
                    <td className={`text-right font-semibold ${r.cumulative < 0 ? "text-red-700" : ""}`}>{brl(r.cumulative)}</td>
                    <td>
                      <div className="h-1.5 rounded bg-lime-500/70" style={{ width: `${(inn / max) * 100}%` }} title={`Entradas ${brl(inn)}`} />
                      <div className="mt-0.5 h-1.5 rounded bg-red-500/70" style={{ width: `${(out / max) * 100}%` }} title={`Saídas ${brl(out)}`} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-[11px] text-gray-500">
          Realizado conta na data do pagamento; previsto, na data de vencimento. As previsões da agenda são estimativas: receita de atendimentos particulares avulsos agendados e custo dos profissionais pelas regras de cada um (por hora, por atendimento ou %).
        </p>
      </div>
    </div>
  );
}

function Kpi(props: { label: string; value: string; hint?: string; tone?: "red"; href?: string }) {
  const body = (
    <>
      <div className="text-xs text-gray-500">{props.label}</div>
      <div className={`text-lg font-semibold ${props.tone === "red" ? "text-red-700" : ""}`}>{props.value}</div>
      {props.hint && <div className="text-[11px] text-amber-700">{props.hint}</div>}
    </>
  );
  return props.href ? <Link href={props.href} className="card block hover:border-gray-300">{body}</Link> : <div className="card">{body}</div>;
}

/* ============================ Lançamentos ============================ */

const STATUS_LABEL = { PREVISTO: "Em aberto", REALIZADO: "Realizado", CANCELADO: "Cancelado" } as const;

async function Entries({ sp, today, canWrite }: { sp: Search; today: string; canWrite: boolean }) {
  const month = sp.mes && /^\d{4}-\d{2}$/.test(sp.mes) ? `${sp.mes}-01` : monthOf(today);
  const end = addDays(addMonths(month, 1), -1);
  const type = sp.tipo === "ENTRADA" || sp.tipo === "SAIDA" ? sp.tipo : undefined;
  const status = sp.situacao === "aberto" ? "PREVISTO" : sp.situacao === "realizado" ? "REALIZADO" : sp.situacao === "cancelado" ? "CANCELADO" : undefined;
  const entries = await db.cashEntry.findMany({
    where: {
      // Vence no mês ou foi pago/recebido no mês
      OR: [{ dueDate: { gte: new Date(month), lte: new Date(end) } }, { paidAt: { gte: new Date(month), lte: new Date(end) } }],
      ...(type ? { type } : {}),
      ...(status ? { status } : { status: { not: "CANCELADO" } }),
    },
    include: { patient: true, professional: true },
    orderBy: [{ dueDate: "asc" }, { createdAt: "asc" }],
  });
  const overdue = await db.cashEntry.findMany({
    where: { status: "PREVISTO", dueDate: { lt: new Date(month) }, ...(type ? { type } : {}) },
    orderBy: { dueDate: "asc" },
    take: 50,
  });
  const q = (o: Partial<Record<"mes" | "tipo" | "situacao", string | undefined>>) => {
    const p = new URLSearchParams({ aba: "lancamentos", mes: month.slice(0, 7) });
    const all = { tipo: sp.tipo, situacao: sp.situacao, ...o };
    for (const [k, v] of Object.entries(all)) if (v) p.set(k, v);
    return `/financeiro?${p}`;
  };
  const totals = entries.reduce(
    (t, e) => {
      if (e.status === "CANCELADO") return t;
      const k = e.type === "ENTRADA" ? "in" : "out";
      t[k] += e.amountCents;
      return t;
    },
    { in: 0, out: 0 },
  );
  return (
    <div className="space-y-4">
      <div className="card">
        <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
          <Link className="btn-ghost" href={q({ mes: addMonths(month, -1).slice(0, 7) })}>◀</Link>
          <span className="font-medium">{MONTHS[Number(month.slice(5, 7)) - 1]} de {month.slice(0, 4)}</span>
          <Link className="btn-ghost" href={q({ mes: addMonths(month, 1).slice(0, 7) })}>▶</Link>
          <span className="mx-2 text-gray-300">|</span>
          {[[undefined, "Tudo"], ["ENTRADA", "Receber"], ["SAIDA", "Pagar"]].map(([v, l]) => (
            <Link key={l} href={q({ tipo: v })} className={(sp.tipo ?? undefined) === v ? "font-semibold underline" : "text-gray-600"}>{l}</Link>
          ))}
          <span className="mx-2 text-gray-300">|</span>
          {[[undefined, "Ativos"], ["aberto", "Em aberto"], ["realizado", "Realizados"], ["cancelado", "Cancelados"]].map(([v, l]) => (
            <Link key={l} href={q({ situacao: v })} className={(sp.situacao ?? undefined) === v ? "font-semibold underline" : "text-gray-600"}>{l}</Link>
          ))}
          {canWrite && <span className="ml-auto"><NewEntryButton today={today} categories={CATEGORIES} /></span>}
        </div>
        {overdue.length > 0 && (
          <div className="mb-3 rounded bg-amber-50 p-2 text-sm text-amber-800">
            <strong>{overdue.length} lançamento(s) vencido(s) em meses anteriores:</strong>{" "}
            {overdue.slice(0, 5).map((e) => `${e.description} (${fmtDay(e.dueDate)}, ${brl(e.amountCents)})`).join("; ")}
            {overdue.length > 5 && "…"}
          </div>
        )}
        <div className="overflow-x-auto">
          <table className="table">
            <thead><tr><th>Vencimento</th><th>Descrição</th><th>Categoria</th><th className="text-right">Valor</th><th>Situação</th><th></th></tr></thead>
            <tbody>
              {entries.map((e) => {
                const late = e.status === "PREVISTO" && dateOnly(e.dueDate) < today;
                return (
                  <tr key={e.id} className={e.status === "CANCELADO" ? "text-gray-400 line-through" : ""}>
                    <td className={late ? "font-medium text-red-700" : ""}>{fmtDay(e.dueDate)}</td>
                    <td>
                      {e.description}
                      {e.patient && <Link href={`/pacientes/${e.patient.id}`} className="ml-1 text-xs text-gray-500 hover:underline">ficha</Link>}
                      {e.payoutId && <Link href={`/financeiro/fechamento/${e.payoutId}`} className="ml-1 text-xs text-gray-500 hover:underline">fechamento</Link>}
                    </td>
                    <td className="text-xs">{e.category}</td>
                    <td className={`text-right font-medium ${e.type === "ENTRADA" ? "text-lime-700" : "text-red-700"}`}>{e.type === "SAIDA" ? "−" : "+"}{brl(e.amountCents)}</td>
                    <td className="text-xs">
                      {STATUS_LABEL[e.status]}
                      {e.paidAt && ` em ${fmtDay(e.paidAt)}`}{e.method && ` · ${e.method}`}
                      {late && <span className="ml-1 text-red-700">vencido</span>}
                    </td>
                    <td className="whitespace-nowrap">
                      {canWrite && e.status === "PREVISTO" && <EntryActions id={e.id} type={e.type} today={today} fromPayout={!!e.payoutId} />}
                    </td>
                  </tr>
                );
              })}
              {entries.length === 0 && <tr><td colSpan={6} className="py-6 text-center text-gray-500">Nenhum lançamento neste mês.</td></tr>}
            </tbody>
            {entries.length > 0 && (
              <tfoot>
                <tr className="text-sm font-medium">
                  <td colSpan={3} className="px-2 py-1.5 text-right">Entradas {brl(totals.in)} · Saídas {brl(totals.out)} · Resultado</td>
                  <td className={`px-2 py-1.5 text-right ${totals.in - totals.out < 0 ? "text-red-700" : ""}`}>{brl(totals.in - totals.out)}</td>
                  <td colSpan={2} />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>
    </div>
  );
}

/* ============================ Pagamento de profissionais ============================ */

const PAYOUT_LABEL = { PREVISTO: "Aguardando aprovação", APROVADO: "Aprovado (a pagar)", PAGO: "Pago", CANCELADO: "Cancelado" } as const;

async function Professionals({ today, canWrite, canApprove }: { today: string; canWrite: boolean; canApprove: boolean }) {
  const [pending, payouts, hourly, logs, noModel] = await Promise.all([
    pendingPay({ until: today }),
    db.professionalPayout.findMany({ include: { professional: true }, orderBy: { createdAt: "desc" }, take: 60 }),
    db.professional.findMany({ where: { active: true, payModel: "POR_HORA" }, orderBy: { name: "asc" } }),
    db.workLog.findMany({ where: { payoutId: null }, include: { professional: true }, orderBy: { date: "desc" } }),
    db.professional.count({ where: { active: true, payModel: "NENHUM" } }),
  ]);
  // Sugestão: fechar até o fim do mês passado (ou até hoje) e pagar no dia 5 do mês seguinte
  const lastMonthEnd = addDays(monthOf(today), -1);
  const due = addDays(addMonths(monthOf(today), 0), 4) >= today ? addDays(monthOf(today), 4) : addDays(addMonths(monthOf(today), 1), 4);
  return (
    <div className="space-y-4">
      <div className="card">
        <h2 className="h2">Apurado e ainda não fechado</h2>
        <p className="mb-2 text-xs text-gray-500">
          Atendimentos realizados (e faltas, para quem recebe por falta) e horas avulsas que ainda não entraram em nenhum fechamento. Este valor já aparece como provisão no fluxo de caixa.
          {noModel > 0 && <> {noModel} profissional(is) sem forma de remuneração: <Link href="/configuracoes?aba=profissionais" className="underline">configurar</Link>.</>}
        </p>
        <div className="overflow-x-auto">
          <table className="table">
            <thead><tr><th>Profissional</th><th>Regra</th><th>Período</th><th className="text-right">Atendimentos</th><th className="text-right">Horas</th><th className="text-right">Valor</th><th></th></tr></thead>
            <tbody>
              {pending.map((p) => (
                <tr key={p.professionalId}>
                  <td className="font-medium">{p.name}</td>
                  <td className="text-xs">{PAY_MODEL_LABEL[p.payModel as keyof typeof PAY_MODEL_LABEL]}</td>
                  <td className="text-xs">{p.firstDate ? `${fmtDay(new Date(p.firstDate))} a ${fmtDay(new Date(p.lastDate!))}` : "—"}</td>
                  <td className="text-right">{p.appointmentCount}</td>
                  <td className="text-right">{fmtHours(p.minutes)}</td>
                  <td className="text-right font-semibold">{brl(p.grossCents)}</td>
                  <td className="whitespace-nowrap">
                    {canWrite && (
                      <ClosePeriodButton
                        professionalId={p.professionalId} name={p.name} amount={brl(p.grossCents)}
                        from={p.firstDate ?? monthOf(today)} to={p.lastDate && p.lastDate > lastMonthEnd ? today : lastMonthEnd} due={due}
                      />
                    )}
                  </td>
                </tr>
              ))}
              {pending.length === 0 && <tr><td colSpan={7} className="py-6 text-center text-gray-500">Nada pendente. Marque os atendimentos como realizados na agenda para que entrem aqui.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      {hourly.length > 0 && (
        <div className="card">
          <h2 className="h2">Horas fora da agenda</h2>
          <p className="mb-2 text-xs text-gray-500">Reuniões, supervisão, plantão: horas trabalhadas que não são atendimento, para quem recebe por hora.</p>
          {canWrite && <WorkLogForm professionals={hourly.map((p) => ({ id: p.id, name: p.name }))} today={today} />}
          {logs.length > 0 && (
            <table className="table mt-3">
              <thead><tr><th>Data</th><th>Profissional</th><th>Descrição</th><th className="text-right">Horas</th><th></th></tr></thead>
              <tbody>
                {logs.map((w) => (
                  <tr key={w.id}>
                    <td>{fmtDay(w.date)}</td><td>{w.professional.name}</td><td>{w.description}</td><td className="text-right">{fmtHours(w.minutes)}</td>
                    <td>{canWrite && <RemoveWorkLog id={w.id} />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      <div className="card">
        <h2 className="h2">Fechamentos</h2>
        <p className="mb-2 text-xs text-gray-500">Nenhum pagamento é registrado sem a aprovação do proprietário. Ao gerar o fechamento, a saída prevista entra no fluxo de caixa; ao pagar, vira realizada.</p>
        <div className="overflow-x-auto">
          <table className="table">
            <thead><tr><th>Profissional</th><th>Período</th><th className="text-right">Atend.</th><th className="text-right">Horas</th><th className="text-right">Total</th><th>Pagamento</th><th>Situação</th><th></th></tr></thead>
            <tbody>
              {payouts.map((p) => (
                <tr key={p.id} className={p.status === "CANCELADO" ? "text-gray-400" : ""}>
                  <td className="font-medium"><Link href={`/financeiro/fechamento/${p.id}`} className="hover:underline">{p.professional.name}</Link></td>
                  <td className="text-xs">{fmtDay(p.periodStart)} a {fmtDay(p.periodEnd)}</td>
                  <td className="text-right">{p.appointmentCount}</td>
                  <td className="text-right">{fmtHours(p.minutes)}</td>
                  <td className="text-right font-semibold">{brl(p.totalCents)}</td>
                  <td className="text-xs">{p.paidAt ? `pago em ${fmtDay(p.paidAt)}` : `previsto ${fmtDay(p.dueDate)}`}</td>
                  <td>
                    <span className={`rounded px-1.5 py-0.5 text-xs ${p.status === "PAGO" ? "bg-lime-50 text-lime-800" : p.status === "APROVADO" ? "bg-sky-50 text-sky-800" : p.status === "PREVISTO" ? "bg-amber-50 text-amber-800" : "bg-gray-100 text-gray-500"}`}>{PAYOUT_LABEL[p.status]}</span>
                  </td>
                  <td className="whitespace-nowrap"><PayoutActions id={p.id} status={p.status} canApprove={canApprove} canWrite={canWrite} today={today} /></td>
                </tr>
              ))}
              {payouts.length === 0 && <tr><td colSpan={8} className="py-6 text-center text-gray-500">Nenhum fechamento ainda.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
