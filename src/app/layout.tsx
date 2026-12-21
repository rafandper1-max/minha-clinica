import type { Metadata, Viewport } from "next";
import "./globals.css";

// A marca vem de clientes/<CLIENTE>/cliente.json em tempo de execução, não de build
export const dynamic = "force-dynamic";
import { getClient } from "@/lib/branding";
import { ServiceWorker } from "@/components/service-worker";

export async function generateMetadata(): Promise<Metadata> {
  const c = getClient();
  return {
    title: { default: `${c.nomeCurto} · Minha Clínica`, template: `%s · ${c.nomeCurto}` },
    description: `Sistema de gestão · ${c.nome}`,
    appleWebApp: { capable: true, title: c.nomeCurto, statusBarStyle: "default" },
    icons: { apple: "/pwa-icon/180" },
  };
}

export function generateViewport(): Viewport {
  return { themeColor: getClient().cores.primaria, width: "device-width", initialScale: 1, viewportFit: "cover" };
}

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const c = getClient();
  const style = {
    "--cor-primaria": c.cores.primaria,
    "--cor-secundaria": c.cores.secundaria,
    "--cor-destaque1": c.cores.destaque1,
    "--cor-destaque2": c.cores.destaque2,
  } as React.CSSProperties;
  return (
    <html lang="pt-BR">
      <body style={style} className="antialiased">
        {children}
        <ServiceWorker />
      </body>
    </html>
  );
}
