import Link from "next/link";
import type { NavTab } from "@/lib/navigation";

/** Abas de uma seção do menu (Agenda ou Financeiro), no topo de cada página da seção. */
export function SectionTabs({ tabs, active }: { tabs: NavTab[]; active: string }) {
  if (tabs.length < 2) return null;
  return (
    <nav className="-mt-1 mb-3 flex flex-wrap gap-1 overflow-x-auto border-b border-gray-200" aria-label="Seções">
      {tabs.map((t) => (
        <Link
          key={t.key}
          href={t.href}
          aria-current={t.key === active ? "page" : undefined}
          className={`-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm ${t.key === active ? "font-medium" : "border-transparent text-gray-600 hover:text-gray-900"}`}
          style={t.key === active ? { borderColor: "var(--cor-primaria)", color: "var(--cor-primaria)" } : undefined}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
