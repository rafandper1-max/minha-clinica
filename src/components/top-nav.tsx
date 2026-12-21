"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { activeItem, type NavItem } from "@/lib/navigation";

/** Menu do topo (computador): marca o grupo da página atual. */
export function TopNav({ items }: { items: NavItem[] }) {
  const path = usePathname();
  const active = activeItem(items, path);
  return (
    <nav className="hidden flex-1 gap-1 text-sm md:flex">
      {items.map((i) => (
        <Link
          key={i.key}
          href={i.href}
          aria-current={i.key === active ? "page" : undefined}
          className={`rounded px-2.5 py-1 ${i.key === active ? "bg-gray-100 font-medium text-gray-900" : "text-gray-700 hover:bg-gray-100"}`}
        >
          {i.label}
        </Link>
      ))}
    </nav>
  );
}
