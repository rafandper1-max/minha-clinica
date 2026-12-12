import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getClient } from "@/lib/branding";
import { can, ROLE_LABEL } from "@/lib/permissions";
import { BrandMark } from "@/components/brand-mark";
import { logout } from "../login/actions";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const c = getClient();
  const links = [
    { href: "/", label: "Hoje" },
    { href: "/agenda", label: "Agenda" },
    { href: "/pacientes", label: "Pacientes" },
    ...(can(user.role, "absences:financial") || can(user.role, "schedule:write") ? [{ href: "/faltas", label: "Faltas" }] : []),
    ...(can(user.role, "setup:write") ? [{ href: "/configuracoes", label: "Configurações" }] : []),
    ...(can(user.role, "audit:read") ? [{ href: "/auditoria", label: "Auditoria" }] : []),
  ];
  return (
    <div className="min-h-screen">
      <header className="border-b border-gray-200 bg-white">
        <div className="mx-auto flex max-w-7xl items-center gap-6 px-4 py-2.5">
          <Link href="/" className="flex items-center gap-2">
            <BrandMark size={26} />
            <span className="text-sm font-semibold">{c.nomeCurto}</span>
          </Link>
          <nav className="flex flex-1 gap-1 text-sm">
            {links.map((l) => (
              <Link key={l.href} href={l.href} className="rounded px-2.5 py-1 text-gray-700 hover:bg-gray-100">
                {l.label}
              </Link>
            ))}
          </nav>
          <div className="flex items-center gap-3 text-xs text-gray-600">
            <Link href="/senha" className="hover:underline">{user.name} · {ROLE_LABEL[user.role]}</Link>
            <form action={logout}><button className="btn-ghost">Sair</button></form>
          </div>
        </div>
      </header>
      {user.mustChangePassword && (
        <div className="bg-amber-50 px-4 py-2 text-center text-sm text-amber-800">
          Você está usando uma senha provisória. <Link href="/senha" className="font-medium underline">Troque agora</Link>.
        </div>
      )}
      <main className="mx-auto max-w-7xl p-4">{children}</main>
    </div>
  );
}
