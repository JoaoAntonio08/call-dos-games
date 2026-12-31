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
      {id === "reino" && <Reino uid={uid} small={small} />}
      {id === "galaxia" && <Galaxia uid={uid} small={small} />}
      {id === "copa" && <Copa uid={uid} small={small} />}
      {id === "portas" && <Portas uid={uid} small={small} />}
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

const ring = (r: number, deg: number): [number, number] => [+(70 + r * Math.cos((deg * Math.PI) / 180)).toFixed(1), +(70 + r * Math.sin((deg * Math.PI) / 180)).toFixed(1)];

/** Pedra antiga com símbolos que acendem (Reino Perdido). */
function Reino({ uid, small }: { uid: string; small: boolean }) {
  return (
    <>
      <circle cx="70" cy="70" r="62" fill="none" stroke="#5cffd8" strokeOpacity=".25" strokeWidth="6" />
      <Frame uid={uid} stops={["#8fa39b", "#5d706b", "#33423f", "#6f837c"]} width={11} />
      {[20, 65, 112, 160, 205, 250, 298, 340].map((a) => (
        <path key={a} d={`M ${ring(50.5, a).join(" ")} L ${ring(61, a + 2).join(" ")}`} stroke="#1f2b29" strokeWidth="1.6" />
      ))}
      {(small ? [270] : [270, 0, 90, 180]).map((a, i) => {
        const [x, y] = ring(55.5, a);
        return (
          <g key={a} transform={`translate(${x} ${y})`} className={`deco-twinkle d${i % 3}`}>
            <circle r={small ? 11 : 8.5} fill="#22312f" stroke="#7dffe0" strokeWidth="1.6" />
            <path d="M0-4.5a3 3 0 11-1 5.7M0 .5v4.5M-2.8 3h5.6" fill="none" stroke="#7dffe0" strokeWidth={small ? 2 : 1.5} strokeLinecap="round" />
          </g>
        );
      })}
    </>
  );
}

/** Estrelas esticando para fora do aro e um planeta em cima (Sinal da Galáxia). */
function Galaxia({ uid, small }: { uid: string; small: boolean }) {
  return (
    <>
      <g strokeLinecap="round">
        {Array.from({ length: small ? 12 : 26 }, (_, i) => {
          const a = (i * 360) / (small ? 12 : 26) + (i % 3) * 3;
          return <path key={i} d={`M ${ring(59, a).join(" ")} L ${ring(62 + ((i * 7) % 8), a).join(" ")}`} stroke={i % 2 ? "#a5c8ff" : "#fff"} strokeWidth={small ? 2.6 : 1.6} opacity={0.55 + (i % 4) * 0.13} />;
        })}
      </g>
      <Frame uid={uid} stops={["#c7d2fe", "#6366f1", "#1e1b4b", "#22d3ee"]} width={7} />
      <g transform="translate(112 26) rotate(-18)">
        <circle r="13" fill="#e58a5f" stroke="#2b1226" strokeWidth="1.6" />
        <path d="M-12.4-4q12 4 24.8 0M-12 5q12 3.5 24 0" fill="none" stroke="#ffd3ac" strokeWidth="2.6" opacity=".8" />
        <path d="M-21 0A21 5 0 0021 0" fill="none" stroke="#2b1226" strokeWidth="5.5" />
        <path d="M-21 0A21 5 0 0021 0" fill="none" stroke="#ffe7c9" strokeWidth="3" />
      </g>
    </>
  );
}

/** Cachecol verde e amarelo com a bola embaixo (Copa em casa). */
function Copa({ uid, small }: { uid: string; small: boolean }) {
  return (
    <>
      <Frame uid={uid} stops={["#22b455", "#15803d", "#0f6b30"]} width={10} />
      <circle cx="70" cy="70" r="55" fill="none" stroke="#fde047" strokeWidth="10" strokeDasharray="14.4 20.15" opacity=".95" />
      <circle cx="70" cy="70" r="55" fill="none" stroke="#1d4fc4" strokeWidth="1.6" strokeDasharray="14.4 20.15" />
      {!small && (
        <g stroke="#0f3d20" strokeWidth="1.4" strokeLinejoin="round">
          <path d="M30 108l-14 20 7 5 4-4 3 6 5-5 4 5 10-17z" fill="#22b455" />
          <path d="M110 108l14 20-7 5-4-4-3 6-5-5-4 5-10-17z" fill="#fde047" />
        </g>
      )}
      <g transform="translate(70 124) scale(.68)">
        <circle r="20" fill="#f8fafc" stroke="#0b1530" strokeWidth="3" />
        <path d="M0-8l7.6 5.5-2.9 9h-9.4l-2.9-9z" fill="#17233f" />
        <path d="M0-8v-12M7.6-2.5l11.4-4M4.7 6.5l7 10M-4.7 6.5l-7 10M-7.6-2.5L-19-6.5" stroke="#17233f" strokeWidth="2" />
      </g>
    </>
  );
}

/** O aro em três partes: anel de ouro, vidro quebrado e porta vermelha (Noite das Três Portas). */
function Portas({ uid, small }: { uid: string; small: boolean }) {
  const w = 10;
  const seg = (from: number, to: number, color: string) => <path d={arc(55, from, to)} fill="none" stroke={color} strokeWidth={w} />;
  return (
    <>
      <defs>
        <linearGradient id={`pa${uid}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fff1a8" />
          <stop offset=".5" stopColor="#f2b22a" />
          <stop offset="1" stopColor="#8a4d05" />
        </linearGradient>
        <linearGradient id={`pb${uid}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#6fe7ff" />
          <stop offset="1" stopColor="#5b3fd0" />
        </linearGradient>
      </defs>
      {seg(150, 270, `url(#pa${uid})`)}
      {seg(270, 390, `url(#pb${uid})`)}
      {seg(30, 150, "#a3203c")}
      <circle cx="70" cy="70" r="50.6" fill="none" stroke="#000" strokeOpacity=".45" strokeWidth="1.4" />
      <circle cx="70" cy="70" r="60" fill="none" stroke="#000" strokeOpacity=".35" strokeWidth="1.2" />
      <path d={arc(55, 190, 240)} fill="none" stroke="#fffbe0" strokeWidth="2.6" strokeLinecap="round" opacity=".8" />
      <path d={`M ${ring(50, 292).join(" ")} L ${ring(55, 300).join(" ")} L ${ring(53, 312).join(" ")} L ${ring(60, 322).join(" ")} M ${ring(53, 312).join(" ")} L ${ring(50, 330).join(" ")} L ${ring(58, 345).join(" ")} L ${ring(51, 362).join(" ")} L ${ring(60, 378).join(" ")}`} fill="none" stroke="#fff" strokeWidth="1.8" strokeLinejoin="round" />
      {!small && <path d={arc(55, 45, 135)} fill="none" stroke="#5c0f20" strokeWidth="1.6" strokeDasharray="12 5" />}
      {[30, 150, 270].map((a) => {
        const [x, y] = ring(55, a);
        return <circle key={a} cx={x} cy={y} r={small ? 9 : 7.5} fill="#1c1329" stroke="#fde68a" strokeWidth="2" />;
      })}
      <g transform={`translate(${ring(55, 270).join(" ")})`} fill="#fde68a">
        <circle cy="-1.5" r="2.4" />
        <path d="M-1.2 0h2.4l1 4.5h-4.4z" />
      </g>
    </>
  );
}
