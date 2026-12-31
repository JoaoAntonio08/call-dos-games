// Os ícones das conquistas, desenhados para o app no mesmo jeito dos itens da caçada: contorno escuro, cor e uma luz.
import type { ReactNode } from "react";
import { PLATES, type PlateIcon } from "@/lib/badges";
import { HuntArt } from "./cacada-itens";

const INK = "#1d1626";
type Extra = "aro" | "nome" | "banner" | "efeito" | "lista" | "moldura";

const ART: Record<PlateIcon | Extra, ReactNode> = {
  crown: (
    <>
      <path d="M8 20l13 11L32 11l11 20 13-11-5 32H13z" fill="#f7b731" />
      <path d="M13 52h38v-8H12z" fill="#d1801a" />
      <circle cx="32" cy="11" r="4" fill="#ff6b81" />
      <circle cx="8" cy="20" r="3.5" fill="#4fd1ff" />
      <circle cx="56" cy="20" r="3.5" fill="#4fd1ff" />
      <path d="M17 29l3 11M32 22v10" stroke="#fff1b8" />
    </>
  ),
  radio: (
    <>
      <path d="M8 14h48v32H8z" fill="#38445e" />
      <path d="M13 19h38v22H13z" fill="#5b8cff" />
      <path d="M27 24l12 6-12 6z" fill="#fff" />
      <path d="M22 56h20M32 46v10" fill="none" />
      <circle cx="49" cy="14" r="6.5" fill="#ff4d5e" />
      <path d="M16 23h7" stroke="#dbe6ff" />
    </>
  ),
  users: (
    <>
      <path d="M4 54c0-11 5-17 13-17s13 6 13 17z" fill="#4fb8a8" />
      <path d="M34 54c0-11 5-17 13-17s13 6 13 17z" fill="#ff9f6b" />
      <circle cx="17" cy="27" r="8.5" fill="#ffd9b8" />
      <circle cx="47" cy="27" r="8.5" fill="#d99a6c" />
      <path d="M17 58c0-13 6-20 15-20s15 7 15 20z" fill="#7b6cff" />
      <circle cx="32" cy="24" r="10.5" fill="#f3bf95" />
      <path d="M21 23c1-9 6-12 12-12s10 4 10 11c-6 1-9-2-11-5-2 4-6 6-11 6z" fill="#4a2c2a" />
    </>
  ),
  moon: (
    <>
      <path d="M41 6a27 27 0 1016 38C41 48 27 33 41 6z" fill="#ffe08a" />
      <path d="M31 14C18 22 17 41 29 50" fill="none" stroke="#fff6d2" strokeWidth="3.5" />
      <circle cx="22" cy="36" r="3" fill="#e8b94f" />
      <circle cx="33" cy="47" r="2.2" fill="#e8b94f" />
      <path d="M49 12l2 5 5 2-5 2-2 5-2-5-5-2 5-2z" fill="#a8b8ff" />
    </>
  ),
  timer: (
    <>
      <path d="M26 4h12v7H26z" fill="#8b93a7" />
      <path d="M50 14l5 5" />
      <circle cx="32" cy="36" r="23" fill="#ff7b54" />
      <circle cx="32" cy="36" r="16" fill="#fff4e6" />
      <path d="M32 25v11l8 5" fill="none" stroke="#c0392b" strokeWidth="4" />
      <path d="M15 30c2-5 5-8 9-10" fill="none" stroke="#ffd0b8" strokeWidth="3" />
    </>
  ),
  mask: (
    <>
      <path d="M4 20c9-5 19-4 28 2 9-6 19-7 28-2 0 18-6 29-15 29-6 0-9-5-13-9-4 4-7 9-13 9C10 49 4 38 4 20z" fill="#8a4fff" />
      <path d="M12 27c6-3 11-1 14 5-5 4-12 2-14-5zM52 27c-6-3-11-1-14 5 5 4 12 2 14-5z" fill="#fff" />
      <path d="M9 21c7-3 13-2 18 1" fill="none" stroke="#c9a8ff" strokeWidth="3" />
      <path d="M32 22l4-10 3 5 6-7" fill="none" stroke="#ffd24a" strokeWidth="3.5" />
    </>
  ),
  music: (
    <>
      <path d="M8 34a24 24 0 0148 0" fill="none" stroke={INK} strokeWidth="9" />
      <path d="M8 34a24 24 0 0148 0" fill="none" stroke="#ff6fa5" strokeWidth="4.5" />
      <rect x="4" y="32" width="13" height="22" rx="6" fill="#ff8fbb" />
      <rect x="47" y="32" width="13" height="22" rx="6" fill="#ff8fbb" />
      <path d="M27 46V28l13-3v17" fill="none" stroke={INK} strokeWidth="7" />
      <path d="M27 46V28l13-3v17" fill="none" stroke="#ffe08a" strokeWidth="3" />
      <circle cx="24" cy="47" r="4.5" fill="#ffe08a" />
      <circle cx="37" cy="43" r="4.5" fill="#ffe08a" />
    </>
  ),
  globe: (
    <>
      <circle cx="32" cy="32" r="26" fill="#4aa8ff" />
      <path d="M13 16c8-1 14 2 13 8s-9 5-9 10-4 4-9 1C6 27 8 20 13 16zM36 8c9 1 17 7 20 15-5 4-10 0-13 3s4 7 1 12-9 1-9-5 2-7-2-12 0-9 3-13zM28 43c5-1 10 3 9 8l-4 6c-6-1-10-10-5-14z" fill="#57c26b" />
      <path d="M12 26c2-6 6-10 11-12" fill="none" stroke="#d3ecff" strokeWidth="3" />
      <path d="M48 34c0 7-8 15-8 15s-8-8-8-15a8 8 0 0116 0z" fill="#ff4d5e" />
      <circle cx="40" cy="34" r="3" fill="#fff" />
    </>
  ),
  rocket: (
    <>
      <path d="M24 46c-8 1-12 8-13 14 7 0 13-4 15-11z" fill="#ffb648" />
      <path d="M20 28L8 34l3 11 11-3zM36 44l-6 12 11-3 5-13z" fill="#ff5d6c" />
      <path d="M58 6C40 5 26 14 19 36l9 9C50 38 59 24 58 6z" fill="#eef1f8" />
      <circle cx="41" cy="23" r="6.5" fill="#4fb8ff" />
      <path d="M58 6c-6 0-11 1-15 3l12 12c2-4 3-9 3-15z" fill="#ff5d6c" />
      <path d="M25 34c3-8 7-13 12-17" fill="none" stroke="#fff" strokeWidth="3" />
    </>
  ),
  trophy: (
    <>
      <path d="M16 12H6c0 12 5 18 13 18M48 12h10c0 12-5 18-13 18" fill="none" stroke={INK} strokeWidth="7.5" />
      <path d="M16 12H6c0 12 5 18 13 18M48 12h10c0 12-5 18-13 18" fill="none" stroke="#e0951f" strokeWidth="3" />
      <path d="M15 6h34c0 20-4 33-17 33S15 26 15 6z" fill="#ffc93c" />
      <path d="M28 39h8v9h-8z" fill="#e0951f" />
      <path d="M18 58c0-7 5-10 14-10s14 3 14 10z" fill="#7a4a2b" />
      <path d="M21 11c0 10 2 17 6 21" fill="none" stroke="#fff3c0" strokeWidth="3.5" />
    </>
  ),
  spade: (
    <>
      <rect x="22" y="8" width="30" height="44" rx="5" transform="rotate(12 37 30)" fill="#e6e9f2" />
      <rect x="11" y="10" width="30" height="44" rx="5" transform="rotate(-8 26 32)" fill="#fff" />
      <path d="M25 20c8 8 12 11 12 17 0 5-6 7-10 3l3 8H22l1-8c-4 4-10 3-11-2 0-6 7-10 13-18z" fill="#2b3350" stroke="none" />
    </>
  ),
  coins: (
    <>
      <ellipse cx="22" cy="52" rx="17" ry="7" fill="#e5484d" />
      <path d="M5 44v8M39 44v8" fill="none" />
      <ellipse cx="22" cy="44" rx="17" ry="7" fill="#fff" />
      <ellipse cx="22" cy="36" rx="17" ry="7" fill="#e5484d" />
      <ellipse cx="22" cy="28" rx="17" ry="7" fill="#fff" />
      <ellipse cx="22" cy="28" rx="8" ry="3" fill="#e5484d" stroke="none" />
      <circle cx="47" cy="22" r="13" fill="#3fb27f" />
      <circle cx="47" cy="22" r="6" fill="#fff" />
      <path d="M47 9v6M47 29v6M34 22h6M54 22h6" stroke="#fff" strokeWidth="4" />
    </>
  ),
  flame: (
    <>
      <path d="M33 4c3 12 19 16 19 35 0 13-9 21-20 21S12 52 12 40c0-10 6-14 8-22 4 2 6 5 7 9 5-5 8-13 6-23z" fill="#ff5a3c" />
      <path d="M33 29c2 6 9 9 9 18 0 7-4 11-10 11s-10-4-10-11c0-6 4-8 5-12 2 1 3 2 4 4 2-3 3-6 2-10z" fill="#ffc93c" stroke="none" />
      <path d="M18 34c-2 4-2 8 0 12" fill="none" stroke="#ffb199" strokeWidth="3" />
    </>
  ),
  pencil: (
    <>
      <path d="M6 57c10-6 14 3 24-2s14 1 27 0" fill="none" stroke="#4fb8ff" strokeWidth="4" />
      <path d="M43 6l13 13-31 31-17 4 4-17z" fill="#ffc93c" />
      <path d="M12 37l13 13-17 4z" fill="#ffe2bf" />
      <path d="M10 46l6 6-8 2z" fill="#2b3350" stroke="none" />
      <path d="M43 6l13 13-6 6-13-13z" fill="#ff7b9c" />
      <path d="M21 33l17-17" stroke="#fff1b8" strokeWidth="3" />
    </>
  ),
  brain: (
    <>
      <path d="M32 14c-3-8-14-8-16 0-8 0-11 8-7 13-6 5-4 15 4 16 1 9 14 11 19 4 5 7 18 5 19-4 8-1 10-11 4-16 4-5 1-13-7-13-2-8-13-8-16 0z" fill="#ff9dbf" />
      <path d="M32 14v33M18 24c4-1 6 2 5 6M46 24c-4-1-6 2-5 6M17 38c4 2 7 0 8-3M47 38c-4 2-7 0-8-3" fill="none" stroke="#c4467a" />
      <path d="M52 50l4 8M44 54l1 6M60 44" stroke="#8fd6ff" strokeWidth="3.5" />
      <path d="M12 50l-4 8M20 54l-1 6" stroke="#8fd6ff" strokeWidth="3.5" />
    </>
  ),
  star: (
    <>
      <path d="M32 4l8 18 20 2-15 13 5 20-18-11-18 11 5-20L4 24l20-2z" fill="#ffc93c" />
      <path d="M32 4l8 18 20 2-28 10z" fill="#ffe08a" stroke="none" />
      <path d="M32 4l8 18 20 2-15 13 5 20-18-11-18 11 5-20L4 24l20-2z" fill="none" />
    </>
  ),
  aro: (
    <>
      <circle cx="32" cy="32" r="25" fill="none" stroke="#7b6cff" strokeWidth="3" strokeOpacity=".5" />
      <circle cx="32" cy="32" r="18" fill="#4fd1c5" />
      <circle cx="32" cy="32" r="11" fill="#2b3350" />
      <path d="M20 26c2-4 5-6 8-7" fill="none" stroke="#d9fffa" strokeWidth="3" />
    </>
  ),
  nome: (
    <>
      <path d="M22 8h20l14 48H43l-3-11H24l-3 11H8zM27 34h10l-5-18z" fill="#ff7bc5" fillRule="evenodd" />
      <path d="M8 56l6-22 40 14 2 8H43l-3-11H24l-3 11z" fill="#7b6cff" stroke="none" />
      <path d="M22 8h20l14 48H43l-3-11H24l-3 11H8zM27 34h10l-5-18z" fill="none" />
    </>
  ),
  banner: (
    <>
      <rect x="5" y="12" width="54" height="40" rx="7" fill="#5b8cff" />
      <path d="M5 44l15-15 12 12 9-8 18 16-4 3H9z" fill="#2f5bd0" stroke="none" />
      <circle cx="45" cy="24" r="5.5" fill="#ffe08a" />
      <path d="M14 12l-9 12v9l16-21zM28 12L9 37" stroke="#fff" strokeOpacity=".7" />
      <rect x="5" y="12" width="54" height="40" rx="7" fill="none" />
    </>
  ),
  efeito: (
    <>
      <rect x="10" y="5" width="44" height="54" rx="8" fill="#1f2547" />
      <path d="M10 40c10-18 16 0 24-14s12-8 20-14v18c-9 3-12 16-21 16s-14 1-23 8z" fill="#4fe0b0" stroke="none" />
      <path d="M10 28c9-10 15 2 23-8s13-5 21-8v7c-9 2-13 12-22 13s-13-2-22 6z" fill="#9b7bff" stroke="none" />
      <path d="M19 13v5M16.5 15.5h5M44 46v5M41.5 48.5h5" stroke="#fff" />
      <rect x="10" y="5" width="44" height="54" rx="8" fill="none" />
    </>
  ),
  lista: (
    <>
      <rect x="3" y="18" width="58" height="28" rx="9" fill="#ff8a5b" />
      <path d="M34 18h18c5 0 9 4 9 9v10c0 5-4 9-9 9H24z" fill="#ff5f8a" stroke="none" />
      <circle cx="18" cy="32" r="8" fill="#fff" />
      <path d="M32 28h20M32 36h12" stroke="#fff" strokeWidth="4" />
      <rect x="3" y="18" width="58" height="28" rx="9" fill="none" />
    </>
  ),
  moldura: (
    <>
      <circle cx="32" cy="34" r="22" fill="none" stroke={INK} strokeWidth="13" />
      <circle cx="32" cy="34" r="22" fill="none" stroke="#ffc93c" strokeWidth="8" />
      <circle cx="32" cy="34" r="16" fill="#38445e" />
      <path d="M24 5l8 7 8-7 2 13H22z" fill="#ff6b81" />
      <path d="M13 28c2-6 6-10 11-12" fill="none" stroke="#fff3c0" strokeWidth="3" />
    </>
  ),
};

const OF_SLOT: Record<string, Extra> = { ring: "aro", name: "nome", banner: "banner", effect: "efeito", nameplate: "lista", deco: "moldura" };

/** O desenho de um enfeite ("plate:coruja", "deco:lua"...). */
export function RewardArt({ reward, className = "" }: { reward: string; className?: string }) {
  const [slot, value] = reward.split(":");
  const p = slot === "plate" ? PLATES[value] : undefined;
  if (p?.hunt) return <HuntArt id={p.hunt} className={className} />;
  return (
    <svg viewBox="0 0 64 64" className={className} stroke={INK} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {ART[p ? p.icon : (OF_SLOT[slot] ?? "star")]}
    </svg>
  );
}
