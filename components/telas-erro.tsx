"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { LogoMark } from "@/components/app/intro";

/*
 * Telas de erro do site: 404, falha inesperada e o easter egg do 418 (o bule de chá da RFC 2324).
 * Mesma moldura para todas: número grande e apagado no fundo, arte no meio, texto curto e dois caminhos.
 */

const CSS = `
@keyframes erro-flutua { 0%,100% { transform: translateY(0) rotate(-6deg) } 50% { transform: translateY(-10px) rotate(-2deg) } }
@keyframes erro-sombra { 0%,100% { transform: scaleX(1); opacity: .35 } 50% { transform: scaleX(.8); opacity: .2 } }
@keyframes erro-vapor { 0% { transform: translateY(6px) scaleX(.9); opacity: 0 } 30% { opacity: .55 } 100% { transform: translateY(-26px) scaleX(1.15); opacity: 0 } }
@keyframes erro-entra { from { opacity: 0; transform: translateY(8px) } to { opacity: 1; transform: none } }
.erro-flutua { animation: erro-flutua 4.5s ease-in-out infinite; transform-origin: 50% 60% }
.erro-sombra { animation: erro-sombra 4.5s ease-in-out infinite; transform-origin: center }
.erro-vapor { animation: erro-vapor 2.6s ease-out infinite }
.erro-entra { animation: erro-entra .5s cubic-bezier(.2,.8,.2,1) both }
.bule-corpo { transition: transform .9s cubic-bezier(.45,0,.2,1); transform-origin: 150px 150px }
.bule-servindo .bule-corpo { transform: rotate(-24deg) }
.bule-jato { stroke-dasharray: 90; stroke-dashoffset: 90; transition: stroke-dashoffset .45s ease .55s, opacity .2s ease .5s; opacity: 0 }
.bule-servindo .bule-jato { stroke-dashoffset: 0; opacity: 1 }
.bule-cha { transition: transform 1.6s ease .9s; transform-origin: 50% 100%; transform: scaleY(0) }
.bule-servindo .bule-cha, .bule-cheio .bule-cha { transform: scaleY(1) }
@media (prefers-reduced-motion: reduce) {
  .erro-flutua, .erro-sombra, .erro-vapor, .erro-entra { animation: none }
  .bule-corpo, .bule-jato, .bule-cha { transition: none }
}
`;

export function ErrorShell({ code, title, text, art, children }: { code: string; title: string; text: React.ReactNode; art: React.ReactNode; children: React.ReactNode }) {
  return (
    <main className="relative flex min-h-svh flex-1 items-center justify-center overflow-hidden bg-cocoa-0 px-6 py-16 text-oat">
      <style>{CSS}</style>
      {/* luz suave atrás de tudo e o número gigante, quase sumido */}
      <div className="pointer-events-none absolute left-1/2 top-1/2 size-[640px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-ember/10 blur-[120px]" />
      <p aria-hidden className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-[62%] select-none font-display text-[clamp(160px,34vw,380px)] font-bold leading-none tracking-tight text-oat/[0.035]">
        {code}
      </p>
      <div className="erro-entra relative flex max-w-md flex-col items-center text-center">
        {art}
        <p className="mt-8 text-[12.5px] font-semibold uppercase tracking-[0.18em] text-ember-2">Erro {code}</p>
        <h1 className="mt-2 font-display text-[clamp(28px,5vw,38px)] font-semibold leading-tight">{title}</h1>
        <div className="mt-3 text-[15.5px] leading-relaxed text-oat/65">{text}</div>
        <div className="mt-7 flex flex-wrap items-center justify-center gap-2">{children}</div>
      </div>
    </main>
  );
}

export function PrimaryLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="press rounded-[12px] bg-ember px-5 py-2.5 text-[14.5px] font-semibold text-white">
      {children}
    </Link>
  );
}

export function GhostLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="press rounded-[12px] px-4 py-2.5 text-[14.5px] font-semibold text-oat/70 hover:bg-cocoa-3 hover:text-oat">
      {children}
    </Link>
  );
}

/** O balão da logo flutuando sozinho, sem ninguém na sala. */
export function LostBubble() {
  return (
    <div className="relative h-36 w-40">
      <div className="erro-flutua absolute inset-x-4 top-0">
        <LogoMark tint="#5865f2" className="h-28 w-full drop-shadow-[0_18px_30px_rgba(0,0,0,.45)]" />
      </div>
      <div className="erro-sombra absolute bottom-0 left-1/2 h-2.5 w-20 -translate-x-1/2 rounded-full bg-black" />
    </div>
  );
}

