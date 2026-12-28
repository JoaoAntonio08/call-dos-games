"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Sparkles } from "lucide-react";
import { api, errorText } from "@/lib/api";
import { useStore } from "@/lib/store";
import { toast } from "@/lib/ui";
import { EFFECTS, nameStyle, plateOfSecret, RARITY, rarityOf, rewardLabel } from "@/lib/badges";
import { MemberRow } from "./members";
import type { Flair, Me, Rarity, RewardInfo, UnlockEvent, User } from "@/lib/types";
import { Avatar } from "./bits";
import { Plate } from "./badges";
import { HuntArt } from "./cacada-itens";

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
      <span className="block rounded-[10px] bg-cocoa-2 p-1.5" style={{ ["--dot-ring" as string]: "var(--color-cocoa-2)" }}>
        <MemberRow user={as} name={user.display_name} status="online" sub={user.custom_status} />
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

/** Selo holográfico da conquista secreta, ao lado do nome. Passar o mouse (ou tocar) mostra o nome e quando achou. */
export function SecretBadge({ badge, className = "", card = false }: { badge?: User["secret_badge"]; className?: string; /** no cartão de perfil: abre a placa inteira, na largura do nome (o pai precisa ser relative) */ card?: boolean }) {
  const [open, setOpen] = useState(false);
  if (!badge?.code) return null;
  const when = /^\d{4}-\d{2}-\d{2}$/.test(badge.at) ? badge.at.split("-").reverse().join("/") : "";
  const hunt = badge.code.startsWith("caca:");
  const plate = card ? plateOfSecret(badge.code) : undefined;
  return (
    <span
      className={`secret-badge ${plate ? "" : "relative"} inline-flex shrink-0 align-middle ${className}`}
      // no toque, só o clique vale: o celular simula mouse e foco junto, e o selo abria e fechava na hora
      onPointerEnter={(e) => e.pointerType === "mouse" && setOpen(true)}
      onPointerLeave={(e) => e.pointerType === "mouse" && setOpen(false)}
      onFocus={(e) => e.target.matches(":focus-visible") && setOpen(true)}
      onBlur={() => setOpen(false)}
    >
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((o) => !o);
        }}
        className="secret-badge-chip grid size-[18px] place-items-center rounded-[6px]"
        aria-label={`${hunt ? "Caçada" : "Conquista secreta"}: ${badge.name}`}
      >
        <Sparkles className="size-[11px]" aria-hidden />
      </button>
      {open && plate && (
        <span role="tooltip" className="absolute inset-x-0 bottom-full z-50 mb-1 block rounded-[12px] bg-cocoa-0 text-left font-sans font-normal tracking-normal [-webkit-text-fill-color:currentcolor] [text-shadow:none]">
          <Plate id={plate} className="shadow-xl" />
        </span>
      )}
      {open && !plate && (
        <span role="tooltip" className="glass absolute bottom-full left-1/2 z-50 mb-2 w-[200px] -translate-x-1/2 rounded-[12px] px-3 py-2.5 text-left shadow-xl">
          <span className="secret-badge-label block text-[10.5px] font-bold uppercase tracking-[0.14em]">{hunt ? "Caçada das datas" : "Conquista secreta"}</span>
          <span className="mt-0.5 block text-[14px] font-semibold leading-tight text-oat">{badge.name}</span>
          {when && <span className="mt-1 block text-[12px] text-oat/55">Encontrada em {when}</span>}
          <span className="mt-1 block text-[11.5px] text-oat/40">{hunt ? "Estava escondido no app." : "Como achar? Isso é segredo."}</span>
        </span>
      )}
    </span>
  );
}

