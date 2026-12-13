"use client";

import { Plus } from "lucide-react";
import { FIELD_POS, FORMATIONS, POS_SHORT, money, pts, type FieldPos, type Pos, type Team } from "@/lib/fantasy";

/* ------------------------------------------------------------------ */
/* Escudo genérico: as cores do time e a sigla (nada de logo oficial). */
/* ------------------------------------------------------------------ */

function luminance(hex: string): number {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return 0;
  const n = parseInt(m[1], 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}

export function Crest({ team, size = 32, className = "" }: { team?: Team | null; size?: number; className?: string }) {
  const main = team?.color || "#4b4d55";
  let alt = team?.alt_color || "#9a9ca5";
  if (alt.toLowerCase() === main.toLowerCase()) alt = luminance(main) > 0.4 ? "#1b1c20" : "#f2f3f5";
  const label = (team?.abbr || team?.short || team?.name || "?").slice(0, 3).toUpperCase();
  const ink = luminance(main) > 0.45 ? "#15161a" : "#ffffff";
  const id = `cr-${team?.id ?? "x"}-${size}`;
  return (
    <svg width={size} height={size * 1.14} viewBox="0 0 40 46" className={`shrink-0 drop-shadow-[0_1px_1px_rgba(0,0,0,0.35)] ${className}`} aria-hidden>
      <defs>
        <clipPath id={id}>
          <path d="M20 1.5 L37.5 6.5 V22 C37.5 33 29.5 40.5 20 44.5 C10.5 40.5 2.5 33 2.5 22 V6.5 Z" />
        </clipPath>
      </defs>
      <g clipPath={`url(#${id})`}>
        <rect width="40" height="46" fill={main} />
        <path d="M-4 30 L44 12 V20 L-4 38 Z" fill={alt} opacity="0.95" />
      </g>
      <path d="M20 1.5 L37.5 6.5 V22 C37.5 33 29.5 40.5 20 44.5 C10.5 40.5 2.5 33 2.5 22 V6.5 Z" fill="none" stroke="rgba(255,255,255,0.28)" strokeWidth="1.4" />
      <text x="20" y="21" textAnchor="middle" fontSize={label.length > 2 ? 10 : 12} fontWeight="800" fill={ink} style={{ fontFamily: "var(--font-display)", letterSpacing: "0.02em" }}>
        {label}
      </text>
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* Gramado com as vagas da formação                                     */
/* ------------------------------------------------------------------ */

export interface SlotData {
  id: number;
  name: string;
  pos: Pos;
  team?: Team | null;
  price?: number;
  points?: number | null;
  captain?: boolean;
  /** reserva de luxo (marcado no banco, ou que entrou) */
  luxury?: boolean;
  fromBench?: boolean;
  benched?: boolean;
  /** o time dele não joga nesta rodada (jogo adiado) */
  noGame?: boolean;
  /** bônus de setor que ele ganhou (entra nos pontos mostrados) */
  bonus?: number;
  /** reserva mais caro que o titular mais barato da posição */
  overLimit?: boolean;
}

type Show = "price" | "points";
export type SlotWhere = "titular" | "reserva" | "tecnico";

function shortName(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length <= 1 || name.length <= 13) return name;
  return parts[parts.length - 1].length >= 4 ? parts[parts.length - 1] : `${parts[0][0]}. ${parts.slice(1).join(" ")}`;
}

function Slot({ s, pos, show, onClick, dim, hint }: { s?: SlotData; pos: Pos; show: Show; onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void; dim?: boolean; hint?: string }) {
  if (!s) {
    return (
      <button
        type="button"
        onClick={onClick}
        disabled={!onClick}
        className="press group flex w-[64px] flex-col items-center gap-1 disabled:cursor-default sm:w-[78px]"
        aria-label={`Escolher ${POS_SHORT[pos]}`}
      >
        <span className="grid size-[42px] place-items-center rounded-full border-2 border-dashed border-white/30 bg-black/15 text-white/60 transition-colors group-enabled:group-hover:border-white/60 group-enabled:group-hover:text-white sm:size-[48px]">
          <Plus className="size-5" />
        </span>
        <span className="rounded-full bg-black/35 px-2 py-[2px] text-[10.5px] font-bold tracking-wide text-white/70">{POS_SHORT[pos]}</span>
        {hint && <span className="text-[10px] tabular-nums leading-none text-white/45">{hint}</span>}
      </button>
    );
  }
  const value = show === "points" ? (s.points === null || s.points === undefined ? s.points : s.points + (s.bonus ?? 0)) : s.price;
  const tone =
    show !== "points" || value === null || value === undefined
      ? "text-white/70"
      : value > 0
        ? "text-[#7ef0b4]"
        : value < 0
          ? "text-[#ff9b9b]"
          : "text-white/80";
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!onClick}
      className={`press relative flex w-[64px] flex-col items-center gap-1 disabled:cursor-default sm:w-[78px] ${dim || s.benched ? "opacity-45" : ""}`}
      title={s.name}
    >
      <span className="relative">
        <Crest team={s.team} size={38} />
        {s.captain && (
          <span className="absolute -right-2 -top-1 grid size-[18px] place-items-center rounded-full bg-[#ffd24a] text-[10.5px] font-black text-[#3b2a00] shadow ring-2 ring-black/30">C</span>
        )}
        {s.overLimit && (
          <span className="absolute -bottom-1 -right-2 grid size-[18px] place-items-center rounded-full bg-[#ff6b6b] text-[11px] font-black text-white shadow ring-2 ring-black/30" title="Mais caro que o titular mais barato da posição">
            $
          </span>
        )}
        {s.noGame && !s.overLimit && (
          <span className="absolute -bottom-1 -right-2 grid size-[18px] place-items-center rounded-full bg-[#ff6b6b] text-[11px] font-black text-white shadow ring-2 ring-black/30" title="Sem jogo nesta rodada">
            !
          </span>
        )}
        {!!s.bonus && (
          <span className="absolute -bottom-1 -left-2 grid size-[18px] place-items-center rounded-full bg-[#ffd24a] text-[10px] shadow ring-2 ring-black/30" title={`Bônus de setor +${s.bonus}`}>
            ⚡
          </span>
        )}
        {s.luxury && !s.captain && (
          <span className="absolute -right-2 -top-1 grid size-[18px] place-items-center rounded-full bg-[#b892ff] text-[10px] font-black text-[#1d0b3d] shadow ring-2 ring-black/30" title="Reserva de luxo">
            L
          </span>
        )}
        {s.fromBench && (
          <span className="absolute -left-2 -top-1 grid size-[18px] place-items-center rounded-full bg-[#3ecf8e] text-[10px] font-black text-[#062b1a] shadow ring-2 ring-black/30">↑</span>
        )}
      </span>
      <span className="max-w-full truncate rounded-[6px] bg-black/55 px-1.5 py-[2px] text-[11px] font-semibold leading-tight text-white">{shortName(s.name)}</span>
      <span className={`text-[11px] font-bold tabular-nums leading-none ${s.overLimit ? "text-[#ff9b9b]" : tone}`}>{show === "points" ? pts(value) : money(value)}</span>
    </button>
  );
}

