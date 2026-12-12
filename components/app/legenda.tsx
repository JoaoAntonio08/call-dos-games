"use client";

/* Legenda ao vivo na call (desligada por padrão).
   Quem liga pede legenda para a sala; o navegador de cada pessoa que fala transcreve a própria voz
   (reconhecimento de fala do navegador, em pt-BR) e manda o texto pela call. Ninguém grava áudio.
   A própria voz só vira legenda com adesão explícita (desligada por padrão, em Configurações > Voz),
   e nada é transcrito durante um sussurro (ele é só para uma pessoa). */

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { whispering } from "@/lib/whisper-core";
import { RoomEvent, type Room, type RemoteParticipant } from "livekit-client";
import { useStore } from "@/lib/store";
import { Section, Toggle } from "./bits";

const TOPIC = "legenda";
const ON_KEY = "cdg:legenda";
const SHARE_KEY = "cdg:legenda-minha-voz";
const WANT_EVERY = 20_000;
const WANT_TTL = 50_000;

/* ---------------- preferências (fora do React, para o "Mais" e a configuração lerem igual) */

const subs = new Set<() => void>();
const read = (k: string, fallback: boolean) => {
  try {
    const v = localStorage.getItem(k);
    return v === null ? fallback : v === "1";
  } catch {
    return fallback;
  }
};
const write = (k: string, v: boolean) => {
  try {
    localStorage.setItem(k, v ? "1" : "0");
  } catch {
    /* sem armazenamento */
  }
  subs.forEach((f) => f());
};
const subscribe = (f: () => void) => {
  subs.add(f);
  return () => subs.delete(f);
};

export const useCaptionsOn = () => useSyncExternalStore(subscribe, () => read(ON_KEY, false), () => false);
export const setCaptionsOn = (v: boolean) => write(ON_KEY, v);
const useShareMine = () => useSyncExternalStore(subscribe, () => read(SHARE_KEY, false), () => false);

/* ---------------- reconhecimento de fala do navegador */

type Rec = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
};
const RecCtor = (): (new () => Rec) | undefined => {
  if (typeof window === "undefined") return undefined;
  const w = window as unknown as { SpeechRecognition?: new () => Rec; webkitSpeechRecognition?: new () => Rec };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
};
export const captionsSupported = () => !!RecCtor();

type Line = { who: string; text: string; final: boolean; at: number };

