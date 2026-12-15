import { BrandMark } from "@/components/brand-mark";

export const metadata = { title: "Sem conexão" };

/** Página mostrada pelo app instalado quando o celular está sem internet. */
export default function Offline() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-3 p-6 text-center">
      <BrandMark size={40} />
      <h1 className="text-lg font-semibold">Sem conexão com a internet</h1>
      <p className="max-w-xs text-sm text-gray-600">Por segurança, os dados dos pacientes não ficam guardados no celular. Conecte-se e tente de novo.</p>
      <a className="btn" href="/agenda">Tentar de novo</a>
    </main>
  );
}
