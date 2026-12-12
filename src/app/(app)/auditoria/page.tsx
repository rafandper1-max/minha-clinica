import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { fmtDateTime } from "@/lib/format";

export default async function Auditoria() {
  await requireUser("audit:read");
  const logs = await db.auditLog.findMany({ include: { user: true }, orderBy: { at: "desc" }, take: 300 });
  return (
    <div>
      <h1 className="h1">Auditoria</h1>
      <p className="mb-3 text-sm text-gray-500">Últimas 300 ações. Registros não podem ser alterados nem apagados.</p>
      <div className="card">
        <table className="table">
          <thead><tr><th>Quando</th><th>Quem</th><th>Ação</th><th>Registro</th></tr></thead>
          <tbody>{logs.map((l) => <tr key={String(l.id)}><td>{fmtDateTime(l.at)}</td><td>{l.user?.name ?? "—"}</td><td>{l.action}</td><td className="text-xs text-gray-500">{l.entity} {l.entityId}</td></tr>)}</tbody>
        </table>
      </div>
    </div>
  );
}
