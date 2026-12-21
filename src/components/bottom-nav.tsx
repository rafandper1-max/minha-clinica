"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { activeItem, type NavItem } from "@/lib/navigation";

/** Pedido para abrir o "Novo agendamento" quando a agenda já está aberta. */
export const NEW_APPOINTMENT_EVENT = "mc:novo-agendamento";

const ICON: Record<string, React.ReactNode> = {
  hoje: <path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" />,
  agenda: (
    <>
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M3 10h18M8 3v4M16 3v4" />
    </>
  ),
  pacientes: (
    <>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.5 20c.8-3.5 3.4-5.5 6.5-5.5s5.7 2 6.5 5.5M16 4.5a3.5 3.5 0 0 1 0 7M18 14.8c1.9.7 3.1 2.4 3.5 5.2" />
    </>
  ),
  "meus-pacientes": (
    <>
      <circle cx="12" cy="8" r="3.5" />
      <path d="M5 20c.8-3.5 3.6-5.5 7-5.5s6.2 2 7 5.5" />
    </>
  ),
  financeiro: (
    <>
      <rect x="2.5" y="6" width="19" height="13" rx="2" />
      <circle cx="12" cy="12.5" r="2.5" />
      <path d="M6 9.5v6M18 9.5v6" />
    </>
  ),
  painel: <path d="M4 20V11M10 20V5M16 20v-7M21 20H3" />,
};

/**
 * Barra de baixo do celular, como num aplicativo: as 4 telas mais usadas do perfil
 * e, para quem agenda, o botão "+" no meio. O menu ☰ do topo continua com todas as páginas.
 */
export function BottomNav({ items, canSchedule }: { items: NavItem[]; canSchedule: boolean }) {
  const path = usePathname();
  const active = activeItem(items, path);
  const pick = (keys: string[]) => items.find((i) => keys.includes(i.key));
  const slots = [
    pick(["hoje"]),
    pick(["agenda"]),
    pick(["meus-pacientes"]) ?? pick(["pacientes"]),
    pick(["financeiro"]) ?? pick(["painel"]) ?? (pick(["meus-pacientes"]) ? pick(["pacientes"]) : undefined),
  ].filter((i): i is NavItem => Boolean(i));
  const half = Math.ceil(slots.length / 2);
  const link = (i: NavItem) => {
    const on = i.key === active;
    return (
      <Link
        key={i.key}
        href={i.href}
        aria-current={on ? "page" : undefined}
        className={`flex flex-1 flex-col items-center gap-0.5 py-1.5 text-[11px] ${on ? "font-semibold" : "text-gray-500"}`}
        style={on ? { color: "var(--cor-primaria)" } : undefined}
      >
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          {ICON[i.key] ?? ICON.hoje}
        </svg>
        <span className="max-w-full truncate px-0.5">{i.key === "meus-pacientes" ? "Meus" : i.label}</span>
      </Link>
    );
  };
  return (
    <nav
      aria-label="Atalhos"
      className="bottom-nav fixed inset-x-0 bottom-0 z-40 flex items-stretch border-t border-gray-200 bg-white/95 backdrop-blur md:hidden"
    >
      {slots.slice(0, half).map(link)}
      {canSchedule && (
        <div className="flex flex-1 items-center justify-center">
          <Link
            href="/agenda?novo=1"
            onClick={(e) => {
              // Já na agenda: abre o painel direto (a mesma página não remonta ao trocar só o ?novo=1)
              if (path === "/agenda") {
                e.preventDefault();
                window.dispatchEvent(new Event(NEW_APPOINTMENT_EVENT));
              }
            }}
            aria-label="Novo agendamento"
            title="Novo agendamento"
            className="flex h-11 w-11 items-center justify-center rounded-full text-2xl leading-none text-white shadow-md"
            style={{ background: "var(--cor-primaria)" }}
          >
            +
          </Link>
        </div>
      )}
      {slots.slice(half).map(link)}
    </nav>
  );
}
