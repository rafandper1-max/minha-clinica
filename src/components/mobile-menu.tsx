"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { activeItem, type NavItem } from "@/lib/navigation";

/** Menu do celular: botão ☰ que abre a lista de páginas, com as abas de Agenda e Financeiro logo abaixo de cada grupo. */
export function MobileMenu(props: { items: NavItem[]; extra: { href: string; label: string }[]; who: string; logout: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const path = usePathname();
  useEffect(() => setOpen(false), [path]);
  const active = activeItem(props.items, path);
  return (
    <div className="ml-auto md:hidden">
      <button className="rounded-md border border-gray-300 px-3 py-1.5 text-lg leading-none" aria-label="Menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? "×" : "☰"}
      </button>
      {open && (
        <div className="absolute inset-x-0 top-full max-h-[80vh] overflow-y-auto border-b border-gray-200 bg-white shadow-lg">
          <nav className="flex flex-col p-2">
            {props.items.map((i) =>
              i.tabs && i.tabs.length > 1 ? (
                <div key={i.key} className="py-1">
                  <div className="px-3 pb-1 pt-2 text-xs font-semibold uppercase tracking-wide text-gray-400">{i.label}</div>
                  {i.tabs.map((t) => (
                    <Link key={t.key} href={t.href} className="block rounded py-2 pl-6 pr-3 text-sm text-gray-700">
                      {t.label}
                    </Link>
                  ))}
                </div>
              ) : (
                <Link key={i.key} href={i.href} className={`rounded px-3 py-2.5 text-sm ${i.key === active ? "bg-gray-100 font-medium" : "text-gray-700"}`}>
                  {i.label}
                </Link>
              ),
            )}
            {props.extra.map((l) => (
              <Link key={l.href} href={l.href} className={`rounded px-3 py-2.5 text-sm ${path === l.href ? "bg-gray-100 font-medium" : "text-gray-700"}`}>
                {l.label}
              </Link>
            ))}
          </nav>
          <div className="flex items-center justify-between border-t border-gray-100 px-5 py-3 text-xs text-gray-600">
            <span>{props.who}</span>
            <form action={props.logout}><button className="btn-ghost">Sair</button></form>
          </div>
        </div>
      )}
    </div>
  );
}