export function Pitch({
  formation,
  starters,
  reserves,
  coach,
  show,
  onSlot,
  benchLimits,
}: {
  formation: string;
  starters: SlotData[];
  reserves: Partial<Record<FieldPos, SlotData>>;
  coach: SlotData | null;
  show: Show;
  /** montando o time: até quanto o reserva de cada posição pode custar */
  benchLimits?: Partial<Record<FieldPos, number>>;
  /** sem onSlot o campo é só para ver */
  onSlot?: (pos: Pos, s: SlotData | undefined, where: SlotWhere, e: React.MouseEvent<HTMLButtonElement>) => void;
}) {
  const want = FORMATIONS[formation] ?? FORMATIONS["4-3-3"];
  const row = (p: FieldPos) => {
    const have = starters.filter((s) => s.pos === p);
    return Array.from({ length: want[p] }, (_, i) => ({ s: have[i], pos: p }));
  };
  // defesa: lateral, zagueiros, lateral
  const lats = row("LAT");
  const defense = lats.length === 2 ? [lats[0], ...row("ZAG"), lats[1]] : [...row("ZAG"), ...lats];
  const lines = [row("ATA"), row("MEI"), defense, row("GOL")];
  const click = (pos: Pos, s: SlotData | undefined, where: SlotWhere) =>
    onSlot ? (e: React.MouseEvent<HTMLButtonElement>) => onSlot(pos, s, where, e) : undefined;

  return (
    <div className="min-w-0 overflow-hidden rounded-[18px] ring-1 ring-white/[0.06]">
      <div
        className="relative px-2 pb-4 pt-5 sm:px-6"
        style={{
          background:
            "repeating-linear-gradient(180deg, rgba(255,255,255,0.035) 0 44px, transparent 44px 88px), radial-gradient(120% 80% at 50% 0%, #2f6b45 0%, #214d33 55%, #183a27 100%)",
        }}
      >
        {/* marcações do campo */}
        <svg className="pointer-events-none absolute inset-0 size-full" viewBox="0 0 100 140" preserveAspectRatio="none" aria-hidden>
          <g fill="none" stroke="rgba(255,255,255,0.16)" strokeWidth="1" vectorEffect="non-scaling-stroke">
            <rect x="3" y="3" width="94" height="134" rx="1" />
            <line x1="3" y1="70" x2="97" y2="70" />
            <ellipse cx="50" cy="70" rx="13" ry="9.5" />
            <rect x="25" y="3" width="50" height="19" />
            <rect x="25" y="118" width="50" height="19" />
            <rect x="38" y="3" width="24" height="7" />
            <rect x="38" y="130" width="24" height="7" />
          </g>
        </svg>
        <div className="relative flex min-h-[380px] flex-col justify-between gap-3 sm:min-h-[470px]">
          {lines.map((line, i) => (
            <div key={i} className="flex items-start justify-center gap-1 sm:gap-4">
              {line.map((x, j) => (
                <Slot key={`${x.pos}-${j}`} s={x.s} pos={x.pos} show={show} onClick={click(x.pos, x.s, "titular")} />
              ))}
            </div>
          ))}
        </div>
      </div>
      {/* banco: 1 reserva por posição e o técnico */}
      <div className="flex items-start gap-1 overflow-x-auto bg-[#12261a] px-3 py-3 sm:justify-center sm:gap-3">
        <span className="label mr-1 mt-4 shrink-0 rotate-180 text-white/40 [writing-mode:vertical-rl]">banco</span>
        {FIELD_POS.map((p) => (
          <Slot
            key={p}
            s={reserves[p]}
            pos={p}
            show={show}
            onClick={click(p, reserves[p], "reserva")}
            dim={show === "points" && !!reserves[p] && !reserves[p]?.fromBench}
            hint={benchLimits?.[p] !== undefined ? `até ${money(benchLimits[p])}` : undefined}
          />
        ))}
        <span className="mx-1 w-px self-stretch bg-white/10" />
        <Slot s={coach ?? undefined} pos="TEC" show={show} onClick={click("TEC", coach ?? undefined, "tecnico")} />
      </div>
    </div>
  );
}
