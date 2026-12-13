"use client";

import { useId } from "react";
import { DECOS } from "@/lib/badges";

/*
 * Molduras da foto (enfeite "deco"), no estilo das decorações de avatar do Nitro.
 * O SVG é 40% maior que a foto e fica centrado nela: a foto ocupa o círculo de raio 50 no centro (70,70).
 * Toda moldura parte do mesmo aro grosso, colado na foto, com sombra por dentro e um reflexo em cima;
 * o enfeite de cada uma vem por cima. Em foto pequena (lista de membros, chat) os detalhes miúdos somem.
 * Só desenha ids conhecidos (DECOS); o servidor já não deixa salvar outro.
 */
export function AvatarDeco({ id, size }: { id?: string; size: number }) {
  const uid = useId().replace(/:/g, "");
  if (!id || !(id in DECOS)) return null;
  const box = size * 1.4;
  const small = size < 48;
  return (
    <svg
      viewBox="0 0 140 140"
      width={box}
      height={box}
      className={`deco deco-${id} pointer-events-none absolute`}
      style={{ left: (size - box) / 2, top: (size - box) / 2 }}
      aria-hidden
    >
      {id === "live" && <Live uid={uid} small={small} />}
      {id === "coroa" && <Coroa uid={uid} />}
      {id === "lua" && <Lua uid={uid} small={small} />}
      {id === "notas" && <Notas uid={uid} small={small} />}
      {id === "orbita" && <Orbita uid={uid} />}
      {id === "louros" && <Louros uid={uid} small={small} />}
    </svg>
  );
}

/** Aro base: faixa com degradê, sombra fininha por dentro e reflexo no alto à esquerda. */
function Frame({ uid, stops, width = 8 }: { uid: string; stops: string[]; width?: number }) {
  const r = 50 + width / 2;
  return (
    <>
      <defs>
        <linearGradient id={`fr${uid}`} x1="0.15" y1="0" x2="0.85" y2="1">
          {stops.map((c, i) => (
            <stop key={i} offset={i / (stops.length - 1)} stopColor={c} />
          ))}
        </linearGradient>
      </defs>
      <circle cx="70" cy="70" r={r} fill="none" stroke={`url(#fr${uid})`} strokeWidth={width} />
      <circle cx="70" cy="70" r="50.6" fill="none" stroke="#000" strokeOpacity=".45" strokeWidth="1.4" />
      <circle cx="70" cy="70" r={r + width / 2 - 0.6} fill="none" stroke="#000" strokeOpacity=".35" strokeWidth="1.2" />
      <path d={arc(r, 200, 265)} fill="none" stroke="#fff" strokeOpacity=".55" strokeWidth={Math.max(1.5, width / 3.2)} strokeLinecap="round" />
    </>
  );
}

function arc(r: number, from: number, to: number) {
  const p = (a: number) => [70 + r * Math.cos((a * Math.PI) / 180), 70 + r * Math.sin((a * Math.PI) / 180)].map((v) => v.toFixed(2)).join(" ");
  return `M ${p(from)} A ${r} ${r} 0 0 1 ${p(to)}`;
}

function Live({ uid, small }: { uid: string; small: boolean }) {
  return (
    <>
      <circle cx="70" cy="70" r="62" fill="none" stroke="#ff4d5e" strokeWidth="3" className="deco-blink" opacity=".5" />
      <Frame uid={uid} stops={["#ff8a5c", "#ff3b4f", "#c3122a"]} />
      {small ? (
        <circle cx="70" cy="124" r="7" fill="#ff3b4f" stroke="#1e1f22" strokeWidth="3" />
      ) : (
        <>
          <rect x="42" y="112" width="56" height="20" rx="10" fill="#ff3b4f" stroke="#1e1f22" strokeWidth="3" />
          <circle cx="53" cy="122" r="3" fill="#fff" className="deco-blink" />
          <text x="76" y="126.5" textAnchor="middle" fontSize="11.5" fontWeight="800" fill="#fff" fontFamily="system-ui, sans-serif" letterSpacing=".4">
            AO VIVO
          </text>
        </>
      )}
    </>
  );
}

function Coroa({ uid }: { uid: string }) {
  return (
    <>
      <Frame uid={uid} stops={["#fff2b3", "#f5c443", "#b9801a", "#f5c443"]} />
      <g transform="rotate(24 100 28)">
        <path d="M80 40 L84 16 L95 29 L102 9 L109 29 L120 16 L124 40 Z" fill={`url(#fr${uid})`} stroke="#6b470c" strokeWidth="2.4" strokeLinejoin="round" />
        <rect x="79" y="38" width="46" height="8" rx="3.5" fill="#d79b25" stroke="#6b470c" strokeWidth="2.4" />
        <circle cx="102" cy="27" r="3.6" fill="#ff4d7a" stroke="#6b470c" strokeWidth="1" />
        <circle cx="90" cy="32" r="2.4" fill="#5ad1ff" />
        <circle cx="114" cy="32" r="2.4" fill="#5ad1ff" />
      </g>
      <path className="deco-twinkle" d="M22 108 l2.2 5.6 5.6 2.2 -5.6 2.2 -2.2 5.6 -2.2 -5.6 -5.6 -2.2 5.6 -2.2z" fill="#fff2b3" />
    </>
  );
}

