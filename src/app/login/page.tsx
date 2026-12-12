import { getClient } from "@/lib/branding";
import { LoginForm } from "./form";
import { BrandMark } from "@/components/brand-mark";

export default function LoginPage() {
  const c = getClient();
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
        <LoginForm />
      </div>
    </main>
  );
}
