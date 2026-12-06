"use client";

import { useEffect, useRef, useState } from "react";
import { Mic, Square } from "lucide-react";
import { savedDevices } from "@/lib/use-call";

const MAX_MS = 30_000;

/**
 * "Testar microfone": você se ouve (com o mesmo filtro de ruído da call) e vê a barrinha de volume.
 * Tudo fica no seu aparelho; ninguém da call escuta. Para sozinho depois de 30 s.
 */
export function MicTest({ noiseSuppression = true, className = "" }: { noiseSuppression?: boolean; className?: string }) {
  const [on, setOn] = useState(false);
  const [err, setErr] = useState("");
  const bar = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!on) return;
    let dead = false;
    let stream: MediaStream | null = null;
    let ctx: AudioContext | null = null;
    let raf = 0;
    const meter = bar.current;
    const audio = new Audio();
    const stop = window.setTimeout(() => setOn(false), MAX_MS);
    (async () => {
      try {
        const saved = savedDevices();
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            ...(saved.audioinput ? { deviceId: { ideal: saved.audioinput.id } } : {}),
            echoCancellation: true,
            noiseSuppression,
            autoGainControl: true,
          },
        });
        if (dead) return stream.getTracks().forEach((t) => t.stop());
        // sai no mesmo fone/caixa que a call usa
        const sink = saved.audiooutput?.id;
        const withSink = audio as HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> };
        if (sink && withSink.setSinkId) await withSink.setSinkId(sink).catch(() => {});
        audio.srcObject = stream;
        await audio.play().catch(() => {});
        ctx = new AudioContext();
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 1024;
        ctx.createMediaStreamSource(stream).connect(analyser);
        const buf = new Float32Array(analyser.fftSize);
        const draw = () => {
          analyser.getFloatTimeDomainData(buf);
          let sum = 0;
          for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
          const level = Math.min(1, Math.sqrt(sum / buf.length) * 6);
          if (meter) meter.style.width = `${Math.round(level * 100)}%`;
          raf = requestAnimationFrame(draw);
        };
        draw();
      } catch {
        if (!dead) {
          setErr("Não deu para abrir o microfone. Confira a permissão e o aparelho escolhido.");
          setOn(false);
        }
      }
    })();
    return () => {
      dead = true;
      window.clearTimeout(stop);
      cancelAnimationFrame(raf);
      audio.pause();
      audio.srcObject = null;
      stream?.getTracks().forEach((t) => t.stop());
      void ctx?.close().catch(() => {});
      if (meter) meter.style.width = "0%";
    };
  }, [on, noiseSuppression]);

  return (
    <div className={className}>
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => {
            setErr("");
            setOn((x) => !x);
          }}
          className={`press inline-flex shrink-0 items-center gap-2 rounded-[10px] px-3 py-2 text-[13.5px] font-semibold ${on ? "bg-ember text-white" : "bg-white/10 hover:bg-white/15"}`}
        >
          {on ? <Square className="size-3.5" /> : <Mic className="size-3.5" />}
          {on ? "Parar o teste" : "Testar microfone"}
        </button>
        <span className="relative h-2 flex-1 overflow-hidden rounded-full bg-white/10" aria-hidden>
          <span ref={bar} className="absolute inset-y-0 left-0 w-0 rounded-full bg-moss transition-[width] duration-75" />
        </span>
      </div>
      <p className="mt-1.5 text-[12px] opacity-60">
        {err || (on ? "Fale algo: você está se ouvindo como a turma te ouve. Use fone para não dar microfonia." : "Você se ouve por até 30 s. Ninguém da call escuta.")}
      </p>
    </div>
  );
}
