import type { Metadata } from "next";
import "./globals.css";

// A marca vem de clientes/<CLIENTE>/cliente.json em tempo de execução, não de build
export const dynamic = "force-dynamic";
import { getClient } from "@/lib/branding";

export async function generateMetadata(): Promise<Metadata> {
  const c = getClient();
  return { title: `${c.nomeCurto} · Minha Clínica`, description: `Sistema de gestão · ${c.nome}` };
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
      </body>
    </html>
  );
}
