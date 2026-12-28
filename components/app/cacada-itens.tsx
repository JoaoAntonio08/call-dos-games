// Os 17 itens da caçada das datas, desenhados por nós (nada de marca). O topo de cada um é a pontinha que aparece no esconderijo.
import type { ReactNode } from "react";
import type { HuntId } from "@/lib/cacadas";

const INK = "#2b1a14";

const ART: Record<HuntId, ReactNode> = {
  carnaval: (
    <>
      <path d="M34 26C30 14 34 6 44 3c1 9-2 17-8 23z" fill="#22c55e" />
      <path d="M30 26C22 17 21 9 26 2c7 7 9 15 7 24z" fill="#facc15" />
      <path d="M27 27C17 22 12 15 13 7c9 3 15 10 17 19z" fill="#38bdf8" />
      <path d="M5 30c9-5 18-5 27-1 9-4 18-4 27 1 1 14-6 23-15 23-6 0-9-4-12-8-3 4-6 8-12 8C11 53 4 44 5 30z" fill="#c2257a" />
      <path d="M13 38c4-5 10-5 13 0-3 5-10 5-13 0zM38 38c3-5 9-5 13 0-3 5-10 5-13 0z" fill="#fff3d6" />
      <circle cx="32" cy="32" r="3" fill="#facc15" />
    </>
  ),
  pascoa: (
    <>
      <path d="M32 4c12 0 22 18 22 33S44 60 32 60 10 52 10 37 20 4 32 4z" fill="#f9a8d4" />
      <path d="M14 23l6 5 6-5 6 5 6-5 6 5 6-5 2 7-8 6-6-5-6 5-6-5-6 5-8-6z" fill="#fff7ed" stroke="none" />
      <path d="M13.500 42h37" stroke="#38bdf8" strokeWidth="5" strokeLinecap="butt" />
      <g fill="#facc15" stroke="none">
        <circle cx="25" cy="14" r="2.6" />
        <circle cx="38" cy="14" r="2.6" />
        <circle cx="22" cy="51" r="2.4" />
        <circle cx="32" cy="53" r="2.4" />
        <circle cx="42" cy="51" r="2.4" />
      </g>
      <path d="M32 4c12 0 22 18 22 33S44 60 32 60 10 52 10 37 20 4 32 4z" fill="none" />
    </>
  ),
  mentira: (
    <>
      <path d="M4 26c8 4 12 6 16 8M60 26c-8 4-12 6-16 8" fill="none" stroke="#e7d9c4" />
      <circle cx="32" cy="32" r="22" fill="#ef4444" />
      <path d="M47 24c3 8 1 17-6 22" fill="none" stroke="#b91c1c" strokeWidth="4" />
      <ellipse cx="24" cy="22" rx="7" ry="5" fill="#fecaca" stroke="none" transform="rotate(-30 24 22)" />
    </>
  ),
  tiradentes: (
    <>
      <path d="M32 11c5-5 13-6 18-1 7 7 3 17 0 24-2 6-2 24-8 24-5 0-4-17-10-17s-5 17-10 17c-6 0-6-18-8-24-3-7-7-17 0-24 5-5 13-4 18 1z" fill="#fdf8ec" />
      <path d="M20 14c-4 2-5 6-4 10" fill="none" stroke="#fff" strokeWidth="4" />
      <path d="M44 14c4 3 4 8 2 14" fill="none" stroke="#d8cdb6" strokeWidth="3" />
      <path d="M26 15c4 3 8 3 12 0" fill="none" stroke="#d8cdb6" />
    </>
  ),
  trabalho: (
    <>
      <path d="M12 6h36a4 4 0 014 4v44a4 4 0 01-4 4H12z" fill="#1d4ed8" />
      <path d="M12 6h6v52h-6z" fill="#1e3a8a" />
      <circle cx="35" cy="24" r="8" fill="none" stroke="#fcd34d" />
      <path d="M35 19l1.6 3.4 3.7.4-2.7 2.5.7 3.7-3.3-1.8-3.3 1.8.7-3.7-2.7-2.5 3.7-.4z" fill="#fcd34d" stroke="none" />
      <path d="M25 40h20M28 46h14" stroke="#fcd34d" strokeWidth="3" />
    </>
  ),
  maes: (
    <>
      <path d="M32 3c12 0 17 9 16 20-1 9-4 13-3 21 1 10-5 17-13 17s-14-7-13-17c1-8-2-12-3-21C15 12 20 3 32 3z" fill="#f59e0b" />
      <path d="M32 8c8 0 12 6 11 15-1 8-4 13-3 21 1 7-3 12-8 12s-9-5-8-12c1-8-2-13-3-21-1-9 3-15 11-15z" fill="#fde68a" stroke="none" />
      <path d="M32 16c-7 4-12 11-14 20M32 16c7 4 12 11 14 20" fill="none" stroke="#db2777" strokeWidth="5" />
      <circle cx="32" cy="15" r="3.4" fill="#db2777" />
    </>
  ),
  namorados: (
    <>
      <path d="M12 52L46 18" stroke="#92400e" strokeWidth="4" />
      <path d="M58 6c-3-3-9-2-11 2-4-2-9 1-9 6 0 6 7 9 12 12 3-5 9-10 10-15 0-2 0-4-2-5z" fill="#e11d48" />
      <path d="M4 48l12-1 1-10-9 4zM16 60l1-12 10-1-4 9z" fill="#fda4af" />
    </>
  ),
  junina: (
    <>
      <path d="M32 3c8 0 12 12 12 25S39 54 32 54 20 41 20 28 24 3 32 3z" fill="#facc15" />
      <g fill="none" stroke="#d97706" strokeWidth="1.6">
        <path d="M27 6c-3 14-3 30 0 44M37 6c3 14 3 30 0 44M32 4v50" />
        <path d="M23 13h18M21 20h22M20 27h24M20 34h24M22 41h20" />
      </g>
      <path d="M30 61C14 58 8 44 11 27c9 6 16 17 19 34z" fill="#22a14a" />
      <path d="M34 61c16-3 22-17 19-34-9 6-16 17-19 34z" fill="#16803a" />
    </>
  ),
  amigo: (
    <>
      <ellipse cx="32" cy="32" rx="25" ry="20" fill="none" strokeWidth="13" />
      <ellipse cx="32" cy="32" rx="25" ry="20" fill="none" stroke="#38bdf8" strokeWidth="9" />
      <ellipse cx="32" cy="32" rx="25" ry="20" fill="none" stroke="#facc15" strokeWidth="9" strokeDasharray="8 14" strokeLinecap="butt" />
      <ellipse cx="32" cy="32" rx="25" ry="20" fill="none" stroke="#f472b6" strokeWidth="9" strokeDasharray="6 16" strokeDashoffset="-8" strokeLinecap="butt" />
      <path d="M32 61c-6-4-9-7-9-10 0-5 7-6 9-2 2-4 9-3 9 2 0 3-3 6-9 10z" fill="#ef4444" />
    </>
  ),
  pais: (
    <>
      <circle cx="22" cy="10" r="4" fill="#dc2626" />
      <circle cx="42" cy="10" r="4" fill="#dc2626" />
      <path d="M8 20c2-7 9-8 12-5 3-5 9-5 12-1 3-4 9-4 12 1 3-3 10-2 12 5z" fill="#fff7ed" />
      <path d="M7 20h50l-4 34a4 4 0 01-4 4H15a4 4 0 01-4-4z" fill="#fde7b0" />
      <path d="M8.200 28h47.600l-1 8H9.200zM10.200 44h43.600l-1 8H11.200z" fill="#7c4a21" stroke="none" />
      <path d="M7 20h50l-4 34a4 4 0 01-4 4H15a4 4 0 01-4-4z" fill="none" />
    </>
  ),
  "dia-gamer": (
    <>
      <path d="M10 6h44a3 3 0 013 3v37l-6 5v7H13v-7l-6-5V9a3 3 0 013-3z" fill="#64748b" />
      <path d="M14 6v6M20 6v6M44 6v6M50 6v6" stroke="#334155" />
      <rect x="14" y="16" width="36" height="25" rx="2" fill="#0e7490" />
      <path d="M22 24v10M17 29h10" stroke="#67e8f9" strokeWidth="4" />
      <circle cx="39" cy="32" r="2.600" fill="#f472b6" stroke="none" />
      <circle cx="45" cy="26" r="2.600" fill="#facc15" stroke="none" />
      <path d="M20 52v6M28 52v6M36 52v6M44 52v6" stroke="#fcd34d" strokeWidth="4" />
    </>
  ),
  independencia: (
    <>
      <path d="M32 2l6 8-1.500 32h-9L26 10z" fill="#e2e8f0" />
      <path d="M32 6v34" stroke="#94a3b8" />
      <path d="M16 41c6 3 26 3 32 0l1 6c-8 3-26 3-34 0z" fill="#fbbf24" />
      <path d="M28.500 48h7v9h-7z" fill="#15803d" />
      <circle cx="32" cy="59" r="3.500" fill="#fbbf24" />
    </>
  ),
  criancas: (
    <>
      <path d="M32 40v22" stroke="#fff7ed" strokeWidth="5" />
      <circle cx="32" cy="24" r="21" fill="#f472b6" />
      <path d="M32 24c0-5 8-4 8 2 0 8-14 9-16 0-2-11 12-17 21-10" fill="none" stroke="#fff" strokeWidth="5" />
      <path d="M19 27c1 8 8 13 16 13" fill="none" stroke="#38bdf8" strokeWidth="4" />
      <path d="M32 47l-10-4v9zM32 47l10-4v9z" fill="#facc15" />
    </>
  ),
  terror: (
    <>
      <path d="M30 16c-1-6 1-10 7-13l4 4c-4 2-5 5-5 9z" fill="#4d7c0f" />
      <path d="M32 15c17-4 27 6 27 20S49 59 32 58C15 59 5 49 5 35s10-24 27-20z" fill="#f97316" />
      <path d="M22 16c-6 10-6 30 0 41M42 16c6 10 6 30 0 41" fill="none" stroke="#c2410c" />
      <path d="M16 33l7-8 5 8zM36 33l5-8 7 8zM14 41l6 3 4-3 5 4 4-4 5 4 4-4 8 0c-3 9-10 12-18 12s-15-3-18-12z" fill="#3b1206" stroke="none" />
    </>
  ),
  republica: (
    <>
      <path d="M32 13C29 5 34 1 41 2c1 5-2 9-6 12z" fill="#ef4444" />
      <path d="M3 45C10 24 20 12 32 12s22 12 29 33c-9 5-19 7-29 7S12 50 3 45z" fill="#1e293b" />
      <path d="M3 45C10 24 20 12 32 12s22 12 29 33" fill="none" stroke="#fbbf24" strokeWidth="3.500" />
      <circle cx="32" cy="32" r="8" fill="#15803d" />
      <circle cx="32" cy="32" r="5" fill="#facc15" stroke="none" />
      <circle cx="32" cy="32" r="2.500" fill="#1d4ed8" stroke="none" />
    </>
  ),
  natal: (
    <>
      <path d="M20 5c4 3 8 0 12 0s8 3 12 0c2 5-2 9-5 13H25c-3-4-7-8-5-13z" fill="#dc2626" />
      <path d="M25 19C12 26 5 38 7 49c1 8 9 11 25 11s24-3 25-11c2-11-5-23-18-30z" fill="#dc2626" />
      <path d="M23 19h18" stroke="#fbbf24" strokeWidth="5" />
      <path d="M15 40c1-6 4-10 8-13" fill="none" stroke="#f87171" strokeWidth="4" />
      <path d="M32 32l2.800 5.800 6.200.8-4.600 4.400 1.200 6.300-5.600-3.100-5.600 3.100 1.200-6.300-4.600-4.400 6.200-.8z" fill="#fff7ed" stroke="none" />
    </>
  ),
  virada: (
    <>
      <path d="M15 13C15 6 23 3 32 3s17 3 17 10c0 5-3 8-6 9H21c-3-1-6-4-6-9z" fill="#d6a56a" />
      <path d="M21 22h22l3 26c0 3-6 5-14 5s-14-2-14-5z" fill="#c08a4e" />
      <path d="M20 29h24M19 38h26" stroke="#fbbf24" strokeWidth="3" />
      <g fill="#8a5a2b" stroke="none">
        <circle cx="25" cy="11" r="1.800" />
        <circle cx="36" cy="9" r="1.800" />
        <circle cx="42" cy="15" r="1.800" />
        <circle cx="30" cy="45" r="1.800" />
      </g>
      <path d="M8 58l5-5M32 62v-5M56 58l-5-5M6 44l5 0M58 44l-5 0" stroke="#fde68a" strokeWidth="3" />
    </>
  ),
};

export function HuntArt({ id, className = "" }: { id: string; className?: string }) {
  const art = ART[id as HuntId];
  if (!art) return null;
  return (
    <svg viewBox="0 0 64 64" className={className} stroke={INK} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {art}
    </svg>
  );
}
