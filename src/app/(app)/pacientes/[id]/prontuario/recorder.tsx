"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

// Cada trecho é um arquivo completo: se a internet cair, só o que falta é reenviado
const SEGMENT_MS = 180_000;
const RETRY_MS = [2000, 5000, 15000, 30000];
const FORMATS = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus"];

type Phase = "parado" | "abrindo" | "gravando" | "pausado" | "gerando";
type Piece = { n: number; seconds: number; blob: Blob };
type Answer = { ok: boolean; message?: string; id?: string; nextSeq?: number; have?: number; noteId?: string; patientId?: string };

async function call(url: string, body: BodyInit, type?: string): Promise<{ status: number; data: Answer }> {
  const r = await fetch(url, { method: "POST", body, headers: type ? { "Content-Type": type } : undefined });
  const data = (await r.json().catch(() => ({ ok: false, message: "O servidor não respondeu como esperado." }))) as Answer;
  return { status: r.status, data };
}
const json = (v: unknown) => JSON.stringify(v);
const clock = (s: number) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

/** Grava a sessão no navegador, envia em trechos e pede o rascunho no fim. O áudio fica só na memória até ser enviado. */
export function Recorder({ appointmentId, label, resumeId, resumeCount, failed, test }: {
  appointmentId: string;
  label: string;
  // Gravação deste atendimento que ficou aberta (aba fechada, erro ao resumir)
  resumeId: string | null;
  resumeCount: number;
  failed: string | null;
  test: boolean;
}) {
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>("parado");
  const [seconds, setSeconds] = useState(0);
  const [waiting, setWaiting] = useState(0);
  const [error, setError] = useState<string | null>(failed);
  const [offline, setOffline] = useState(false);
  const [draftUrl, setDraftUrl] = useState<string | null>(null);
  const [open, setOpen] = useState<{ id: string; count: number } | null>(resumeId ? { id: resumeId, count: resumeCount } : null);

  const rec = useRef<{ id: string; next: number; count: number; stream: MediaStream; current: MediaRecorder; lock?: WakeLockSentinel } | null>(null);
  const queue = useRef<Piece[]>([]);
  const sending = useRef<Promise<string | null> | null>(null);
  const piece = useRef({ ms: 0, since: 0 });
  const total = useRef(0);
  const dropped = useRef(false);

  /** Envia os trechos em ordem. Erro de rede ou do fornecedor: tenta de novo. Recusa do servidor: para e devolve o motivo. */
  const flush = useCallback((id: string): Promise<string | null> => {
    sending.current ??= (async () => {
      let tries = 0;
      while (queue.current.length) {
        const p = queue.current[0];
        try {
          const { status, data } = await call(`/api/gravacoes/${id}/trecho?n=${p.n}&s=${Math.round(p.seconds)}`, p.blob, p.blob.type || "application/octet-stream");
          if (data.ok) {
            queue.current.shift(); setWaiting(queue.current.length); setOffline(false); tries = 0;
            continue;
          }
          if (status < 500 && status !== 401 && status !== 408 && status !== 429) return data.message ?? "O servidor recusou a gravação.";
        } catch { /* sem conexão */ }
        setOffline(true);
        await new Promise((r) => setTimeout(r, RETRY_MS[Math.min(tries++, RETRY_MS.length - 1)]));
      }
      return null;
    })().finally(() => { sending.current = null; });
    return sending.current;
  }, []);

  const closeMic = useCallback(() => {
    rec.current?.stream.getTracks().forEach((t) => t.stop());
    void rec.current?.lock?.release().catch(() => {});
  }, []);

  const spoken = () => piece.current.ms + (piece.current.since ? Date.now() - piece.current.since : 0);

  /** Abre um gravador novo no mesmo microfone. O trecho entra na fila quando o gravador é fechado. */
  const openPiece = useCallback((stream: MediaStream, n: number, id: string): MediaRecorder => {
    const mimeType = FORMATS.find((f) => MediaRecorder.isTypeSupported(f));
    const m = new MediaRecorder(stream, { ...(mimeType ? { mimeType } : {}), audioBitsPerSecond: 32_000 });
    const parts: Blob[] = [];
    // Fica null quando o gravador para sozinho (microfone desconectado, ligação no celular)
    let length: number | null = null;
    m.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
    m.addEventListener("fechar", (e) => { length = (e as CustomEvent<number>).detail; });
    m.onstop = () => {
      if (dropped.current) return;
      if (length === null) {
        length = spoken() / 1000;
        closeMic();
        rec.current = null;
        setError("O microfone parou. O que foi gravado até aqui está salvo: continue gravando ou gere o rascunho.");
        setPhase("parado");
      }
      queue.current.push({ n, seconds: length, blob: new Blob(parts, { type: m.mimeType }) });
      setWaiting(queue.current.length);
      void flush(id).then((refused) => { if (refused) { dropped.current = true; setError(refused); closeMic(); rec.current = null; queue.current = []; setWaiting(0); setPhase("parado"); } });
    };
    m.start();
    piece.current = { ms: 0, since: Date.now() };
    return m;
  }, [closeMic, flush]);

  const closePiece = useCallback((m: MediaRecorder) => new Promise<void>((done) => {
    if (m.state === "inactive") return done();
    m.dispatchEvent(new CustomEvent("fechar", { detail: spoken() / 1000 }));
    m.addEventListener("stop", () => done(), { once: true });
    m.stop();
  }), []);

  async function start() {
    setError(null); setDraftUrl(null); setPhase("abrindo");
    dropped.current = false;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setError("Este navegador não grava áudio aqui. O endereço precisa começar com https://."); setPhase("parado");
      return;
    }
    let stream: MediaStream | null = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
      const { data } = await call("/api/gravacoes", json({ appointmentId }), "application/json");
      if (!data.ok || !data.id) throw new Error(data.message);
      const n = data.nextSeq ?? 0;
      const count = (data.have ?? 0) + queue.current.length + 1;
      const lock = await navigator.wakeLock?.request("screen").catch(() => undefined);
      rec.current = { id: data.id, next: n + 1, count, stream, current: openPiece(stream, n, data.id), lock };
      total.current = 0; setSeconds(0);
      setOpen({ id: data.id, count });
      setPhase("gravando");
    } catch (e) {
      stream?.getTracks().forEach((t) => t.stop());
      setError((e as Error).name === "NotAllowedError" ? "O navegador bloqueou o microfone. Libere o acesso no cadeado ao lado do endereço." : (e as Error).message || "Não foi possível começar a gravar.");
      setPhase("parado");
    }
  }

  function togglePause() {
    const r = rec.current;
    if (!r) return;
    if (phase === "gravando") {
      r.current.pause();
      piece.current = { ms: spoken(), since: 0 };
      setPhase("pausado");
    } else {
      r.current.resume();
      piece.current.since = Date.now();
      setPhase("gravando");
    }
  }

  async function finish(id: string, count: number) {
    setPhase("gerando"); setError(null);
    let refused = await flush(id);
    while (!refused && queue.current.length) refused = await flush(id);
    if (refused) { setError(refused); setPhase("parado"); return; }
    try {
      const { data } = await call(`/api/gravacoes/${id}/finalizar`, json({ count }), "application/json");
      if (!data.ok || !data.noteId) throw new Error(data.message);
      const url = `/pacientes/${data.patientId}/prontuario?editar=${data.noteId}#novo`;
      setOpen(null); setPhase("parado"); setDraftUrl(url);
      // Se a pessoa já digitou algo no formulário, não troca a tela por cima
      const box = document.querySelector<HTMLTextAreaElement>("#content");
      if (!box || box.value === box.defaultValue) router.push(url);
    } catch (e) {
      setError((e as Error).message || "Sem conexão. Tente gerar o rascunho de novo."); setPhase("parado");
    }
  }

  async function stop() {
    const r = rec.current;
    if (!r) return;
    setPhase("gerando");
    await closePiece(r.current);
    closeMic();
    rec.current = null;
    setOpen({ id: r.id, count: r.count });
    await finish(r.id, r.count);
  }

  async function discard() {
    if (!window.confirm("Descartar a gravação? O texto já transcrito é apagado.")) return;
    const id = rec.current?.id ?? open?.id;
    dropped.current = true;
    closeMic();
    rec.current = null; queue.current = []; setWaiting(0);
    if (id) await call(`/api/gravacoes/${id}/descartar`, "").catch(() => null);
    setOpen(null); setError(null); setPhase("parado");
    router.refresh();
  }

  // Relógio e troca de trecho
  useEffect(() => {
    if (phase !== "gravando") return;
    const t = setInterval(() => {
      const r = rec.current;
      if (!r) return;
      if (spoken() >= SEGMENT_MS) {
        const old = r.current;
        const length = spoken();
        total.current += length / 1000;
        // O próximo começa antes de o atual fechar, para não perder fala
        const next = r.next++;
        r.count++;
        setOpen({ id: r.id, count: r.count });
        const closing = closePiece(old);
        r.current = openPiece(r.stream, next, r.id);
        void closing;
      }
      setSeconds(total.current + spoken() / 1000);
    }, 500);
    return () => clearInterval(t);
  }, [phase, closePiece, openPiece]);

  // Fechar a aba perde o trecho que ainda não foi enviado
  const busy = phase === "gravando" || phase === "pausado" || waiting > 0;
  useEffect(() => {
    if (!busy) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [busy]);

  // Saiu da tela dentro do sistema: fecha o trecho e envia; a gravação fica aberta para retomar
  useEffect(() => () => {
    const r = rec.current;
    if (r) void closePiece(r.current).then(closeMic);
  }, [closePiece, closeMic]);

  const live = phase === "gravando" || phase === "pausado";
  return (
    <div className="card" id="gravar">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="h2 mb-0">Gravar a sessão</h2>
        {test && <span className="rounded bg-amber-50 px-1.5 py-0.5 text-xs text-amber-800">modo teste</span>}
      </div>
      <p className="text-sm text-gray-600">{label}</p>
      {live && (
        <p className="mt-2 flex items-center gap-2 text-lg font-semibold" role="status">
          <span className={`h-3 w-3 rounded-full ${phase === "gravando" ? "animate-pulse bg-red-600" : "bg-gray-400"}`} />
          <span className="tabular-nums">{clock(seconds)}</span>
          <span className="text-sm font-normal text-gray-600">{phase === "gravando" ? "gravando" : "em pausa"}</span>
        </p>
      )}
      {phase === "gerando" && <p className="mt-2 text-sm text-gray-600" role="status">Preparando o rascunho. Leva até alguns minutos; mantenha esta tela aberta.</p>}
      {offline && waiting > 0 && <p className="mt-2 rounded bg-amber-50 p-2 text-sm text-amber-800">Sem enviar agora: {waiting} trecho(s) esperando neste aparelho. Mantenha a tela aberta.</p>}
      {error && <p className="mt-2 rounded bg-red-50 p-2 text-sm text-red-700">{error}</p>}
      {draftUrl && <p className="mt-2 text-sm">Rascunho pronto. <a className="underline" href={draftUrl}>Abrir e revisar</a></p>}
      <div className="mt-3 flex flex-wrap gap-2">
        {live ? (
          <>
            <button type="button" className="btn" onClick={stop}>Encerrar e gerar rascunho</button>
            <button type="button" className="btn-ghost px-3 py-1.5 text-sm" onClick={togglePause}>{phase === "gravando" ? "Pausar" : "Continuar"}</button>
            <button type="button" className="btn-ghost px-3 py-1.5 text-sm text-red-700" onClick={discard}>Descartar</button>
          </>
        ) : phase === "parado" ? (
          <>
            <button type="button" className={open ? "btn-ghost px-3 py-1.5 text-sm" : "btn"} onClick={start}>{open ? "Continuar gravando" : "Começar a gravar"}</button>
            {open && <button type="button" className="btn" onClick={() => finish(open.id, open.count)}>Gerar rascunho</button>}
            {open && <button type="button" className="btn-ghost px-3 py-1.5 text-sm text-red-700" onClick={discard}>Descartar</button>}
          </>
        ) : null}
      </div>
      <p className="mt-2 text-xs text-gray-500">Avise todos na sala antes de começar. O áudio não é guardado; o texto é apagado quando você assina ou em até 7 dias.</p>
    </div>
  );
}
