"use client";

/*
 * Sussurro: segurando o botão no card de alguém, só essa pessoa ouve você.
 * Enquanto segura, o servidor de voz deixa só ela receber o seu microfone (os outros continuam recebendo
 * sua câmera e tela); ao soltar, o microfone volta como estava e todo mundo volta a te ouvir.
 * A pessoa recebe um aviso "sussurrando só para você". Quem foi mutado por um admin não sussurra.
 * As travas (fila, sessão por número, mute que falha) ficam em whisper-core.ts, com testes.
 */

import { useCallback, useEffect, useRef } from "react";
import type { Room } from "livekit-client";
import { startWhisper, type WhisperRoom } from "./whisper-core";

export { WHISPER_TOPIC } from "./whisper-core";

/** Botão de segurar para sussurrar: devolve os eventos para pôr no botão. */
export function useWhisperHold(room: Room | null, target: string) {
  const stop = useRef<(() => Promise<void>) | null>(null);
  const end = useCallback(() => {
    const s = stop.current;
    stop.current = null;
    void s?.();
  }, []);
  const begin = useCallback(
    (e: React.PointerEvent) => {
      if (!room || stop.current) return;
      e.preventDefault();
      (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
      stop.current = startWhisper(room as unknown as WhisperRoom, target);
    },
    [room, target],
  );
  // saiu da tela no meio do sussurro: devolve o microfone para todos
  useEffect(() => end, [end]);
  return { onPointerDown: begin, onPointerUp: end, onPointerCancel: end, onLostPointerCapture: end, onContextMenu: (e: React.MouseEvent) => e.preventDefault() };
}