/** Mora no palco da call: pede, produz e mostra a legenda. */
export function CallCaptions({ room, myId, micOn }: { room: Room | null; myId: string; micOn: boolean }) {
  const on = useCaptionsOn();
  const share = useShareMine();
  const users = useStore((s) => s.users);
  const [lines, setLines] = useState<Record<string, Line>>({});
  const [wantedAt, setWantedAt] = useState(0);
  const [now, setNow] = useState(0);
  const [failed, setFailed] = useState(false);
  // linhas só entram com a legenda ligada; desligou, o que estava na tela some
  const onRef = useRef(on);
  useEffect(() => {
    onRef.current = on;
    if (!on) {
      const t = window.setTimeout(() => setLines({}), 0);
      return () => window.clearTimeout(t);
    }
  }, [on]);

  const show = (who: string, text: string, final: boolean) => setLines((l) => ({ ...l, [who]: { who, text, final, at: Date.now() } }));

  // ouvir: pedidos de legenda e falas dos outros
  useEffect(() => {
    if (!room) return;
    const dec = new TextDecoder();
    const onData = (payload: Uint8Array, p?: RemoteParticipant, _k?: unknown, topic?: string) => {
      if (topic !== TOPIC || !p) return;
      try {
        const m = JSON.parse(dec.decode(payload)) as { t: string; text?: string; final?: boolean };
        if (m.t === "want") setWantedAt(Date.now());
        else if (m.t === "line" && typeof m.text === "string" && onRef.current) show(p.identity, m.text.slice(0, 300), !!m.final);
      } catch {
        /* mensagem estranha: ignora */
      }
    };
    room.on(RoomEvent.DataReceived, onData);
    return () => {
      room.off(RoomEvent.DataReceived, onData);
    };
  }, [room]);

  // pedir: enquanto a legenda está ligada, avisa a sala de tempos em tempos
  useEffect(() => {
    if (!room || !on) return;
    const enc = new TextEncoder();
    const ask = () => {
      setWantedAt(Date.now());
      void room.localParticipant.publishData(enc.encode('{"t":"want"}'), { reliable: true, topic: TOPIC }).catch(() => {});
    };
    ask();
    const t = window.setInterval(ask, WANT_EVERY);
    // quem entra depois também precisa saber
    room.on(RoomEvent.ParticipantConnected, ask);
    return () => {
      window.clearInterval(t);
      room.off(RoomEvent.ParticipantConnected, ask);
    };
  }, [room, on]);

  // relógio para apagar linhas velhas e para saber se ainda tem alguém pedindo
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);

  // produzir: transcreve a própria voz só quando alguém pediu, o microfone está ligado e a pessoa deixa
  const wanted = now - wantedAt < WANT_TTL;
  const produce = !!room && share && micOn && wanted && !failed;
  useEffect(() => {
    const Ctor = RecCtor();
    if (!produce || !Ctor || !room) return;
    const enc = new TextEncoder();
    const rec = new Ctor();
    rec.lang = "pt-BR";
    rec.continuous = true;
    rec.interimResults = true;
    let alive = true;
    let paused = false;
    let lastSend = 0;
    const send = (text: string, final: boolean) => {
      // sussurro é só para uma pessoa: não vira legenda para a sala
      if (whispering()) return;
      const t = Date.now();
      if (!final && t - lastSend < 350) return;
      lastSend = t;
      if (onRef.current) show(myId, text, final);
      void room.localParticipant.publishData(enc.encode(JSON.stringify({ t: "line", text: text.slice(0, 300), final })), { reliable: true, topic: TOPIC }).catch(() => {});
    };
    rec.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        const text = r[0]?.transcript?.trim();
        if (text) send(text, r.isFinal);
      }
    };
    rec.onerror = (e) => {
      // sem permissão ou sem o serviço de fala: para de tentar nesta call
      if (e.error === "not-allowed" || e.error === "service-not-allowed" || e.error === "network" || e.error === "language-not-supported") {
        setFailed(true);
        alive = false;
      }
    };
    rec.onend = () => {
      if (alive && !paused) {
        try {
          rec.start();
        } catch {
          /* já começou */
        }
      }
    };
    try {
      rec.start();
    } catch {
      /* navegador recusou */
    }
    // durante um sussurro o reconhecimento para de ouvir de vez; volta quando o sussurro acaba
    const guard = window.setInterval(() => {
      const w = whispering();
      if (w && !paused) {
        paused = true;
        try {
          rec.abort();
        } catch {
          /* já parou */
        }
      } else if (!w && paused && alive) {
        paused = false;
        try {
          rec.start();
        } catch {
          /* já começou */
        }
      }
    }, 250);
    return () => {
      window.clearInterval(guard);
      alive = false;
      rec.onend = null;
      try {
        rec.abort();
      } catch {
        /* já parou */
      }
    };
  }, [produce, room, myId]);

  if (!on) return null;
  const visible = Object.values(lines)
    .filter((l) => now - l.at < (l.final ? 6000 : 4000))
    .sort((a, b) => a.at - b.at)
    .slice(-3);
  if (!visible.length) return null;
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-[84px] z-20 flex flex-col items-center gap-1 px-3" aria-live="polite" aria-label="Legenda">
      {visible.map((l) => (
        <p key={l.who} className="max-w-[min(720px,100%)] rounded-[10px] bg-cocoa-0/85 px-3 py-1.5 text-center text-[15px] leading-snug text-oat shadow-lg">
          <span className="font-semibold text-oat/60">{users[l.who]?.display_name ?? "Alguém"}: </span>
          {l.text}
        </p>
      ))}
    </div>
  );
}

/** Na aba de voz: deixar (ou não) a própria fala virar legenda para quem pediu. */
export function CaptionSettings() {
  const share = useShareMine();
  return (
    <Section title="Legenda ao vivo" hint="Ver a legenda liga e desliga pelo botão Mais, dentro da call. Sua fala só vira legenda se você ligar aqui: aí o seu navegador transcreve enquanto alguém da call estiver com a legenda ligada, nunca durante um sussurro.">
      <div className="flex items-center justify-between gap-3 py-1.5">
        <span className="text-[14.5px]">Deixar minha fala virar legenda</span>
        <Toggle checked={share} onChange={(v) => write(SHARE_KEY, v)} label="Deixar minha fala virar legenda" />
      </div>
    </Section>
  );
}
