import { ImageResponse } from "next/og";
import { getClient } from "@/lib/branding";

/** Ícone do app (marca em quatro cores do cliente), em PNG no tamanho pedido. */
export async function GET(req: Request, { params }: { params: Promise<{ size: string }> }) {
  const { size: raw } = await params;
  const size = [180, 192, 512].includes(Number(raw)) ? Number(raw) : 192;
  const maskable = new URL(req.url).searchParams.has("maskable");
  const c = getClient().cores;
  const pad = size * (maskable ? 0.22 : 0.14);
  const dot = (size - 2 * pad) / 2 - size * 0.02;
  const colors = [c.secundaria, c.primaria, c.destaque1, c.destaque2];
  return new ImageResponse(
    (
      <div style={{ width: size, height: size, background: "#ffffff", display: "flex", flexWrap: "wrap", padding: pad, gap: size * 0.04, borderRadius: maskable ? 0 : size * 0.2 }}>
        {colors.map((col) => (
          <div key={col} style={{ width: dot, height: dot, borderRadius: dot / 2, background: col }} />
        ))}
      </div>
    ),
    { width: size, height: size, headers: { "Cache-Control": "public, max-age=86400" } },
  );
}
