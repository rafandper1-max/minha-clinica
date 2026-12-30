import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getClient } from "@/lib/branding";
import { brl, todaySP } from "@/lib/format";
import { addMonths } from "@/lib/money";
import { MONTHS, WEEKDAY_SHORT, weekday } from "@/lib/calendar";
import { ownerDashboard } from "@/lib/dashboard";
import { AgentsStrip } from "@/components/agents-strip";

export const metadata = { title: "Painel" };

function Kpi({ label, value, hint, tone, href }: { label: string; value: string; hint?: string; tone?: "red" | "green"; href?: string }) {
  const body = (
    <div className="card h-full">
      <p className="text-xs text-gray-500">{label}</p>
      <p className={`text-2xl font-semibold ${tone === "red" ? "text-red-700" : tone === "green" ? "text-green-700" : ""}`}>{value}</p>
      {hint && <p className="text-[11px] text-gray-500">{hint}</p>}
    </div>
  );
  return href ? <Link href={href} className="block hover:opacity-90">{body}</Link> : body;
}

/** Painel do dono: dinheiro do mês, faltas, ocupação da semana e o que espera decisão. */
export default async function Painel({ searchParams }: { searchParams: Promise<{ mes?: string }> }) {
  const user = await requireUser("dashboard:read");
  const sp = await searchParams;
  const today = todaySP();
  const month = sp.mes && /^\d{4}-\d{2}$/.test(sp.mes) ? sp.mes : today.slice(0, 7);
  const d = await ownerDashboard(month, today);
  const c = getClient();
  const label = `${MONTHS[Number(month.slice(5)) - 1]} de ${month.slice(0, 4)}`;
  const result = d.money.received - d.money.paid;
  const first = user.name.trim().split(/\s+/)[0];
  const hour = Number(new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo", hour: "numeric", hour12: false }));
  const hello = hour < 5 ? "Boa noite" : hour < 12 ? "Bom dia" : hour < 18 ? "Boa tarde" : "Boa noite";
  const idle = d.week.grid.flatMap((r) => r.pct.map((p, i) => ({ hour: r.hour, day: d.week.days[i], p }))).filter((x) => x.day >= today && x.p < 30);

  const resumo = [
    `*${c.nomeCurto} · resumo de ${label}*`,
    `Recebido: ${brl(d.money.received)} · a receber: ${brl(d.money.toReceive)}`,
    `Pago: ${brl(d.money.paid)} · a pagar: ${brl(d.money.toPay)}`,
    `Atendimentos realizados: ${d.appts.done} · faltas: ${d.appts.noShows} (${d.appts.noShowRate}%), ${brl(d.appts.lostCents)} sem compensar`,
    `Ocupação das salas nesta semana: ${d.week.overall}%`,
    d.pending.payouts.count ? `Pagamentos de profissionais esperando sua aprovação: ${d.pending.payouts.count} (${brl(d.pending.payouts.cents)})` : "",
    d.pending.unpaid.count ? `Atendimentos realizados sem recebimento: ${d.pending.unpaid.count} (${brl(d.pending.unpaid.cents)})` : "",
  ].filter(Boolean).join("\n");

  const pend = [
    { n: d.pending.payouts.count, href: "/financeiro?aba=profissionais", text: `pagamento(s) de profissional esperando sua aprovação · ${brl(d.pending.payouts.cents)}` },
    { n: d.pending.unpaid.count, href: "/caixa", text: `atendimento(s) realizado(s) sem recebimento · ${brl(d.pending.unpaid.cents)}` },
    { n: d.pending.overdue.count, href: "/financeiro?aba=lancamentos", text: `conta(s) a receber vencida(s) · ${brl(d.pending.overdue.cents)}` },
    { n: d.pending.billsSoon.count, href: "/financeiro?aba=lancamentos", text: `conta(s) a pagar até 7 dias · ${brl(d.pending.billsSoon.cents)}` },
    { n: d.pending.renewals, href: "/renovacoes", text: "pacote(s) acabando sem aviso ao paciente" },
    { n: d.pending.reschedule, href: "/", text: "paciente(s) pediram para remarcar pelo link" },
  ];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <h1 className="h1 mb-0">{hello}, {first}!</h1>
          <p className="text-sm text-gray-600">Como está a clínica em {label} e o que precisa da sua atenção.</p>
        </div>
        <div className="ml-auto flex items-center gap-1 text-sm">
          <Link className="btn-ghost" href={`/painel?mes=${addMonths(`${month}-01`, -1).slice(0, 7)}`}>‹</Link>
          <Link className="btn-ghost" href={`/painel?mes=${addMonths(`${month}-01`, 1).slice(0, 7)}`}>›</Link>
          <a className="btn" style={{ background: "#16a34a" }} href={`https://wa.me/?text=${encodeURIComponent(resumo)}`} target="_blank" rel="noreferrer">Mandar resumo no WhatsApp</a>
        </div>
      </div>

      <AgentsStrip role={user.role} />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi label="Recebido no mês" value={brl(d.money.received)} hint={`a receber: ${brl(d.money.toReceive)}`} href="/financeiro?aba=fluxo" />
        <Kpi label="Pago no mês" value={brl(d.money.paid)} hint={`a pagar: ${brl(d.money.toPay)}`} href="/financeiro?aba=lancamentos" />
        <Kpi label="Resultado do caixa no mês" value={brl(result)} tone={result < 0 ? "red" : "green"} hint="recebido − pago" />
        <Kpi label="Faltas" value={`${d.appts.noShowRate}%`} hint={`${d.appts.noShows} falta(s) · ${brl(d.appts.lostCents)} sem compensar`} tone={d.appts.noShowRate >= 15 ? "red" : undefined} href="/faltas" />
      </div>

      <div className="card">
        <h2 className="h2">
          Precisa da sua atenção
          {pend.every((x) => !x.n) && <span className="ml-2 rounded-full bg-lime-100 px-2 py-0.5 text-xs font-medium text-lime-800">tudo em dia ✓</span>}
        </h2>
        <ul className="grid gap-2 text-sm sm:grid-cols-2">
          {/* o que tem pendência vem primeiro */}
          {[...pend].sort((x, y) => Number(!x.n) - Number(!y.n)).map((x) => <Pend key={x.href + x.text} {...x} />)}
        </ul>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="card">
          <h2 className="h2">Ocupação das salas nesta semana · {d.week.overall}%</h2>
          <div className="space-y-2">
            {d.week.byRoom.map((r) => (
              <div key={r.name} className="text-sm">
                <div className="flex justify-between"><span>{r.name}</span><span className="text-gray-600">{r.pct}%</span></div>
                <div className="h-2 rounded bg-gray-100"><div className="h-2 rounded" style={{ width: `${r.pct}%`, background: "var(--cor-primaria)" }} /></div>
              </div>
            ))}
          </div>
          <h3 className="mt-4 mb-1 text-sm font-medium">Horas agendadas por profissional</h3>
          <table className="table">
            <tbody>
              {d.week.byPro.map((p) => (
                <tr key={p.name}><td>{p.name}</td><td className="text-right">{(p.minutes / 60).toFixed(1).replace(".", ",")} h</td><td className="text-right text-gray-500">{p.count} atend.</td></tr>
              ))}
              {d.week.byPro.length === 0 && <tr><td className="text-gray-500">Nada agendado nesta semana.</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="card overflow-x-auto">
          <h2 className="h2">Mapa de horários da semana</h2>
          <p className="mb-2 text-xs text-gray-600">Quanto das salas está ocupado em cada hora. Claro = horário ocioso para oferecer encaixe ou lista de espera.</p>
          <table className="w-full text-center text-[11px]">
            <thead><tr><th></th>{d.week.days.map((day) => <th key={day} className="px-1 font-medium">{WEEKDAY_SHORT[weekday(day)]} {day.slice(8)}</th>)}</tr></thead>
            <tbody>
              {d.week.grid.map((r) => (
                <tr key={r.hour}>
                  <td className="pr-1 text-right text-gray-500">{String(r.hour).padStart(2, "0")}h</td>
                  {r.pct.map((p, i) => (
                    <td key={i} className="p-0.5">
                      <div className="rounded py-1" style={{ background: `color-mix(in srgb, var(--cor-primaria) ${Math.max(6, p)}%, white)`, color: p > 55 ? "white" : "#374151" }} title={`${p}%`}>{p}%</div>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {idle.length > 0 && <p className="mt-2 text-xs text-gray-600">{idle.length} hora(s) com menos de 30% de ocupação até o fim da semana.</p>}
        </div>
      </div>
    </div>
  );
}

function Pend({ n, href, text }: { n: number; href: string; text: string }) {
  return (
    <li>
      <Link href={href} className={`flex items-center gap-2 rounded border p-2 hover:bg-gray-50 ${n ? "border-amber-300" : "border-gray-200 text-gray-500"}`}>
        <span className={`inline-flex h-6 min-w-6 items-center justify-center rounded-full px-1.5 text-xs font-semibold ${n ? "bg-amber-100 text-amber-800" : "bg-gray-100"}`}>{n}</span>
        <span>{text}</span>
      </Link>
    </li>
  );
}
