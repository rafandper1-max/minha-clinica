import type { MetadataRoute } from "next";
import { getClient } from "@/lib/branding";

/** Torna o sistema instalável no celular e no computador (PWA). */
export default function manifest(): MetadataRoute.Manifest {
  const c = getClient();
  return {
    name: `${c.nomeCurto} · Minha Clínica`,
    short_name: c.nomeCurto.length > 12 ? "Clínica" : c.nomeCurto,
    description: `Agenda e atendimentos · ${c.nome}`,
    lang: "pt-BR",
    start_url: "/agenda",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#f7f8fa",
    theme_color: c.cores.primaria,
    icons: [
      { src: "/pwa-icon/192", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/pwa-icon/512", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/pwa-icon/512?maskable=1", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "Hoje", url: "/" },
      { name: "Agenda", url: "/agenda" },
      { name: "Pacientes", url: "/pacientes" },
    ],
  };
}
