import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getClient } from "@/lib/branding";
import { ROLE_LABEL } from "@/lib/permissions";
import { navItems } from "@/lib/navigation";
import { TopNav } from "@/components/top-nav";
import { BrandMark } from "@/components/brand-mark";
import { MobileMenu } from "@/components/mobile-menu";
import { BottomNav } from "@/components/bottom-nav";
import { InstallHint } from "@/components/install-hint";
import { QuickSearch, type QuickAction } from "@/components/quick-search";
import { can, canSchedule } from "@/lib/permissions";
import { ArrivalAlert } from "@/components/arrival-alert";
import { waitingFor } from "@/lib/arrivals";
import { WhatsAppModeProvider } from "@/components/whatsapp-mode";
import { getWhatsAppMode } from "@/lib/settings";
import { logout } from "../login/actions";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const c = getClient();
  const items = navItems({ role: user.role, professionalActive: Boolean(user.professional?.active) });
  const account = [
    { href: "/conta", label: "Minha conta e segurança" },
    { href: "/celular", label: "Agenda no celular" },
  ];
  // Atalhos da busca rápida: só o que o perfil pode usar
  const actions: QuickAction[] = [
    ...(can(user.role, "patients:write") ? [{ href: "/pacientes/novo", label: "Novo paciente", hint: "cadastrar" }] : []),
    ...(canSchedule(user.role) ? [{ href: "/agenda?novo=1", label: "Novo agendamento", hint: "agendar" }] : []),
    ...items.flatMap((i) => (i.tabs && i.tabs.length > 1 ? i.tabs.map((t) => ({ href: t.href, label: t.label, hint: i.label })) : [{ href: i.href, label: i.label }])),
    ...account,
  ];
  return (
    <div className="min-h-screen">
      <header className="app-header sticky top-0 z-40 border-b border-gray-200 bg-white">
        <div className="mx-auto flex max-w-7xl items-center gap-4 px-4 py-2.5">
          <Link href="/" className="flex items-center gap-2">
            <BrandMark size={26} />
            <span className="text-sm font-semibold leading-tight">{c.nomeCurto}</span>
          </Link>
          <TopNav items={items} />
          <div className="ml-auto">
            <QuickSearch actions={actions} canSearch={can(user.role, "patients:read")} />
          </div>
          <div className="hidden items-center gap-3 text-xs text-gray-600 md:flex">
            <Link href="/celular" className="hover:underline" title="Instalar no celular e assinar a agenda">📱 Celular</Link>
            <Link href="/conta" className="max-w-[16rem] truncate hover:underline" title="Minha conta e segurança">{user.name} · {ROLE_LABEL[user.role]}</Link>
            <form action={logout}><button className="btn-ghost">Sair</button></form>
          </div>
          <MobileMenu items={items} extra={account} who={`${user.name} · ${ROLE_LABEL[user.role]}`} logout={logout} />
        </div>
      </header>
      {user.mustChangePassword && (
        <div className="bg-amber-50 px-4 py-2 text-center text-sm text-amber-800">
          Você está usando uma senha provisória. <Link href="/conta" className="font-medium underline">Troque agora</Link>.
        </div>
      )}
      <InstallHint />
      <main className="app-main mx-auto max-w-7xl p-3 sm:p-4">
        <WhatsAppModeProvider mode={await getWhatsAppMode()}>{children}</WhatsAppModeProvider>
      </main>
      <BottomNav items={items} canSchedule={canSchedule(user.role)} />
      {user.professional?.active && <ArrivalAlert initial={await waitingFor(user.professional.id)} sound={user.arrivalSound} />}
    </div>
  );
}
