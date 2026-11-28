"use client";

import { useId } from "react";
import { DECOS } from "@/lib/badges";

/*
 * Molduras da foto (enfeite "deco"), no estilo das decorações de avatar do Nitro.
 * O SVG é 40% maior que a foto e fica centrado nela: a foto ocupa o círculo de raio 50 no centro (70,70).
 * Só desenha ids conhecidos (DECOS); o servidor já não deixa salvar outro.
 */
export function AvatarDeco({ id, size }: { id?: string; size: number }) {
  const uid = useId().replace(/:/g, "");
  if (!id || !(id in DECOS)) return null;
  const box = size * 1.4;
  return (
    <svg
      viewBox="0 0 140 140"
      width={box}
      height={box}
      className={`deco deco-${id} pointer-events-none absolute`}
      style={{ left: (size - box) / 2, top: (size - box) / 2 }}
      aria-hidden
    >
      {id === "live" && <Live uid={uid} />}
      {id === "coroa" && <Coroa uid={uid} />}
      {id === "lua" && <Lua uid={uid} />}
      {id === "notas" && <Notas uid={uid} />}
      {id === "orbita" && <Orbita uid={uid} />}
    </svg>
  );
}

function Live({ uid }: { uid: string }) {
  return (
    <>
      <defs>
        <linearGradient id={`lv${uid}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ff4d5e" />
          <stop offset="1" stopColor="#ff9a3d" />
        </linearGradient>
      </defs>
      <circle cx="70" cy="70" r="54" fill="none" stroke={`url(#lv${uid})`} strokeWidth="4" />
      <g className="deco-spin">
        <circle cx="70" cy="70" r="61" fill="none" stroke="#ff4d5e" strokeWidth="2.5" strokeDasharray="6 10" strokeLinecap="round" opacity=".8" />
      </g>
      <rect x="44" y="112" width="52" height="18" rx="9" fill="#ff3b4f" stroke="#1e1f22" strokeWidth="3" />
      <circle cx="54" cy="121" r="3" fill="#fff" className="deco-blink" />
      <text x="76" y="125.5" textAnchor="middle" fontSize="11" fontWeight="800" fill="#fff" fontFamily="system-ui, sans-serif" letterSpacing=".5">
        AO VIVO
      </text>
    </>
  );
}

function Coroa({ uid }: { uid: string }) {
  return (
    <>
      <defs>
        <linearGradient id={`cr${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff2b3" />
          <stop offset=".45" stopColor="#f5c443" />
          <stop offset="1" stopColor="#b9801a" />
        </linearGradient>
      </defs>
      <circle cx="70" cy="70" r="54" fill="none" stroke={`url(#cr${uid})`} strokeWidth="4.5" />
      <circle cx="70" cy="70" r="58.5" fill="none" stroke="#f5c443" strokeWidth="1" opacity=".55" />
      <g transform="rotate(22 104 26)">
        <path d="M82 36 L86 14 L96 26 L104 8 L112 26 L122 14 L126 36 Z" fill={`url(#cr${uid})`} stroke="#7a5310" strokeWidth="2" strokeLinejoin="round" />
        <rect x="82" y="35" width="44" height="7" rx="3" fill="#d79b25" stroke="#7a5310" strokeWidth="2" />
        <circle cx="104" cy="25" r="3.2" fill="#ff4d7a" />
        <circle cx="91" cy="29" r="2.2" fill="#5ad1ff" />
        <circle cx="117" cy="29" r="2.2" fill="#5ad1ff" />
      </g>
      <path className="deco-twinkle" d="M24 104 l2 5 5 2 -5 2 -2 5 -2 -5 -5 -2 5 -2z" fill="#fff2b3" />
    </>
  );
}

function Lua({ uid }: { uid: string }) {
  return (
    <>
      <defs>
        <radialGradient id={`lg${uid}`} cx=".5" cy=".5" r=".5">
          <stop offset=".78" stopColor="#9fb7ff" stopOpacity="0" />
          <stop offset=".9" stopColor="#9fb7ff" stopOpacity=".45" />
          <stop offset="1" stopColor="#9fb7ff" stopOpacity="0" />
        </radialGradient>
        <mask id={`lm${uid}`}>
          <rect width="140" height="140" fill="#fff" />
          <circle cx="36" cy="22" r="15" fill="#000" />
        </mask>
      </defs>
      <circle cx="70" cy="70" r="66" fill={`url(#lg${uid})`} />
      <circle cx="70" cy="70" r="54" fill="none" stroke="#c9d6ff" strokeWidth="3" opacity=".9" />
      <circle cx="28" cy="30" r="17" fill="#fdf3c4" mask={`url(#lm${uid})`} />
      <g fill="#fdf3c4">
        <path className="deco-twinkle" d="M114 26 l1.6 4.4 4.4 1.6 -4.4 1.6 -1.6 4.4 -1.6 -4.4 -4.4 -1.6 4.4 -1.6z" />
        <path className="deco-twinkle d2" d="M124 72 l1.2 3.3 3.3 1.2 -3.3 1.2 -1.2 3.3 -1.2 -3.3 -3.3 -1.2 3.3 -1.2z" />
        <path className="deco-twinkle d3" d="M20 108 l1.4 3.8 3.8 1.4 -3.8 1.4 -1.4 3.8 -1.4 -3.8 -3.8 -1.4 3.8 -1.4z" />
        <circle className="deco-twinkle d2" cx="104" cy="118" r="1.8" />
      </g>
    </>
  );
}

function Notas({ uid }: { uid: string }) {
  return (
    <>
      <defs>
        <linearGradient id={`nt${uid}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ff6fd8" />
          <stop offset="1" stopColor="#7b6cff" />
        </linearGradient>
      </defs>
      <circle cx="70" cy="70" r="54" fill="none" stroke={`url(#nt${uid})`} strokeWidth="4" />
      <g className="deco-spin slow" fill={`url(#nt${uid})`} fontFamily="system-ui, sans-serif" fontWeight="700">
        <text x="70" y="14" fontSize="18" textAnchor="middle">♪</text>
        <text x="128" y="76" fontSize="20" textAnchor="middle">♫</text>
        <text x="70" y="137" fontSize="17" textAnchor="middle">♬</text>
        <text x="12" y="76" fontSize="19" textAnchor="middle">♩</text>
      </g>
    </>
  );
}

function Orbita({ uid }: { uid: string }) {
  const path = "M 8 70 A 62 20 0 1 0 132 70 A 62 20 0 1 0 8 70";
  return (
    <>
      <defs>
        <linearGradient id={`ob${uid}`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#4fd1ff" />
          <stop offset="1" stopColor="#7cffb2" />
        </linearGradient>
      </defs>
      <circle cx="70" cy="70" r="54" fill="none" stroke="#4fd1ff" strokeWidth="2.5" opacity=".75" />
      <g transform="rotate(-24 70 70)">
        <path d={path} fill="none" stroke={`url(#ob${uid})`} strokeWidth="2.5" opacity=".9" />
        <circle r="6" fill="#7cffb2" stroke="#0d3b4a" strokeWidth="1.5">
          <animateMotion dur="6s" repeatCount="indefinite" path={path} />
        </circle>
      </g>
      <circle cx="118" cy="22" r="7" fill="#ffcf6b" />
      <ellipse cx="118" cy="22" rx="12" ry="3.4" fill="none" stroke="#ffe7a8" strokeWidth="1.6" transform="rotate(-20 118 22)" />
    </>
  );
}
