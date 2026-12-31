// Os itens da caçada das datas, desenhados por nós (nada de marca). O topo de cada um é a pontinha que aparece no esconderijo.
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
      <path d="M13.5 42h37" stroke="#38bdf8" strokeWidth="5" strokeLinecap="butt" />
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
      <path d="M8.2 28h47.6l-1 8H9.2zM10.2 44h43.6l-1 8H11.2z" fill="#7c4a21" stroke="none" />
      <path d="M7 20h50l-4 34a4 4 0 01-4 4H15a4 4 0 01-4-4z" fill="none" />
    </>
  ),
  "dia-gamer": (
    <>
      <path d="M10 6h44a3 3 0 013 3v37l-6 5v7H13v-7l-6-5V9a3 3 0 013-3z" fill="#64748b" />
      <path d="M14 6v6M20 6v6M44 6v6M50 6v6" stroke="#334155" />
      <rect x="14" y="16" width="36" height="25" rx="2" fill="#0e7490" />
      <path d="M22 24v10M17 29h10" stroke="#67e8f9" strokeWidth="4" />
      <circle cx="39" cy="32" r="2.6" fill="#f472b6" stroke="none" />
      <circle cx="45" cy="26" r="2.6" fill="#facc15" stroke="none" />
      <path d="M20 52v6M28 52v6M36 52v6M44 52v6" stroke="#fcd34d" strokeWidth="4" />
    </>
  ),
  independencia: (
    <>
      <path d="M32 2l6 8-1.5 32h-9L26 10z" fill="#e2e8f0" />
      <path d="M32 6v34" stroke="#94a3b8" />
      <path d="M16 41c6 3 26 3 32 0l1 6c-8 3-26 3-34 0z" fill="#fbbf24" />
      <path d="M28.5 48h7v9h-7z" fill="#15803d" />
      <circle cx="32" cy="59" r="3.5" fill="#fbbf24" />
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
      <path d="M3 45C10 24 20 12 32 12s22 12 29 33" fill="none" stroke="#fbbf24" strokeWidth="3.5" />
      <circle cx="32" cy="32" r="8" fill="#15803d" />
      <circle cx="32" cy="32" r="5" fill="#facc15" stroke="none" />
      <circle cx="32" cy="32" r="2.5" fill="#1d4ed8" stroke="none" />
    </>
  ),
  natal: (
    <>
      <path d="M20 5c4 3 8 0 12 0s8 3 12 0c2 5-2 9-5 13H25c-3-4-7-8-5-13z" fill="#dc2626" />
      <path d="M25 19C12 26 5 38 7 49c1 8 9 11 25 11s24-3 25-11c2-11-5-23-18-30z" fill="#dc2626" />
      <path d="M23 19h18" stroke="#fbbf24" strokeWidth="5" />
      <path d="M15 40c1-6 4-10 8-13" fill="none" stroke="#f87171" strokeWidth="4" />
      <path d="M32 32l2.8 5.8 6.2.8-4.6 4.4 1.2 6.3-5.6-3.1-5.6 3.1 1.2-6.3-4.6-4.4 6.2-.8z" fill="#fff7ed" stroke="none" />
    </>
  ),
  virada: (
    <>
      <path d="M15 13C15 6 23 3 32 3s17 3 17 10c0 5-3 8-6 9H21c-3-1-6-4-6-9z" fill="#d6a56a" />
      <path d="M21 22h22l3 26c0 3-6 5-14 5s-14-2-14-5z" fill="#c08a4e" />
      <path d="M20 29h24M19 38h26" stroke="#fbbf24" strokeWidth="3" />
      <g fill="#8a5a2b" stroke="none">
        <circle cx="25" cy="11" r="1.8" />
        <circle cx="36" cy="9" r="1.8" />
        <circle cx="42" cy="15" r="1.8" />
        <circle cx="30" cy="45" r="1.8" />
      </g>
      <path d="M8 58l5-5M32 62v-5M56 58l-5-5M6 44l5 0M58 44l-5 0" stroke="#fde68a" strokeWidth="3" />
    </>
  ),
  colmeia: (
    <>
      <path d="M18 12h28v7H18z" fill="#b45309" />
      <path d="M16 19h32c6 5 8 12 8 20 0 12-6 20-13 20H21C14 59 8 51 8 39c0-8 2-15 8-20z" fill="#f59e0b" />
      <path d="M9 33c8 5 15-3 23 1s15 3 23-1c1 14-4 25-12 25H21C13 58 8 47 9 33z" fill="#fbbf24" stroke="none" />
      <path d="M32 27l9 5v10l-9 5-9-5V32z" fill="#fff3c4" />
      <path d="M14 27c-2 4-2 9-1 13" fill="none" stroke="#fff7dc" strokeWidth="3.5" />
    </>
  ),
  eclipse: (
    <>
      <path d="M4 24h56v5H4z" fill="#1e293b" />
      <path d="M6 26h22c1 14-2 22-11 22S5 40 6 26z" fill="#f59e0b" />
      <path d="M36 26h22c1 14-2 22-11 22S35 40 36 26z" fill="#f59e0b" />
      <circle cx="17" cy="36" r="6.5" fill="#0b1020" />
      <circle cx="47" cy="36" r="6.5" fill="#0b1020" />
      <path d="M12 31a7.5 7.5 0 018-2M42 31a7.5 7.5 0 018-2" fill="none" stroke="#fff3c4" />
    </>
  ),
  inverno: (
    <>
      <circle cx="32" cy="16" r="12" fill="#cbd5e1" />
      <path d="M32 9l2 4.5 4.8-.8-2.9 3.9 2.9 3.9-4.8-.7L32 24l-2-4.2-4.8.7 2.9-3.9-2.9-3.9 4.8.8z" fill="#38bdf8" stroke="none" />
      <path d="M29 28h6v32h-6z" fill="#cbd5e1" />
      <path d="M35 44h11v6h-4v4h5v6H35z" fill="#cbd5e1" />
      <path d="M31 30v27" stroke="#fff" strokeWidth="1.6" />
    </>
  ),
  tita: (
    <>
      <path d="M18 26C12 26 9 34 11 43s10 17 21 17 19-8 21-17-1-17-7-17c-5 0-7 4-14 4s-9-4-14-4z" fill="#475569" />
      <path d="M12 25C7 20 8 11 13 5c4 6 6 13 4 19zM26 22c-4-6-3-14 1-20 5 5 7 13 5 19zM40 22c-3-6-1-14 4-19 4 6 5 13 1 19zM52 26c-1-6 2-12 7-16 2 7 1 14-4 18z" fill="#22d3ee" />
      <path d="M20 39c4 8 20 8 24 0" fill="none" stroke="#1e293b" strokeWidth="4" />
    </>
  ),
  reino: (
    <>
      <circle cx="32" cy="32" r="26" fill="#d6a21f" />
      <circle cx="32" cy="32" r="19" fill="#f7cf4f" />
      <path d="M32 20a8 8 0 11-2 15M32 33v13M25 41h14" fill="none" stroke="#7c5608" strokeWidth="3.6" />
      <path d="M13 25a21 21 0 0112-12" fill="none" stroke="#fff3c4" strokeWidth="3.5" />
      <path d="M50 45l5 3M9 40l-3 1" stroke="#7c5608" />
    </>
  ),
  dragoes: (
    <>
      <path d="M32 4c12 0 21 18 21 33S44 60 32 60 11 52 11 37 20 4 32 4z" fill="#b91c1c" />
      <g fill="#ef4444" strokeWidth="1.6">
        <path d="M32 12c5 4 5 9 0 12-5-3-5-8 0-12zM21 24c5 4 5 9 0 12-5-3-5-8 0-12zM43 24c5 4 5 9 0 12-5-3-5-8 0-12zM32 34c5 4 5 9 0 12-5-3-5-8 0-12zM21 44c5 3 5 7 1 10-5-2-5-7-1-10zM43 44c4 3 4 8-1 10-4-3-4-7 1-10z" />
      </g>
      <path d="M18 22c2-6 5-10 8-12" fill="none" stroke="#fecaca" strokeWidth="3" />
    </>
  ),
  galaxia: (
    <>
      <path d="M32 3l13 17-5 34-8 7-8-7-5-34z" fill="#818cf8" />
      <path d="M32 3l-13 17 13 6z" fill="#c7d2fe" stroke="none" />
      <path d="M32 26l13-6-5 34-8 7z" fill="#4f46e5" stroke="none" />
      <path d="M32 3l13 17-5 34-8 7-8-7-5-34zM19 20l13 6 13-6M32 26v35" fill="none" />
      <path d="M55 8v8M51 12h8M8 42v8M4 46h8" stroke="#e0e7ff" strokeWidth="2.6" />
    </>
  ),
  teias: (
    <>
      <path d="M4 4h56C56 34 34 56 4 60z" fill="#e2e8f0" />
      <path d="M4 4l56 0M4 4l46 28M4 4l28 46M4 4v56" fill="none" />
      <path d="M22 4c-1 6-1 8 0 11-3 1-5 3-6 6-4-1-7-1-12 1M41 4c-2 9-2 14 0 22-7 2-13 8-15 15-8-2-14-2-22 0" fill="none" />
      <circle cx="45" cy="45" r="8" fill="#dc2626" />
      <path d="M39 40l-7-3M38 45h-8M40 51l-6 5M51 40l7-4M53 45h7M50 51l6 5" fill="none" strokeWidth="2.8" />
    </>
  ),
  copa: (
    <>
      <path d="M20 22h38l3 10H42c0 14-9 24-20 24S4 47 4 37s7-15 16-15z" fill="#facc15" />
      <circle cx="22" cy="38" r="10" fill="#15803d" />
      <circle cx="22" cy="38" r="4.5" fill="#14532d" />
      <path d="M44 22v-5h9v5" fill="#ca8a04" />
      <path d="M16 13l-3-7M26 12l1-8M36 14l5-7" stroke="#fef08a" strokeWidth="3.5" />
    </>
  ),
  pantano: (
    <>
      <path d="M32 20C27 13 28 8 25 3c5 1 7 4 8 8 1-4 4-7 8-8-3 6-3 11-6 17z" fill="#4d7c0f" />
      <path d="M32 18c5 6 24 8 24 24 0 12-11 18-24 18S8 54 8 42c0-16 19-18 24-24z" fill="#c9843b" />
      <path d="M32 20c-9 11-12 27-4 39M32 20c9 11 12 27 4 39M29 23C15 32 14 47 19 56M35 23c14 9 15 24 10 33" fill="none" stroke="#8a4f1b" />
      <path d="M14 38c1-5 4-8 7-10" fill="none" stroke="#fbe1b8" strokeWidth="3.5" />
    </>
  ),
  blocos: (
    <>
      <path d="M12 5h26v7h7v7h7v26h-8V27h-7v-7H12z" fill="#22d3ee" strokeLinejoin="miter" />
      <path d="M16 9h20v4H16z" fill="#cffafe" stroke="none" />
      <path d="M32 24h8v8h-7v7h-7v7h-7v7h-7v7H4v-8h7v-7h7v-7h7v-7h7z" fill="#92400e" strokeLinejoin="miter" />
    </>
  ),
  "sexta-treze": (
    <>
      <path d="M40 4c8 0 12 8 9 17-3 10-8 13-9 21-1 10-6 18-15 18-10 0-14-10-9-18 6-9 10-11 13-20 2-8 4-18 11-18z" fill="#f5e6d3" />
      <path d="M16 45c-2 7 3 13 9 13M24 44c-2 5-1 9 2 12" fill="none" stroke="#b08968" />
      <path d="M33 10c4-7 13-7 16 0l-2 8c-5-3-10-3-15 0z" fill="#a16207" />
      <circle cx="42" cy="5" r="4" fill="none" stroke="#fbbf24" strokeWidth="3" />
      <path d="M31 26c-2 6-5 10-9 14" fill="none" stroke="#fff" strokeWidth="3" />
    </>
  ),
  esgoto: (
    <>
      <path d="M8 14C22 5 44 5 57 15L34 60z" fill="#fbbf24" />
      <path d="M5 16C20 3 46 3 60 17l-4 6C44 13 22 12 9 22z" fill="#c2703a" />
      <circle cx="26" cy="27" r="5.5" fill="#dc2626" />
      <circle cx="42" cy="26" r="5" fill="#dc2626" />
      <circle cx="34" cy="41" r="4.5" fill="#dc2626" />
      <path d="M20 36v8a2.5 2.5 0 005 0v-3" fill="#fbbf24" />
      <path d="M33 22l3-3M30 34l4 1" stroke="#15803d" strokeWidth="3.5" />
    </>
  ),
  amarela: (
    <>
      <circle cx="32" cy="33" r="26" fill="#d08a45" />
      <path d="M32 9c14 0 24 10 23 23-1 5-5 3-8 6s-5 8-10 7-8 4-13 2-3-7-8-8-7-3-7-8C9 18 18 9 32 9z" fill="#f472b6" />
      <circle cx="32" cy="31" r="8.5" fill="#2b1a14" />
      <circle cx="32" cy="33" r="6" fill="#d08a45" stroke="none" opacity=".35" />
      <path d="M18 22l4-3M31 14l4 2M46 20l2 4M16 33l1-4M47 33l3-2M26 43l3 2" stroke="#fef08a" strokeWidth="3.5" />
    </>
  ),
  gelo: (
    <>
      <path d="M32 4v56M8 18l48 28M8 46l48-28" stroke="#2b1a14" strokeWidth="8.5" />
      <path d="M24 8l8 8 8-8M24 56l8-8 8 8M8 28l11-3-3-11M56 36l-11 3 3 11M8 36l11 3-3 11M56 28l-11-3 3-11" fill="none" stroke="#2b1a14" strokeWidth="8" />
      <path d="M32 4v56M8 18l48 28M8 46l48-28" stroke="#a5e8ff" strokeWidth="4.5" />
      <path d="M24 8l8 8 8-8M24 56l8-8 8 8M8 28l11-3-3-11M56 36l-11 3 3 11M8 36l11 3-3 11M56 28l-11-3 3-11" fill="none" stroke="#e0f7ff" strokeWidth="4" />
    </>
  ),
  premiacao: (
    <>
      <path d="M14 58h36l-5-12H19z" fill="#92400e" />
      <circle cx="32" cy="27" r="23" fill="#a78bfa" />
      <path d="M12 33c6-6 13 2 20-3s13-2 20 2c-2 10-10 17-20 17S14 43 12 33z" fill="#7c3aed" stroke="none" />
      <path d="M32 17l3 6.5 7 .9-5.2 4.9 1.3 7L32 32.9l-6.1 3.4 1.3-7-5.2-4.9 7-.9z" fill="#fde68a" stroke="none" />
      <circle cx="32" cy="27" r="23" fill="none" />
      <path d="M17 19c2-4 5-7 9-8" fill="none" stroke="#fff" strokeWidth="3.5" />
    </>
  ),
  anel: (
    <>
      <ellipse cx="32" cy="36" rx="22" ry="20" fill="none" stroke="#2b1a14" strokeWidth="13" />
      <ellipse cx="32" cy="36" rx="22" ry="20" fill="none" stroke="#f2b22a" strokeWidth="8.5" />
      <path d="M12 30c3-8 10-13 18-14" fill="none" stroke="#fff6c9" strokeWidth="3.5" />
      <path d="M42 53l2-4 3 2 1-5 3 1 1-5" fill="none" stroke="#c2410c" strokeWidth="2" />
      <path d="M54 6v8M50 10h8" stroke="#fde68a" strokeWidth="2.6" />
    </>
  ),
  sotao: (
    <>
      <path d="M20 4a14 14 0 0110 24l22 22-3 9-8-2 1-7-7 1 1-7-8 0-9-9A14 14 0 1120 4z" fill="#b45309" />
      <circle cx="16" cy="15" r="5" fill="#2b1a14" />
      <path d="M28 27l21 22" stroke="#fbbf24" />
      <path d="M8 22c-1-6 1-11 6-14" fill="none" stroke="#fde68a" strokeWidth="3" />
      <path d="M14 21C8 30 10 38 5 45" fill="none" stroke="#e11d48" strokeWidth="3.5" />
    </>
  ),
  caco: (
    <>
      <path d="M26 3l24 13 8 24-19 21L12 50 5 24z" fill="#6d4fd0" />
      <path d="M26 3l24 13-20 13L5 24z" fill="#a78bfa" stroke="none" />
      <path d="M30 29l20-13 8 24-19 21z" fill="#22d3ee" stroke="none" />
      <path d="M26 3l24 13 8 24-19 21L12 50 5 24zM5 24l25 5 20-13M30 29l9 32M30 29L12 50" fill="none" />
      <circle cx="44" cy="37" r="4" fill="#fff" stroke="none" />
      <path d="M15 19l10-9" stroke="#fff" strokeWidth="3" />
    </>
  ),
  portas: (
    <>
      <path d="M3 58V24q0-10 9-10t9 10v34z" fill="#92400e" />
      <path d="M22 58V6h20v52z" fill="#5b3fd0" />
      <path d="M43 58V16h18v42z" fill="#be123c" />
      <circle cx="12" cy="34" r="4" fill="none" stroke="#fbbf24" strokeWidth="3" />
      <path d="M32 6l-4 14 8 7-9 13 7 18" fill="none" stroke="#e0e7ff" strokeWidth="2.4" />
      <circle cx="57" cy="38" r="2" fill="#fbbf24" stroke="none" />
      <path d="M47 22h10v10H47zM47 42h6v10h-6z" fill="none" stroke="#881337" />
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