/** Mostra uma carta grande quando o servidor avisa que algo foi liberado (no lugar do toast de antes). */
export function UnlockCelebration() {
  const me = useStore((s) => s.me);
  const [queue, setQueue] = useState<UnlockEvent[]>([]);
  const [busy, setBusy] = useState(false);
  const [revealed, setRevealed] = useState<Set<UnlockEvent>>(new Set());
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
  if (cur.secret && !revealed.has(cur)) return <SecretReveal name={cur.name || cur.label} onDone={() => setRevealed((r) => new Set(r).add(cur))} />;

  const items: RewardInfo[] = cur.rewards?.length ? cur.rewards : [{ reward: cur.reward, label: cur.label, rarity: cur.rarity ?? rarityOf(cur.reward) }];
  const rarity: Rarity = cur.rarity ?? items[0].rarity;
  const close = () => setQueue((q) => q.slice(1));
  const kicker = cur.caca ? "Você achou!" : cur.secret ? "Conquista secreta encontrada" : "Conquista liberada";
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
  const showBadge = async () => {
    if (!cur.code) return;
    setBusy(true);
    try {
      const next = await api<Me>("/me", { method: "PATCH", json: { secret_badge: cur.code } });
      useStore.setState({ me: next });
      toast("O selo já aparece ao lado do seu nome.");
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
        aria-label={kicker}
        onClick={(e) => e.stopPropagation()}
        className={`unlock-card rar-${rarity} relative w-full max-w-[360px] overflow-hidden rounded-[22px] p-[2px]`}
        style={{ ["--rar" as string]: RARITY[rarity].color }}
      >
        <div className="relative overflow-hidden rounded-[20px] bg-cocoa-1 px-5 pb-5 pt-6 text-center">
          <span className="unlock-rays" aria-hidden />
          {rarity === "lendario" && <ProfileEffect id="vagalumes" />}
          <p className="relative text-[12px] font-bold uppercase tracking-[0.14em]" style={{ color: RARITY[rarity].color }}>
            {kicker}
          </p>
          {cur.caca && <HuntArt id={cur.caca} className="hunt-found relative mx-auto mt-3 size-24" />}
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
          {(cur.secret || cur.caca) && cur.code && me.secret_badge?.code !== cur.code && (
            <button type="button" disabled={busy} onClick={() => void showBadge()} className="press relative mt-2 inline-flex items-center gap-1.5 text-[13px] font-semibold text-oat/70 hover:text-oat">
              <Sparkles className="size-3.5" aria-hidden /> Mostrar o selo ao lado do meu nome
            </button>
          )}
          {queue.length > 1 && <p className="relative mt-3 text-[12px] text-oat/45">Mais {queue.length - 1} esperando</p>}
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** O momento da secreta: a tela escurece, um brilho holográfico passa e o nome aparece; depois vem a carta. */
function SecretReveal({ name, onDone }: { name: string; onDone: () => void }) {
  useEffect(() => {
    const t = window.setTimeout(onDone, 2600);
    const skip = (e: KeyboardEvent) => (e.key === "Escape" || e.key === "Enter" || e.key === " ") && onDone();
    window.addEventListener("keydown", skip);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener("keydown", skip);
    };
  }, [onDone]);
  return createPortal(
    <div className="secret-reveal fixed inset-0 z-[85] grid cursor-pointer place-items-center overflow-hidden bg-cocoa-0" onClick={onDone} role="dialog" aria-modal="true" aria-label="Conquista secreta encontrada">
      <span className="secret-reveal-sweep" aria-hidden />
      <div className="relative px-6 text-center">
        <Sparkles className="secret-reveal-icon mx-auto size-12" aria-hidden />
        <p className="secret-reveal-kicker mt-5 text-[13px] font-bold uppercase tracking-[0.3em]">Conquista secreta</p>
        <h2 className="secret-reveal-name mt-2 font-display text-[clamp(34px,7vw,64px)] font-semibold leading-none text-oat">{name}</h2>
        <p className="secret-reveal-hint mt-6 text-[12.5px] text-oat/40">clique para ver o que veio junto</p>
      </div>
    </div>,
    document.body,
  );
}
