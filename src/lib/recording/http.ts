import "server-only";
import type { Outcome } from "./service";

export function reply(r: Outcome<object>) {
  return Response.json(r, { status: r.ok ? 200 : r.status, headers: { "Cache-Control": "no-store" } });
}