/** Para quem manja: o 404 deixa uma pista no console. */
export function TeapotHint() {
  useEffect(() => {
    console.info("%c☕ Procurando café? Este servidor é um bule. Tente /cafe (HTTP 418).", "color:#f0b232");
  }, []);
  return null;
}

/** O bule de chá (desenho próprio). Clicar em "Servir um chá" inclina o bule e enche a xícara. */
export function Teapot() {
  const [state, setState] = useState<"parado" | "servindo" | "cheio">("parado");
  const [cups, setCups] = useState(0);
  const pour = () => {
    if (state === "servindo") return;
    setState("servindo");
    window.setTimeout(() => {
      setState("cheio");
      setCups((n) => n + 1);
    }, 2600);
  };
  return (
    <div className="flex flex-col items-center">
      <svg viewBox="0 0 300 220" className={`h-48 w-64 ${state === "servindo" ? "bule-servindo" : state === "cheio" ? "bule-cheio" : ""}`} role="img" aria-label="Um bule de chá ao lado de uma xícara">
        {/* vapor */}
        {state !== "servindo" &&
          [0, 1, 2].map((i) => (
            <path key={i} className="erro-vapor" style={{ animationDelay: `${i * 0.8}s` }} d={`M${168 + i * 14} 62c-6-8 6-12 0-20`} stroke="#f2f3f5" strokeOpacity=".5" strokeWidth="3" strokeLinecap="round" fill="none" />
          ))}
        {/* xícara */}
        <g>
          <ellipse cx="62" cy="196" rx="44" ry="7" fill="#000" opacity=".3" />
          <path d="M28 150h68l-6 36a10 10 0 0 1-10 8H44a10 10 0 0 1-10-8z" fill="#f2f3f5" />
          <clipPath id="bule-xicara">
            <path d="M31 152h62l-5.5 33a8 8 0 0 1-8 7H44.5a8 8 0 0 1-8-7z" />
          </clipPath>
          <rect className="bule-cha" x="28" y="158" width="68" height="40" fill="#b86b2d" clipPath="url(#bule-xicara)" />
          <path d="M96 160c14 0 14 22 0 22" stroke="#f2f3f5" strokeWidth="6" fill="none" strokeLinecap="round" />
          <ellipse cx="62" cy="150" rx="34" ry="5" fill="#dcdde1" />
        </g>
        {/* jato de chá */}
        <path className="bule-jato" d="M98 112c-18 6-30 22-36 42" stroke="#b86b2d" strokeWidth="5" fill="none" strokeLinecap="round" />
        {/* bule */}
        <g className="bule-corpo">
          <path d="M120 118c-14-2-22-16-30-26l-6-2c4 18 14 40 38 44z" fill="#4752c4" />
          <path d="M236 110c26-6 34 34 6 46" stroke="#4752c4" strokeWidth="11" fill="none" strokeLinecap="round" />
          <path d="M116 120c0-30 30-50 64-50s64 20 64 50c0 30-22 52-64 52s-64-22-64-52z" fill="#5865f2" />
          <path d="M132 112c6-18 26-30 48-30" stroke="#fff" strokeOpacity=".25" strokeWidth="8" fill="none" strokeLinecap="round" />
          <ellipse cx="180" cy="72" rx="40" ry="9" fill="#4752c4" />
          <path d="M152 70c0-12 12-20 28-20s28 8 28 20" fill="#5865f2" />
          <circle cx="180" cy="46" r="7" fill="#f0b232" />
          <rect x="128" y="166" width="104" height="10" rx="5" fill="#3c45a5" />
        </g>
      </svg>
      <button type="button" onClick={pour} disabled={state === "servindo"} className="press mt-1 rounded-full bg-cocoa-3 px-4 py-1.5 text-[13px] font-semibold text-oat/75 hover:bg-cocoa-4 disabled:opacity-60">
        {state === "servindo" ? "Servindo…" : cups ? `Mais um chá (${cups} servido${cups > 1 ? "s" : ""})` : "Servir um chá"}
      </button>
    </div>
  );
}
