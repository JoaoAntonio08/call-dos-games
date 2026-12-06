"use client";

import { useState } from "react";
import type { Room } from "livekit-client";
import { useWhisperHold } from "@/lib/whisper";

/** Segure para falar só com essa pessoa (solta e volta a falar com todo mundo). */
export function WhisperButton({ room, target, name, className = "" }: { room: Room | null; target: string; name: string; className?: string }) {
  const hold = useWhisperHold(room, target);
  const [on, setOn] = useState(false);
  return (
    <button
      type="button"
      {...hold}
      onPointerDown={(e) => {
        setOn(true);
        hold.onPointerDown(e);
      }}
      onPointerUp={() => {
        setOn(false);
        hold.onPointerUp();
      }}
      onPointerCancel={() => {
        setOn(false);
        hold.onPointerCancel();
      }}
      onLostPointerCapture={() => {
        setOn(false);
        hold.onLostPointerCapture();
      }}
      title={`Segure para falar só com ${name}`}
      aria-label={`Segure para sussurrar para ${name}`}
      aria-pressed={on}
      className={`touch-none select-none rounded-full px-2 py-1 text-[12px] font-semibold transition-colors ${
        on ? "bg-ember text-white" : "bg-black/55 text-white/85 hover:bg-black/75"
      } ${className}`}
    >
      🤫{on ? ` Só ${name} ouve` : ""}
    </button>
  );
}
