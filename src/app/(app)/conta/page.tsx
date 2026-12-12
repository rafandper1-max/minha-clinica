import { requireUser } from "@/lib/auth";
import { ROLE_LABEL } from "@/lib/permissions";
import { PasswordForm } from "./password-form";

export default async function Conta({ searchParams }: { searchParams: Promise<{ provisoria?: string }> }) {
  const user = await requireUser();
  const { provisoria } = await searchParams;
  return (
    <div className="max-w-2xl space-y-4">
      <div>
        <h1 className="h1 mb-1">Minha conta e segurança</h1>
        <p className="text-sm text-gray-500">{user.name} · {user.email} · {ROLE_LABEL[user.role]}</p>
      </div>
      {(provisoria || user.mustChangePassword) && (
        <p className="rounded bg-amber-50 p-3 text-sm text-amber-800">Você entrou com uma senha provisória. Crie a sua senha pessoal para continuar.</p>
      )}
      <section className="card max-w-md">
        <h2 className="h2">Trocar senha</h2>
        <PasswordForm />
      </section>
    </div>
  );
}
