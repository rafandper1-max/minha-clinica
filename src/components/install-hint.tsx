"use client";
import Link from "next/link";
import { useEffect, useState } from "react";

type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
const KEY = "mc-instalar-dispensado";

/**
 * Aviso no celular para instalar o sistema como aplicativo.
 * Android/Chrome: botão que abre a instalação. iPhone/Safari: mostra o caminho no menu Compartilhar.
 * Some quando o sistema já está aberto como app ou quando a pessoa toca em "Agora não".
 */
export function InstallHint() {
  const [evt, setEvt] = useState<InstallEvent | null>(null);
  const [ios, setIos] = useState(false);
  const [show, setShow] = useState(false);

  useEffect(() => {
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
    const small = window.matchMedia("(max-width: 767px)").matches;
    if (standalone || !small || localStorage.getItem(KEY)) return;
    const ua = navigator.userAgent;
    const isIos = /iPhone|iPad|iPod/.test(ua) && !/CriOS|FxiOS|EdgiOS/.test(ua);
    setIos(isIos);
    if (isIos) setShow(true);
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setEvt(e as InstallEvent);
      setShow(true);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    return () => window.removeEventListener("beforeinstallprompt", onPrompt);
  }, []);

  if (!show) return null;
  const dismiss = () => {
    localStorage.setItem(KEY, "1");
    setShow(false);
  };
  return (
    <div className="flex items-center gap-2 border-b border-sky-100 bg-sky-50 px-3 py-2 text-xs text-sky-900 md:hidden">
      <span className="text-lg" aria-hidden="true">📲</span>
      <p className="flex-1">
        {ios ? (
          <>Instale como app: toque em <b>Compartilhar</b> (quadrado com seta) e depois em <b>Adicionar à Tela de Início</b>.</>
        ) : (
          <>Use o sistema como aplicativo, com ícone na tela do celular.</>
        )}{" "}
        <Link href="/celular" className="underline">Ajuda</Link>
      </p>
      {evt && (
        <button
          className="btn px-2.5 py-1 text-xs"
          onClick={async () => {
            await evt.prompt();
            const r = await evt.userChoice;
            if (r.outcome === "accepted") setShow(false);
            setEvt(null);
          }}
        >
          Instalar
        </button>
      )}
      <button className="px-1 text-sky-700" onClick={dismiss} aria-label="Agora não">Agora não</button>
    </div>
  );
}
