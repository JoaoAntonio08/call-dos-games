"use client";

import { useRef } from "react";
import {
  Bed, BookOpen, Brain, Clapperboard, Coffee, Coins, CookingPot, Crown, Egg, Flame, Gamepad2, Globe2, Headphones, Moon, Music2,
  Palette, PawPrint, Pencil, Pizza, Radio, Rocket, Skull, Spade, Sparkles, Star, Timer, Trophy, Users, VenetianMask, Video,
} from "lucide-react";
import { BADGES, badgesOf, PLATES, type BadgeIconName } from "@/lib/badges";
import type { User } from "@/lib/types";
import { HuntArt } from "./cacada-itens";

const BADGE_ICON: Record<BadgeIconName, typeof Gamepad2> = {
  gamepad: Gamepad2, sparkles: Sparkles, headphones: Headphones, palette: Palette, video: Video, moon: Moon, coffee: Coffee,
  pizza: Pizza, skull: Skull, bed: Bed, trophy: Trophy, egg: Egg, pot: CookingPot, clapper: Clapperboard, book: BookOpen, paw: PawPrint,
};

/** Ícone de uma insígnia, no traço dos outros ícones do app. */
export function BadgeIcon({ id, className = "size-3.5" }: { id: string; className?: string }) {
  const b = BADGES.find((x) => x.id === id);
  if (!b) return null;
  const Icon = BADGE_ICON[b.icon];
  return <Icon className={className} strokeWidth={2.2} aria-hidden />;
}

export function BadgeRow({ user, className = "" }: { user: Pick<User, "badges">; className?: string }) {
  const list = badgesOf(user);
  if (!list.length) return null;
  return (
    <div className={`flex flex-wrap gap-1 ${className}`} aria-label="Insígnias">
      {list.map((b) => (
        <span key={b.id} title={b.label} className="badge-chip" style={{ ["--b" as string]: b.tone }}>
          <BadgeIcon id={b.id} />
          {b.label}
        </span>
      ))}
    </div>
  );
}

const PLATE_ICON = {
  crown: Crown, radio: Radio, users: Users, moon: Moon, timer: Timer, mask: VenetianMask, music: Music2, globe: Globe2, rocket: Rocket,
  trophy: Trophy, spade: Spade, coins: Coins, flame: Flame, pencil: Pencil, brain: Brain, star: Star,
};

/** O desenho da conquista, sozinho (a insígnia ao lado do nome). */
export function PlateGlyph({ id, className = "" }: { id: string; className?: string }) {
  const p = PLATES[id];
  if (!p) return null;
  if (p.hunt) return <HuntArt id={p.hunt} className={className} />;
  const Icon = PLATE_ICON[p.icon];
  return <Icon className={className} aria-hidden />;
}

/** Placa da vitrine do perfil. A holográfica inclina e troca de cor com o mouse. */
export function Plate({ id, className = "", first }: { id?: string; className?: string; /** primeira pessoa a achar o item da caçada */ first?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const p = id ? PLATES[id] : undefined;
  if (!p) return null;
  const Icon = PLATE_ICON[p.icon];
  const move = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = ref.current;
    if (!el || e.pointerType === "touch") return;
    const r = el.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - 0.5;
    const y = (e.clientY - r.top) / r.height - 0.5;
    el.style.setProperty("--rx", `${(-y * 12).toFixed(1)}deg`);
    el.style.setProperty("--ry", `${(x * 12).toFixed(1)}deg`);
    el.style.setProperty("--hue", `${Math.round(x * 140)}deg`);
  };
  const leave = () => {
    ref.current?.style.removeProperty("--rx");
    ref.current?.style.removeProperty("--ry");
    ref.current?.style.removeProperty("--hue");
  };
  return (
    <div ref={ref} onPointerMove={move} onPointerLeave={leave} className={`plate plate-${p.tone} ${first ? "plate-first" : ""} ${className}`} title={`${p.title}: ${p.sub}`}>
      {(p.tone === "holo" || p.tone === "lenda") && <span className="plate-shine" aria-hidden />}
      {p.tone === "cosmos" && <span className="plate-stars" aria-hidden />}
      <span className="plate-icon relative grid size-9 shrink-0 place-items-center rounded-full">
        {p.hunt ? <HuntArt id={p.hunt} className="size-7" /> : <Icon className="size-5" aria-hidden />}
      </span>
      <span className="relative min-w-0 flex-1">
        <b className="block truncate text-[14px] font-semibold">{p.title}</b>
        <span className="block truncate text-[11.5px] opacity-80">{p.sub}</span>
      </span>
      {p.tone === "lenda" && <span className="plate-tag relative shrink-0">{first ? "1º a achar" : p.hunt ? "Caçada" : "Secreta"}</span>}
    </div>
  );
}
