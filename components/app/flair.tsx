"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Sparkles } from "lucide-react";
import { api, errorText } from "@/lib/api";
import { useStore } from "@/lib/store";
import { toast } from "@/lib/ui";
import { EFFECTS, nameplateClass, nameStyle, RARITY, rarityOf, rewardLabel } from "@/lib/badges";
import type { Flair, Me, Rarity, RewardInfo, UnlockEvent, User } from "@/lib/types";
import { Avatar } from "./bits";
import { Plate } from "./badges";

/* ------------------------------------------------------------------ */
/* efeito do cartão de perfil (enfeite "effect")                        */
/* ------------------------------------------------------------------ */

// posições fixas: todo mundo vê o mesmo efeito, sem pular a cada render
const FIREFLIES = [
  [8, 78, 0], [18, 40, 1.4], [27, 88, 2.6], [36, 22, 0.7], [44, 64, 3.1], [53, 35, 1.9], [61, 82, 0.3],
  [69, 50, 2.2], [77, 18, 3.6], [84, 70, 1.1], [91, 42, 2.9], [14, 58, 3.9], [58, 10, 4.4], [95, 90, 0.9],
];

export function ProfileEffect({ id }: { id?: string }) {
  if (!id || !(id in EFFECTS)) return null;
  return (
    <span className={`pfx pfx-${id}`} aria-hidden>
      {id === "aurora" && (
        <>
          <span className="pfx-aurora-a" />
          <span className="pfx-aurora-b" />
          <span className="pfx-aurora-c" />
        </>
      )}
      {id === "vagalumes" &&
        FIREFLIES.map(([x, y, d], i) => <span key={i} className="pfx-fly" style={{ left: `${x}%`, top: `${y}%`, animationDelay: `${d}s` }} />)}
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* raridade                                                            */
/* ------------------------------------------------------------------ */

export function RarityTag({ rarity, className = "" }: { rarity: Rarity; className?: string }) {
  return (
    <span className={`rarity-tag rarity-${rarity} ${className}`} style={{ ["--rar" as string]: RARITY[rarity].color }}>
      {rarity === "lendario" && <Sparkles className="size-3" aria-hidden />}
      {RARITY[rarity].label}
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* prévia de um enfeite, com a sua cara                                */
/* ------------------------------------------------------------------ */

export function RewardPreview({ reward, user }: { reward: string; user: User }) {
  const [slot, value] = reward.split(":") as [keyof Flair, string];
  const as = { ...user, flair: { [slot]: value } as Flair };
  if (slot === "plate") return <Plate id={value} className="w-full" />;
  if (slot === "deco" || slot === "ring")
    return (
      <span className="grid place-items-center py-3">
        <span className={`rounded-full p-1 ${slot === "ring" ? (value === "pulse" ? "fx-ring-pulse" : "fx-ring-live") : ""}`}>
          <Avatar name={user.display_name} avatar={user.avatar} accent={user.accent} size={56} deco={slot === "deco" ? value : undefined} play />
        </span>
      </span>
    );
  if (slot === "name") {
    const st = nameStyle(as);
    return (
      <span className="block truncate py-2 text-center font-display text-[22px] font-semibold">
        <span className={st.className} style={st.style}>
          {user.display_name}
        </span>
      </span>
    );
  }
  if (slot === "nameplate")
    return (
      <span className="relative flex items-center gap-2.5 rounded-[10px] px-2 py-1.5">
        <Avatar name={user.display_name} avatar={user.avatar} accent={user.accent} size={30} />
        <span className={`min-w-0 ${nameplateClass(as)} ${nameplateClass(as) ? "np-full" : ""}`}>
          <span className={`block truncate text-[14px] font-medium ${nameStyle(user, 60).className}`} style={nameStyle(user, 60).style}>
            {user.display_name}
          </span>
        </span>
      </span>
    );
  if (slot === "effect" || slot === "banner")
    return (
      <span className={`relative block h-[84px] overflow-hidden rounded-[12px] ${slot === "banner" ? "fx-banner-shine" : ""}`} style={{ background: `color-mix(in srgb, ${user.accent} 55%, #111214)` }}>
        {slot === "effect" && <ProfileEffect id={value} />}
      </span>
    );
  return null;
}

/* ------------------------------------------------------------------ */
/* carta de conquista liberada                                         */
/* ------------------------------------------------------------------ */

/** Mostra uma carta grande quando o servidor avisa que algo foi liberado (no lugar do toast de antes). */
export function UnlockCelebration() {
  const me = useStore((s) => s.me);
  const [queue, setQueue] = useState<UnlockEvent[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<UnlockEvent>).detail;
      if (d && (d.reward || d.rewards?.length)) setQueue((q) => [...q, d]);
    };
    window.addEventListener("cdg:conquista", on);
    return () => window.removeEventListener("cdg:conquista", on);
  }, []);
  const cur = queue[0];
  useEffect(() => {
    if (!cur) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setQueue((q) => q.slice(1));
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [cur]);
  if (!cur || !me) return null;

  const items: RewardInfo[] = cur.rewards?.length ? cur.rewards : [{ reward: cur.reward, label: cur.label, rarity: cur.rarity ?? rarityOf(cur.reward) }];
  const rarity: Rarity = cur.rarity ?? items[0].rarity;
  const close = () => setQueue((q) => q.slice(1));
  const equip = async () => {
    const flair: Record<string, string> = {};
    for (const it of items) {
      const [slot, value] = it.reward.split(":");
      if (!flair[slot]) flair[slot] = value;
    }
    setBusy(true);
    try {
      const next = await api<Me>("/me", { method: "PATCH", json: { flair } });
      useStore.setState({ me: next });
      toast("Pronto, já está no seu perfil.");
      close();
    } catch (e) {
      toast(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return createPortal(
    <div className="unlock-back fixed inset-0 z-[80] grid place-items-center bg-cocoa-0/70 p-4 backdrop-blur-sm" onClick={close}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={cur.secret ? "Conquista secreta encontrada" : "Conquista liberada"}
        onClick={(e) => e.stopPropagation()}
        className={`unlock-card rar-${rarity} relative w-full max-w-[360px] overflow-hidden rounded-[22px] p-[2px]`}
        style={{ ["--rar" as string]: RARITY[rarity].color }}
      >
        <div className="relative overflow-hidden rounded-[20px] bg-cocoa-1 px-5 pb-5 pt-6 text-center">
          <span className="unlock-rays" aria-hidden />
          {rarity === "lendario" && <ProfileEffect id="vagalumes" />}
          <p className="relative text-[12px] font-bold uppercase tracking-[0.14em]" style={{ color: RARITY[rarity].color }}>
            {cur.secret ? "Conquista secreta encontrada" : "Conquista liberada"}
          </p>
          <h2 className="relative mt-1.5 font-display text-[26px] font-semibold leading-tight text-oat">{cur.name || cur.label}</h2>
          <RarityTag rarity={rarity} className="relative mt-2" />
          {cur.how && <p className="relative mt-2 text-[13.5px] text-oat/65">{cur.how}</p>}
          <div className="relative mt-4 space-y-2 text-left">
            {items.map((it) => (
              <div key={it.reward} className="rounded-[14px] bg-cocoa-3/80 p-2.5">
                <p className="mb-1.5 flex items-center justify-between gap-2 text-[12px] text-oat/55">
                  <span className="truncate">{rewardLabel(it.reward)}</span>
                  <RarityTag rarity={it.rarity} />
                </p>
                <RewardPreview reward={it.reward} user={me} />
              </div>
            ))}
          </div>
          <div className="relative mt-5 flex gap-2">
            <button type="button" onClick={close} className="press h-10 flex-1 rounded-[10px] bg-cocoa-4 text-[14px] font-semibold text-oat/80">
              Depois
            </button>
            <button type="button" disabled={busy} onClick={() => void equip()} className="unlock-equip press h-10 flex-[1.4] rounded-[10px] text-[14px] font-bold text-cocoa-0 disabled:opacity-60">
              Usar agora
            </button>
          </div>
          {queue.length > 1 && <p className="relative mt-3 text-[12px] text-oat/45">Mais {queue.length - 1} esperando</p>}
        </div>
      </div>
    </div>,
    document.body,
  );
}
