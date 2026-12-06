"use client";

/*
 * "Você está mutado": com o microfone desligado na call, o app ouve o microfone aqui no aparelho (nada sai
 * para ninguém) e, se você falar de verdade, avisa. Sem isso o clássico é falar sozinho por dois minutos.
 * Só abre o microfone depois de 1,5 s mutado (quem muta e desmuta rápido nem chega a abrir).
 */

import { useEffect, useRef } from "react";
import { savedDevices } from "./use-call";
import { feedGate, newGate } from "./talk-gate";

const STEP_MS = 60;

/** Enquanto `active`, avisa (onTalk) quando você fala com o microfone desligado. */
export function useMutedTalk(active: boolean, onTalk: () => void) {
  const cb = useRef(onTalk);
  useEffect(() => {
    cb.current = onTalk;
  }, [onTalk]);

  useEffect(() => {
    if (!active || typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) return;
    let dead = false;
    let stream: MediaStream | null = null;
    let ctx: AudioContext | null = null;
    let tick = 0;
    const start = window.setTimeout(async () => {
      try {
        const id = savedDevices().audioinput?.id;
        stream = await navigator.mediaDevices.getUserMedia({
          audio: { ...(id ? { deviceId: { ideal: id } } : {}), echoCancellation: true, noiseSuppression: true, autoGainControl: false },
        });
        if (dead) return stream.getTracks().forEach((t) => t.stop());
        ctx = new AudioContext();
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 1024;
        ctx.createMediaStreamSource(stream).connect(analyser); // só mede, não toca em lugar nenhum
        const buf = new Float32Array(analyser.fftSize);
        const gate = newGate();
        tick = window.setInterval(() => {
          analyser.getFloatTimeDomainData(buf);
          let sum = 0;
          for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
          if (feedGate(gate, Math.sqrt(sum / buf.length), performance.now(), STEP_MS)) cb.current();
        }, STEP_MS);
      } catch {
        /* sem permissão ou sem microfone: sem aviso */
      }
    }, 1500);
    return () => {
      dead = true;
      window.clearTimeout(start);
      window.clearInterval(tick);
      stream?.getTracks().forEach((t) => t.stop());
      void ctx?.close().catch(() => {});
    };
  }, [active]);
}
