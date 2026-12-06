"use client";

/*
 * Sussurro: segurando o botão no card de alguém, só essa pessoa ouve você.
 * Enquanto segura, o servidor de voz deixa só ela receber o seu microfone (os outros continuam recebendo
 * sua câmera e tela); ao soltar, o microfone volta como estava e todo mundo volta a te ouvir.
 * A pessoa recebe um aviso "sussurrando só para você". Quem foi mutado por um admin não sussurra.
 */

import { useCallback, useEffect, useRef } from "react";
import { Track, type Room } from "livekit-client";

export const WHISPER_TOPIC = "sussurro";
const enc = new TextEncoder();
const wait = (ms: number) => new Promise((r) => window.setTimeout(r, ms));

/** Começa a sussurrar para `target`. Devolve a função que para (e devolve tudo como estava). */
export async function startWhisper(room: Room, target: string): Promise<() => Promise<void>> {
  const lp = room.localParticipant;
  const wasOn = lp.isMicrophoneEnabled;
  const notMic = () => [...lp.trackPublications.values()].filter((p) => p.source !== Track.Source.Microphone).map((p) => p.trackSid);
  const others = [...room.remoteParticipants.keys()].filter((id) => id !== target);
  // primeiro fecha o microfone para os outros, só depois liga: a primeira sílaba não vaza
  lp.setTrackSubscriptionPermissions(false, [
    { participantIdentity: target, allowAll: true },
    ...others.map((id) => ({ participantIdentity: id, allowAll: false, allowedTrackSids: notMic() })),
  ]);
  // o aviso vai antes de ligar o microfone (que pode demorar pedindo permissão)
  void lp.publishData(enc.encode(JSON.stringify({ on: true })), { reliable: true, topic: WHISPER_TOPIC, destinationIdentities: [target] }).catch(() => {});
  await wait(150);
  if (!wasOn) await lp.setMicrophoneEnabled(true).catch(() => {});

  let done = false;
  return async () => {
    if (done) return;
    done = true;
    if (!wasOn) await lp.setMicrophoneEnabled(false).catch(() => {});
    await wait(120);
    lp.setTrackSubscriptionPermissions(true);
    void lp.publishData(enc.encode(JSON.stringify({ on: false })), { reliable: true, topic: WHISPER_TOPIC, destinationIdentities: [target] }).catch(() => {});
  };
}

/** Botão de segurar para sussurrar: devolve os eventos para pôr no botão. */
export function useWhisperHold(room: Room | null, target: string) {
  const stop = useRef<Promise<() => Promise<void>> | null>(null);
  const end = useCallback(() => {
    const s = stop.current;
    stop.current = null;
    void s?.then((f) => f());
  }, []);
  const begin = useCallback(
    (e: React.PointerEvent) => {
      if (!room || stop.current) return;
      e.preventDefault();
      (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
      stop.current = startWhisper(room, target);
    },
    [room, target],
  );
  // saiu da tela no meio do sussurro: devolve o microfone para todos
  useEffect(() => end, [end]);
  return { onPointerDown: begin, onPointerUp: end, onPointerCancel: end, onLostPointerCapture: end, onContextMenu: (e: React.MouseEvent) => e.preventDefault() };
}
