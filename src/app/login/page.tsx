import { getClient } from "@/lib/branding";
import { LoginForm } from "./form";
import { BrandMark } from "@/components/brand-mark";

export const metadata = { title: "Entrar" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ expirou?: string }> }) {
  const c = getClient();
  const { expirou } = await searchParams;
  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <div className="card w-full max-w-sm">
        <div className="mb-5 flex items-center gap-3">
          <BrandMark size={36} />
          <div>
            <p className="text-sm font-semibold leading-tight">{c.nome}</p>
            <p className="text-xs text-gray-500">Minha Clínica</p>
          </div>
        </div>
        {expirou && <p className="mb-3 rounded bg-amber-50 p-2 text-xs text-amber-800">O tempo para digitar o código acabou. Entre de novo.</p>}
        <LoginForm />
      </div>
    </main>
  );
}
