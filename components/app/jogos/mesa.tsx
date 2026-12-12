"use client";

/* Peças de mesa para os jogos de baralho (Truco e Poker): o feltro, as cartas e as fichas. */

const SUIT: Record<string, { sym: string; red: boolean; name: string }> = {
  // poker: c d h s / truco: p o c e
  c_poker: { sym: "♣", red: false, name: "paus" },
  d: { sym: "♦", red: true, name: "ouros" },
  h: { sym: "♥", red: true, name: "copas" },
  s: { sym: "♠", red: false, name: "espadas" },
  p: { sym: "♣", red: false, name: "paus" },
  o: { sym: "♦", red: true, name: "ouros" },
  c: { sym: "♥", red: true, name: "copas" },
  e: { sym: "♠", red: false, name: "espadas" },
};

export type CardSize = "xs" | "sm" | "md" | "lg";
const DIMS: Record<CardSize, string> = {
  xs: "h-[42px] w-[30px] text-[12px]",
  sm: "h-[54px] w-[38px] text-[14px]",
  md: "h-[70px] w-[50px] text-[17px] sm:h-[78px] sm:w-[56px] sm:text-[19px]",
  lg: "h-[92px] w-[66px] text-[22px] sm:h-[112px] sm:w-[80px] sm:text-[26px]",
};

/** Carta do baralho francês. `deck` diz de onde vem o naipe (o truco usa p/o/c/e, o poker c/d/h/s). */
export function PlayingCard({
  rank,
  suit,
  deck,
  size = "md",
  dim,
  glow,
  className = "",
}: {
  rank: string;
  suit: string;
  deck: "truco" | "poker";
  size?: CardSize;
  dim?: boolean;
  glow?: boolean;
  className?: string;
}) {
  const s = SUIT[deck === "poker" && suit === "c" ? "c_poker" : suit] ?? { sym: "?", red: false, name: "" };
  const label = rank === "T" ? "10" : rank;
  return (
    <span
      role="img"
      aria-label={`${label} de ${s.name}`}
      className={`relative inline-flex shrink-0 select-none flex-col justify-between rounded-[9px] bg-[#fbf7ef] p-[0.28em] font-display font-bold leading-none shadow-[0_2px_6px_rgba(0,0,0,.35)] ring-1 ring-black/15 transition-transform ${DIMS[size]} ${
        s.red ? "text-[#c8323a]" : "text-[#1d1d22]"
      } ${dim ? "opacity-45" : ""} ${glow ? "ring-2 ring-honey" : ""} ${className}`}
    >
      <span className="flex flex-col items-start">
        <span>{label}</span>
        <span className="text-[0.8em]">{s.sym}</span>
      </span>
      <span aria-hidden className="absolute inset-0 grid place-items-center text-[1.7em] opacity-90">
        {s.sym}
      </span>
      <span className="flex rotate-180 flex-col items-start">
        <span>{label}</span>
      </span>
    </span>
  );
}

/** Verso da carta (mão dos outros, carta coberta, monte). */
export function CardBack({ size = "md", className = "" }: { size?: CardSize; className?: string }) {
  return (
    <span
      aria-hidden
      className={`relative inline-block shrink-0 overflow-hidden rounded-[9px] bg-[#7a2630] shadow-[0_2px_6px_rgba(0,0,0,.35)] ring-1 ring-black/25 ${DIMS[size]} ${className}`}
      style={{ backgroundImage: "repeating-linear-gradient(45deg, rgba(255,255,255,.09) 0 4px, transparent 4px 9px)" }}
    >
      <span className="absolute inset-[12%] rounded-[6px] border border-white/25" />
    </span>
  );
}

/** Espaço vazio da carta na mesa (as do poker que ainda não saíram). */
export function CardSlot({ size = "md" }: { size?: CardSize }) {
  return <span aria-hidden className={`inline-block shrink-0 rounded-[9px] border border-dashed border-white/15 ${DIMS[size]}`} />;
}

/** Pilhinha de fichas com o valor do lado. */
export function Chips({ amount, className = "" }: { amount: number; className?: string }) {
  if (!amount) return null;
  const n = Math.min(4, Math.max(1, Math.ceil(Math.log10(amount + 1))));
  const colors = ["#d6453d", "#2f6fd6", "#1f9e62", "#1c1c20"];
  return (
    <span className={`inline-flex items-center gap-1 rounded-full bg-black/45 py-0.5 pl-1 pr-2 text-[11.5px] font-bold tabular-nums text-white ${className}`}>
      <span className="relative inline-block h-[14px] w-[14px]" aria-hidden>
        {Array.from({ length: n }, (_, i) => (
          <span
            key={i}
            className="absolute left-0 h-[14px] w-[14px] rounded-full border-2 border-dashed border-white/70"
            style={{ top: -i * 2.5, background: colors[i % colors.length] }}
          />
        ))}
      </span>
      {amount.toLocaleString("pt-BR")}
    </span>
  );
}

/** O feltro: mesa oval com borda de madeira. Os lugares ficam por cima, em posições de 0 a 100%. */
export function Felt({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={`relative mx-auto w-full shrink-0 ${className}`}>
      <div
        aria-hidden
        className="absolute inset-[7%] rounded-[50%] shadow-[0_18px_40px_rgba(0,0,0,.45)]"
        style={{
          background: "radial-gradient(ellipse at 50% 40%, #237a55 0%, #17583d 55%, #0f3f2b 100%)",
          boxShadow: "inset 0 0 0 10px #5b3a22, inset 0 0 0 12px #3a2414, inset 0 0 40px rgba(0,0,0,.45), 0 18px 40px rgba(0,0,0,.45)",
        }}
      />
      {children}
    </div>
  );
}

/** Posição do lugar i (de n) em volta da mesa, com "eu" sempre embaixo. Devolve left/top em %. */
export function seatAt(i: number, n: number, mine: number, rx = 44, ry = 42): { left: string; top: string; angle: number } {
  const k = ((i - (mine < 0 ? 0 : mine)) % n + n) % n;
  const angle = Math.PI / 2 + (k * 2 * Math.PI) / n;
  return { left: `${50 + rx * Math.cos(angle)}%`, top: `${50 + ry * Math.sin(angle)}%`, angle };
}

/** Bolinha com a inicial (os lugares da mesa). */
export function SeatBadge({ name, active, faded }: { name: string; active?: boolean; faded?: boolean }) {
  const hue = [...name].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) % 360, 7);
  return (
    <span
      className={`grid size-9 shrink-0 place-items-center rounded-full font-display text-[15px] font-bold text-white sm:size-11 sm:text-[17px] ${active ? "ring-[3px] ring-honey" : "ring-2 ring-black/30"} ${
        faded ? "opacity-40" : ""
      }`}
      style={{ background: `hsl(${hue} 45% 38%)` }}
    >
      {(name.trim()[0] ?? "?").toUpperCase()}
    </span>
  );
}
