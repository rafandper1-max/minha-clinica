import Link from "next/link";
import { brl } from "@/lib/format";
import { formatCpf } from "@/lib/cpf";
import { addMonths } from "@/lib/money";
import { MONTHS } from "@/lib/calendar";
import { healthReceiptRows, type HealthReceiptRow } from "@/lib/health-receipts";

/** Aba "Receita Saúde e notas": o que cada profissional recebeu no mês, pronto para lançar ou mandar ao contador. */
export async function ReceitaSaudeTab({ mes, today }: { mes?: string; today: string }) {
  const month = mes && /^\d{4}-\d{2}$/.test(mes) ? mes : today.slice(0, 7);
  const rows = await healthReceiptRows(month);
  const groups = new Map<string, HealthReceiptRow[]>();
  for (const r of rows) groups.set(r.professional, [...(groups.get(r.professional) ?? []), r]);
  const missing = rows.filter((r) => !r.payerCpf).length;
  const prev = addMonths(`${month}-01`, -1).slice(0, 7);
  const next = addMonths(`${month}-01`, 1).slice(0, 7);
  const label = `${MONTHS[Number(month.slice(5)) - 1]} de ${month.slice(0, 4)}`;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Link className="btn-ghost" href={`/financeiro?aba=receita-saude&mes=${prev}`}>‹</Link>
        <span className="font-medium capitalize">{label}</span>
        <Link className="btn-ghost" href={`/financeiro?aba=receita-saude&mes=${next}`}>›</Link>
        <a className="btn ml-auto" href={`/financeiro/receita-saude?mes=${month}`}>Baixar planilha (Excel)</a>
      </div>
      <div className="card text-sm text-gray-700">
        <p>
          Desde 2025, psicólogos, fonoaudiólogos e outros profissionais de saúde que atendem como <b>autônomos</b> emitem o recibo pelo app
          <b> Receita Saúde</b> da Receita Federal. Esta lista traz, por profissional, o que o app pede: quem pagou e o CPF, o paciente, o valor e a data.
          Quando quem recebe é a <b>clínica</b> (CNPJ), mande a planilha ao contador para a nota fiscal de serviço (NFS-e).
        </p>
        {missing > 0 && <p className="mt-2 rounded bg-amber-50 p-2 text-amber-800">{missing} recebimento(s) sem CPF de quem pagou. Complete no cadastro do paciente ou do responsável antes de lançar.</p>}
      </div>
      {[...groups.entries()].map(([pro, list]) => (
        <div key={pro} className="card overflow-x-auto">
          <div className="mb-2 flex flex-wrap items-baseline gap-2">
            <h2 className="h2 mb-0">{pro}</h2>
            <span className="text-xs text-gray-500">{list[0].council}</span>
            <span className="ml-auto text-sm font-medium">{list.length} recebimento(s) · {brl(list.reduce((s, r) => s + r.amountCents, 0))}</span>
          </div>
          <table className="table">
            <thead><tr><th>Data</th><th>Recibo</th><th>Quem pagou</th><th>CPF</th><th>Paciente</th><th>CPF do paciente</th><th>Valor</th><th>Forma</th></tr></thead>
            <tbody>
              {list.map((r) => (
                <tr key={r.id}>
                  <td>{r.paidAt.split("-").reverse().join("/")}</td>
                  <td><Link className="hover:underline" href={`/recibo/${r.id}`} target="_blank">nº {r.receiptNo}</Link></td>
                  <td>{r.payerName}</td>
                  <td className="whitespace-nowrap">{r.payerCpf ? formatCpf(r.payerCpf) : <span className="text-amber-700">falta CPF</span>}</td>
                  <td>{r.patientName}</td>
                  <td className="whitespace-nowrap">{r.patientCpf ? formatCpf(r.patientCpf) : <span className="text-gray-400">—</span>}</td>
                  <td>{brl(r.amountCents)}</td>
                  <td className="text-xs">{r.method}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
      {rows.length === 0 && <div className="card text-center text-sm text-gray-500">Nenhum pagamento de paciente recebido neste mês.</div>}
    </div>
  );
}
