import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getClient } from "@/lib/branding";
import { BrandMark } from "@/components/brand-mark";
import { PENDING_2FA_COOKIE, verifyPending2fa } from "@/lib/session";
import { SecondFactorForm } from "./form";

export default async function Verificacao() {
  if (!(await verifyPending2fa((await cookies()).get(PENDING_2FA_COOKIE)?.value))) redirect("/login?expirou=1");
  const c = getClient();
  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <div className="card w-full max-w-sm">
        <div className="mb-4 flex items-center gap-3">
          <BrandMark size={36} />
          <div>
            <p className="text-sm font-semibold leading-tight">{c.nome}</p>
            <p className="text-xs text-gray-500">Verificação em duas etapas</p>
          </div>
        </div>
        <p className="mb-3 text-sm text-gray-600">Abra o aplicativo autenticador no seu celular e digite o código de 6 dígitos.</p>
        <SecondFactorForm />
      </div>
    </main>
  );
}
