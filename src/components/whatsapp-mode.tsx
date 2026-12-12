"use client";
import { createContext, useContext, useEffect, useState } from "react";
import { waHref, type WhatsAppMode } from "@/lib/whatsapp";

const ModeContext = createContext<WhatsAppMode>("app");

export function WhatsAppModeProvider({ mode, children }: { mode: WhatsAppMode; children: React.ReactNode }) {
  return <ModeContext.Provider value={mode}>{children}</ModeContext.Provider>;
}

function useIsMobile(): boolean {
  const [mobile, setMobile] = useState(false);
  useEffect(() => {
    setMobile(/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent));
  }, []);
  return mobile;
}

/** Monta o link do WhatsApp conforme a preferência da clínica e o aparelho de quem clicou. */
export function useWhatsAppLink() {
  const mode = useContext(ModeContext);
  const mobile = useIsMobile();
  const web = mode === "web" && !mobile;
  return {
    web,
    label: web ? "Abrir no WhatsApp Web" : "Abrir no WhatsApp",
    link(phone: string, text: string) {
      const { href, target } = waHref(mode, phone, text, mobile);
      // Na aba do WhatsApp Web não usamos noopener/noreferrer, senão o navegador abre uma aba nova a cada clique
      return { href, target, rel: web ? undefined : "noopener noreferrer" };
    },
    /**
     * Abre a conversa pelo próprio clique (window.open), antes de a tela mudar. Sem isso, o React
     * pode trocar o link (próximo paciente) ou fechar o painel antes de o navegador seguir o link.
     */
    open(e: React.MouseEvent, phone: string, text: string) {
      const { href, target } = waHref(mode, phone, text, mobile);
      e.preventDefault();
      const w = window.open(href, target);
      if (w && !web) w.opener = null;
    },
  };
}
