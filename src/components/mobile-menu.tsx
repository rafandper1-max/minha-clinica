"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

/** Menu do celular: botão ☰ que abre a lista de páginas. */
export function MobileMenu(props: { links: { href: string; label: string }[]; who: string; logout: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const path = usePathname();
  useEffect(() => setOpen(false), [path]);
  return (
    <div className="ml-auto md:hidden">
      <button className="rounded-md border border-gray-300 px-3 py-1.5 text-lg leading-none" aria-label="Menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? "×" : "☰"}
      </button>
      {open && (
        <div className="absolute inset-x-0 top-full border-b border-gray-200 bg-white shadow-lg">
          <nav className="flex flex-col p-2">
            {props.links.map((l) => (
              <Link
                key={l.href}
                href={l.href}
                className={`rounded px-3 py-2.5 text-sm ${path === l.href ? "bg-gray-100 font-medium" : "text-gray-700"}`}
              >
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
