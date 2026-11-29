"use client";

// A "foto" da call na página inicial, animada em loop: quem fala troca, alguém compartilha a tela,
// um som do soundboard toca e o chat da call anda. Tudo desenhado aqui, sem vídeo para baixar.
// Quem pediu menos movimento no sistema vê a cena parada.
import { useEffect, useState } from "react";
import { Mic, MicOff, MonitorUp, Music2 } from "lucide-react";
import { prefersReducedMotion } from "@/lib/aparencia";

const PEOPLE = [
  ["Ana", "#5865f2"],
  ["Beto", "#23a55a"],
  ["Caio", "#f0b232"],
  ["Duda", "#eb459e"],
] as const;

const STEPS = 8;
const SPEAKER = [0, 0, 1, 1, 2, 3, 0, 1];
const CHAT = [
  { at: 2, who: "Caio", text: "bora mais uma?" },
  { at: 5, who: "Ana", text: "só se for a última" },
];

export function CallLoop() {
  const [t, setT] = useState(0);
  useEffect(() => {
    if (prefersReducedMotion()) return;
    const id = window.setInterval(() => setT((v) => (v + 1) % STEPS), 1100);
    return () => window.clearInterval(id);
  }, []);
  const sharing = t >= 3 && t <= 6;
  const quack = t === 4;
  return (
    <figure aria-hidden className="relative mx-auto w-full max-w-[440px] self-center rotate-[2.5deg] rounded-[22px] bg-oat p-3 pb-12 text-cocoa-0 transition-transform duration-500 hover:rotate-[0.5deg]">
      <div className="rounded-[14px] bg-cocoa-2 p-3 text-oat">
        <div className="flex items-center gap-2 text-[12.5px] font-semibold text-oat/70">
          <span className="live-dot !bg-moss" /> Sala de estar · 4 pessoas
          {sharing && <span className="ml-auto rounded-full bg-rust px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-oat">ao vivo</span>}
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2">
          {PEOPLE.map(([n, c], i) => {
            const speaking = SPEAKER[t] === i;
            const screen = sharing && i === 3;
            return (
              <div
                key={n}
                className="relative grid aspect-video place-items-center overflow-hidden rounded-[12px] transition-shadow duration-300"
                style={{ background: `color-mix(in srgb, ${c} 22%, #27282c)`, boxShadow: speaking ? "0 0 0 3px #23a55a" : "0 0 0 0 transparent" }}
              >
                {screen ? (
                  <div className="absolute inset-0 bg-[#1b2233]">
                    <div className="absolute inset-x-0 bottom-0 h-1/3 bg-[#2d3b22]" />
                    <div className="absolute bottom-[30%] left-[18%] h-[38%] w-[10%] rounded-t-full bg-[#3a4d2a]" />
                    <div className="absolute bottom-[30%] left-[58%] h-[52%] w-[14%] rounded-t-full bg-[#33452a]" />
                    <div className="absolute right-[14%] top-[16%] size-[14%] rounded-full bg-[#f6d9c6]/80" />
                    <span className="absolute right-1.5 top-1.5 rounded-full bg-cocoa-0/75 px-1.5 py-0.5 text-[9.5px] font-semibold">1080p · 60</span>
                  </div>
                ) : (
                  <span className="grid size-12 place-items-center rounded-full font-display text-[20px] text-oat" style={{ background: `color-mix(in srgb, ${c} 75%, #18191c)` }}>
                    {n[0]}
                  </span>
                )}
                <span className="absolute bottom-1.5 left-1.5 flex items-center gap-1 rounded-full bg-cocoa-0/75 px-2 py-0.5 text-[10.5px] font-semibold">
                  {i === 1 && !speaking ? <MicOff className="size-3 text-rust" /> : <Mic className={`size-3 ${speaking ? "text-moss" : "text-oat/60"}`} />}
                  {screen ? `Tela da ${n}` : n}
                </span>
              </div>
            );
          })}
        </div>
        <div className="mt-2 h-[44px] space-y-1 overflow-hidden text-[11px]">
          {CHAT.filter((m) => t >= m.at).map((m) => (
            <p key={m.text} className="loop-in truncate">
              <b className="text-oat">{m.who}</b> <span className="text-oat/65">{m.text}</span>
            </p>
          ))}
        </div>
        <div className="mt-1 flex items-center justify-center gap-1.5">
          <span className={`grid size-8 place-items-center rounded-[10px] transition-colors ${sharing ? "bg-moss text-oat" : "bg-cocoa-4"}`}>
            <MonitorUp className="size-4" />
          </span>
          <span className="grid size-8 place-items-center rounded-[10px] bg-oat text-cocoa-0">
            <Music2 className="size-4" />
          </span>
          <span className="rounded-[10px] bg-cocoa-4 px-2.5 py-1.5 text-[11px] font-semibold">bruh</span>
          <span className={`rounded-[10px] px-2.5 py-1.5 text-[11px] font-semibold transition-all duration-200 ${quack ? "scale-110 bg-ember text-oat" : "bg-cocoa-4"}`}>quack</span>
        </div>
      </div>
      <figcaption className="absolute inset-x-0 bottom-3 text-center font-display-wonk text-[19px] text-cocoa-2">sexta, 23h, ninguém dorme</figcaption>
    </figure>
  );
}
