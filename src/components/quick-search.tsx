"use client";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

export type QuickAction = { href: string; label: string; hint?: string };
type Hit = { id: string; name: string; hint: string };

/**
 * Busca rápida: botão "Buscar" no topo, ou as teclas "/" e Ctrl+K em qualquer tela.
 * Acha paciente por nome, CPF, telefone/WhatsApp ou @instagram e leva direto à ficha;
 * também lista os atalhos (Novo paciente, Agendar, Caixa...) que o perfil pode usar.
 */
export function QuickSearch({ actions, canSearch }: { actions: QuickAction[]; canSearch: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [loading, setLoading] = useState(false);
  const [sel, setSel] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  const close = useCallback(() => { setOpen(false); setQ(""); setHits([]); setSel(0); }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const typing = t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
      if ((e.key === "k" && (e.ctrlKey || e.metaKey)) || (e.key === "/" && !typing)) {
        e.preventDefault();
        setOpen(true);
      } else if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close]);

  useEffect(() => {
    if (!canSearch || q.trim().length < 2) { setHits([]); return; }
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      setLoading(true);
      try {
        const r = await fetch(`/api/busca?q=${encodeURIComponent(q)}`, { signal: ctrl.signal });
        if (r.ok) setHits((await r.json()).patients ?? []);
      } catch { /* digitação nova cancelou a busca anterior */ }
      setLoading(false);
    }, 200);
    return () => { clearTimeout(t); ctrl.abort(); };
  }, [q, canSearch]);

  const norm = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
  const shownActions = actions.filter((a) => !q.trim() || norm(a.label).includes(norm(q.trim())));
  const items = [
    ...hits.map((h) => ({ key: `p-${h.id}`, href: `/pacientes/${h.id}`, label: h.name, hint: h.hint, kind: "Paciente" })),
    ...shownActions.map((a) => ({ key: `a-${a.href}`, href: a.href, label: a.label, hint: a.hint ?? "", kind: "Ir para" })),
    ...(canSearch && q.trim().length >= 2 ? [{ key: "all", href: `/pacientes?q=${encodeURIComponent(q.trim())}`, label: `Ver todos os pacientes com “${q.trim()}”`, hint: "", kind: "Busca" }] : []),
  ];
  const go = (href: string) => { close(); router.push(href); };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex items-center gap-2 rounded-md border border-gray-200 bg-gray-50 px-2.5 py-1 text-xs text-gray-500 hover:bg-gray-100"
        title="Buscar paciente ou ir para uma tela (atalho: / ou Ctrl+K)"
      >
        <svg width="14" height="14" viewBox="0 0 20 20" fill="none" aria-hidden><circle cx="9" cy="9" r="6" stroke="currentColor" strokeWidth="2" /><path d="m14 14 4 4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
        <span className="hidden lg:inline">Buscar</span>
        <kbd className="hidden rounded border border-gray-300 bg-white px-1 text-[10px] lg:inline">/</kbd>
      </button>
      {open && (
        <div className="fixed inset-0 z-[60] flex items-start justify-center bg-black/30 p-3 pt-[10vh]" onClick={close}>
          <div role="dialog" aria-modal="true" aria-label="Busca rápida" className="w-full max-w-xl overflow-hidden rounded-xl bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-2 border-b border-gray-100 px-3">
              <svg width="16" height="16" viewBox="0 0 20 20" fill="none" aria-hidden className="text-gray-400"><circle cx="9" cy="9" r="6" stroke="currentColor" strokeWidth="2" /><path d="m14 14 4 4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
              <input
                ref={input}
                autoFocus
                value={q}
                onChange={(e) => { setQ(e.target.value); setSel(0); }}
                onKeyDown={(e) => {
                  if (e.key === "ArrowDown") { e.preventDefault(); setSel((s) => Math.min(s + 1, items.length - 1)); }
                  if (e.key === "ArrowUp") { e.preventDefault(); setSel((s) => Math.max(s - 1, 0)); }
                  if (e.key === "Enter" && items[sel]) { e.preventDefault(); go(items[sel].href); }
                }}
                placeholder={canSearch ? "Nome, CPF, telefone do paciente… ou uma tela" : "Ir para uma tela…"}
                className="w-full py-3 text-sm outline-none"
                aria-label="Buscar"
                autoComplete="off"
              />
              {loading && <span className="text-xs text-gray-400">buscando…</span>}
              <kbd className="rounded border border-gray-200 px-1 text-[10px] text-gray-400">Esc</kbd>
            </div>
            <ul className="max-h-[60vh] overflow-y-auto py-1" role="listbox">
              {items.map((it, i) => (
                <li key={it.key} role="option" aria-selected={i === sel}>
                  <button
                    type="button"
                    onMouseEnter={() => setSel(i)}
                    onClick={() => go(it.href)}
                    className={`flex w-full items-center gap-3 px-3 py-2 text-left text-sm ${i === sel ? "bg-sky-50" : ""}`}
                  >
                    <span className="w-16 shrink-0 text-[10px] uppercase tracking-wide text-gray-400">{it.kind}</span>
                    <span className="font-medium text-gray-800">{it.label}</span>
                    {it.hint && <span className="ml-auto truncate text-xs text-gray-500">{it.hint}</span>}
                  </button>
                </li>
              ))}
              {items.length === 0 && (
                <li className="px-3 py-6 text-center text-sm text-gray-500">
                  {q.trim().length >= 2 && !loading ? "Nenhum paciente encontrado." : "Digite pelo menos 2 letras."}
                </li>
              )}
            </ul>
            <p className="border-t border-gray-100 bg-gray-50 px-3 py-1.5 text-[11px] text-gray-500">↑ ↓ para escolher · Enter para abrir · atalho em qualquer tela: <kbd>/</kbd> ou <kbd>Ctrl+K</kbd></p>
          </div>
        </div>
      )}
    </>
  );
}
