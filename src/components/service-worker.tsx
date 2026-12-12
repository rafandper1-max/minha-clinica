"use client";
import { useEffect } from "react";

/** Registra o service worker (necessário para instalar o sistema como app no celular). */
export function ServiceWorker() {
  useEffect(() => {
    const secure = location.protocol === "https:" || location.hostname === "localhost";
    if ("serviceWorker" in navigator && secure) navigator.serviceWorker.register("/sw.js").catch(() => {});
  }, []);
  return null;
}
