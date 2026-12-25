"use client";
import { useState, useTransition } from "react";
import { chime } from "@/components/chime";
import { setArrivalSound } from "../actions/account";

export function SoundForm({ initial }: { initial: boolean }) {
  const [on, setOn] = useState(initial);
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-wrap items-center gap-3 text-sm">
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={on} disabled={pending} onChange={(e) => { const v = e.target.checked; setOn(v); start(() => setArrivalSound(v)); }} />
        Tocar um som quando o paciente chegar
      </label>
      <button type="button" className="btn-ghost" onClick={() => chime()}>Ouvir</button>
    </div>
  );
}
