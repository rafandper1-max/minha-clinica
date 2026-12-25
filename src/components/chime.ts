"use client";
/** Som discreto de duas notas, gerado no navegador (sem arquivo de áudio). */
let ctx: AudioContext | null = null;

function context(): AudioContext | null {
  if (typeof window === "undefined" || !("AudioContext" in window)) return null;
  ctx ??= new AudioContext();
  return ctx;
}

export function unlockSound() {
  void context()?.resume();
}

export async function chime() {
  const c = context();
  if (!c) return;
  // Se o navegador ainda não liberou o som, resume() fica pendente até o próximo clique e o aviso visual basta
  await c.resume();
  [659.25, 880].forEach((freq, i) => {
    const osc = c.createOscillator();
    const gain = c.createGain();
    const at = c.currentTime + i * 0.18;
    osc.type = "sine";
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(0.12, at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.5);
    osc.connect(gain).connect(c.destination);
    osc.start(at);
    osc.stop(at + 0.55);
  });
}