function Lua({ uid, small }: { uid: string; small: boolean }) {
  return (
    <>
      <defs>
        <radialGradient id={`lg${uid}`} cx=".5" cy=".5" r=".5">
          <stop offset=".8" stopColor="#9fb7ff" stopOpacity="0" />
          <stop offset=".9" stopColor="#9fb7ff" stopOpacity=".5" />
          <stop offset="1" stopColor="#9fb7ff" stopOpacity="0" />
        </radialGradient>
        <mask id={`lm${uid}`}>
          <rect width="140" height="140" fill="#fff" />
          <circle cx="37" cy="21" r="15" fill="#000" />
        </mask>
      </defs>
      <circle cx="70" cy="70" r="68" fill={`url(#lg${uid})`} />
      <Frame uid={uid} stops={["#eef2ff", "#9fb2ee", "#4a5a9c", "#c9d6ff"]} width={7} />
      <circle cx="27" cy="29" r="18" fill="#fdf3c4" stroke="#b8a76a" strokeWidth="1.2" mask={`url(#lm${uid})`} />
      {!small && (
        <g fill="#fdf3c4">
          <path className="deco-twinkle" d="M114 24 l1.8 4.8 4.8 1.8 -4.8 1.8 -1.8 4.8 -1.8 -4.8 -4.8 -1.8 4.8 -1.8z" />
          <path className="deco-twinkle d2" d="M126 76 l1.3 3.5 3.5 1.3 -3.5 1.3 -1.3 3.5 -1.3 -3.5 -3.5 -1.3 3.5 -1.3z" />
          <path className="deco-twinkle d3" d="M18 110 l1.5 4 4 1.5 -4 1.5 -1.5 4 -1.5 -4 -4 -1.5 4 -1.5z" />
        </g>
      )}
    </>
  );
}

function Notas({ uid, small }: { uid: string; small: boolean }) {
  return (
    <>
      <Frame uid={uid} stops={["#ffa3e6", "#ff5fcf", "#7b6cff", "#5a4bff"]} />
      <g fill="#fff" stroke="#7b2fd0" strokeWidth="2.4" paintOrder="stroke" fontFamily="system-ui, sans-serif" fontWeight="800">
        <text x="108" y="26" fontSize={small ? 26 : 22} textAnchor="middle" className="deco-twinkle">
          ♪
        </text>
        {!small && (
          <>
            <text x="132" y="96" fontSize="19" textAnchor="middle" className="deco-twinkle d2">
              ♫
            </text>
            <text x="18" y="122" fontSize="18" textAnchor="middle" className="deco-twinkle d3">
              ♬
            </text>
          </>
        )}
      </g>
    </>
  );
}

/** Coroa de louros dourada: dois ramos subindo pelos lados e uma fita embaixo (100 partidas vencidas). */
function Louros({ uid, small }: { uid: string; small: boolean }) {
  const step = small ? 22 : 14;
  const leaves: { x: number; y: number; rot: number }[] = [];
  for (let a = 112; a <= 238; a += step) {
    for (const side of [1, -1]) {
      const deg = side === 1 ? a : 180 - a; // ramo esquerdo e o espelho dele
      const rad = (deg * Math.PI) / 180;
      leaves.push({ x: 70 + 60 * Math.cos(rad), y: 70 + 60 * Math.sin(rad), rot: deg + (side === 1 ? 90 + 28 : 90 - 28) });
    }
  }
  return (
    <>
      <Frame uid={uid} stops={["#fff2b3", "#e8b33a", "#9c6a12", "#e8b33a"]} width={6} />
      {leaves.map((l, i) => (
        <ellipse
          key={i}
          cx={l.x.toFixed(2)}
          cy={l.y.toFixed(2)}
          rx="4.2"
          ry="9"
          transform={`rotate(${l.rot.toFixed(1)} ${l.x.toFixed(2)} ${l.y.toFixed(2)})`}
          fill={`url(#fr${uid})`}
          stroke="#6b470c"
          strokeWidth="1.2"
        />
      ))}
      <path d="M58 127 L70 121 L82 127 L78 133 L70 129 L62 133 Z" fill="#d79b25" stroke="#6b470c" strokeWidth="1.6" strokeLinejoin="round" />
      {!small && <path className="deco-twinkle" d="M114 26 l1.8 4.6 4.6 1.8 -4.6 1.8 -1.8 4.6 -1.8 -4.6 -4.6 -1.8 4.6 -1.8z" fill="#fff2b3" />}
    </>
  );
}

function Orbita({ uid }: { uid: string }) {
  const path = "M 6 70 A 64 19 0 1 0 134 70 A 64 19 0 1 0 6 70";
  return (
    <>
      <Frame uid={uid} stops={["#b8f3ff", "#4fd1ff", "#1b6f9c", "#7cffb2"]} width={6} />
      <g transform="rotate(-22 70 70)">
        {/* só a metade da frente da órbita aparece por cima da foto */}
        <path d="M 6 70 A 64 19 0 0 0 134 70" fill="none" stroke="#7cffb2" strokeWidth="2.6" strokeLinecap="round" opacity=".95" />
        <circle r="5.5" fill="#7cffb2" stroke="#0d3b4a" strokeWidth="1.5">
          <animateMotion dur="6s" repeatCount="indefinite" path={path} />
        </circle>
      </g>
      <circle cx="118" cy="20" r="8" fill="#ffcf6b" stroke="#a7731c" strokeWidth="1.2" />
      <ellipse cx="118" cy="20" rx="14" ry="3.8" fill="none" stroke="#ffe7a8" strokeWidth="1.8" transform="rotate(-20 118 20)" />
    </>
  );
}
