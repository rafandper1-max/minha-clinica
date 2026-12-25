import { currentUser } from "@/lib/auth";
import { batchCsv, conciliationCsv } from "@/lib/billing-csv";
import { conciliationRows } from "@/lib/billing";
import { todaySP } from "@/lib/format";
import { can } from "@/lib/permissions";

/** Planilha (CSV): ?lote=<id> para enviar ao convênio, ou ?de&ate&convenio para o histórico financeiro. */
export async function GET(req: Request) {
  const user = await currentUser();
  if (!user || !can(user.role, "finance:read")) return new Response("Sem acesso", { status: 403 });
  const q = new URL(req.url).searchParams;
  const file = (name: string, csv: string) => new Response(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}.csv"` } });
  const lote = q.get("lote");
  if (lote) {
    const r = await batchCsv(lote);
    return r ? file(`lote-${r.number}`, r.csv) : new Response("Lote não encontrado", { status: 404 });
  }
  const day = (v: string | null, d: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) ? v : d);
  const to = day(q.get("ate"), todaySP());
  const from = day(q.get("de"), `${to.slice(0, 7)}-01`);
  return file(`convenios-${from}-a-${to}`, conciliationCsv(await conciliationRows({ from, to, insuranceId: q.get("convenio") || undefined })));
}
