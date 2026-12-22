"use client";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { Waiting } from "@/lib/arrivals";
import { updateAttendance } from "@/app/(app)/actions/appointments";
import { setArrivalSound } from "@/app/(app)/actions/account";
import { chime, unlockSound } from "./chime";

const EVERY_MS = 10_000;
const PLAYED = "mc-chegadas-tocadas";

const played = (): string[] => {
  try {
    return JSON.parse(sessionStorage.getItem(PLAYED) ?? "[]");
  } catch {
    return [];
  }
};

/**
 * Aviso de chegada, em qualquer tela do sistema: fica visível até o profissional iniciar o atendimento.
 * Não tem botão de fechar de propósito.
 */
export function ArrivalAlert(props: { initial: Waiting[]; sound: boolean }) {
  const router = useRouter();
  const [waiting, setWaiting] = useState(props.initial);
  const [sound, setSound] = useState(props.sound);
  const [now, setNow] = useState<number | null>(null);
  const [pending, start] = useTransition();
  const soundRef = useRef(sound);
  useEffect(() => {
    soundRef.current = sound;
  }, [sound]);

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/chegadas", { cache: "no-store" });
      // Sem conexão ou sessão expirada: mantém o aviso que já está na tela
      if (!r.ok || !r.headers.get("content-type")?.includes("json")) return;
      setWaiting(((await r.json()) as { waiting: Waiting[] }).waiting);
    } catch {
      /* tenta de novo na próxima volta */
    }
  }, []);

  useEffect(() => {
    const tick = () => {
      setNow(Date.now());
      void load();
    };
    tick();
    const t = setInterval(tick, EVERY_MS);
    const back = () => document.visibilityState === "visible" && tick();
    document.addEventListener("visibilitychange", back);
    // O navegador só libera som depois de um clique na página
    window.addEventListener("pointerdown", unlockSound, { once: true });
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", back);
      window.removeEventListener("pointerdown", unlockSound);
    };
  }, [load]);

  useEffect(() => {
    const done = played();
    const fresh = waiting.filter((w) => !done.includes(w.id));
    if (!fresh.length) return;
    sessionStorage.setItem(PLAYED, JSON.stringify([...done, ...fresh.map((w) => w.id)].slice(-50)));
    if (soundRef.current) chime();
  }, [waiting]);

  if (!waiting.length) return null;
  const minutes = (iso: string) => (now ? Math.max(0, Math.floor((now - Date.parse(iso)) / 60_000)) : 0);
  return (
    <div role="alert" className="fixed inset-x-2 top-16 z-[60] mx-auto max-w-md space-y-2 rounded-xl border-2 bg-white p-3 shadow-2xl sm:inset-x-auto sm:right-4 sm:w-96" style={{ borderColor: "var(--cor-secundaria)" }}>
      <div className="flex items-center gap-2">
        <span className="h-2.5 w-2.5 animate-pulse rounded-full" style={{ background: "var(--cor-secundaria)" }} />
        <p className="flex-1 text-sm font-semibold">{waiting.length === 1 ? "Paciente aguardando" : `${waiting.length} pacientes aguardando`}</p>
        <button
          type="button"
          className="btn-ghost"
          aria-pressed={sound}
          onClick={() => {
            const on = !sound;
            setSound(on);
            if (on) chime();
            void setArrivalSound(on);
          }}
        >
          {sound ? "🔔 Som ligado" : "🔕 Som desligado"}
        </button>
      </div>
      <ul className="max-h-64 space-y-2 overflow-y-auto">
        {waiting.map((w) => (
          <li key={w.id} className="flex items-center gap-2 rounded-lg bg-gray-50 p-2">
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium">{w.patientName}</p>
              <p className="text-xs text-gray-600">Horário das {w.time} · {w.roomName} · {minutes(w.arrivedAt) < 1 ? "chegou agora" : `aguardando há ${minutes(w.arrivedAt)} min`}</p>
            </div>
            <button
              type="button"
              className="btn"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const f = new FormData();
                  f.set("id", w.id);
                  f.set("step", "iniciar");
                  await updateAttendance(f);
                  await load();
                  router.refresh();
                })
              }
            >
              Iniciar
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
