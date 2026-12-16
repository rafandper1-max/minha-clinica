import { currentUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { todaySP } from "@/lib/format";
import { healthReceiptRows, healthReceiptsCsv } from "@/lib/health-receipts";

/** Baixa a planilha (CSV) do mês para o Receita Saúde ou para o contador. ?mes=AAAA-MM */
export async function GET(req: Request) {
  const user = await currentUser();
  if (!user || !can(user.role, "finance:read")) return new Response("Sem acesso", { status: 403 });
  const mes = new URL(req.url).searchParams.get("mes");
  const month = mes && /^\d{4}-\d{2}$/.test(mes) ? mes : todaySP().slice(0, 7);
  const csv = healthReceiptsCsv(await healthReceiptRows(month));
  return new Response(csv, {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="recebimentos-${month}.csv"` },
  });
}
