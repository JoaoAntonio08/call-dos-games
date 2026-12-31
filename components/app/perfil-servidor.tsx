"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { CalendarHeart, ChevronDown, Flame, Gamepad2, Headphones, KeyRound, LogIn, Sparkles, Sprout, Star, Trophy, type LucideIcon } from "lucide-react";
import { api } from "@/lib/api";
import { closeProfile } from "@/lib/ui";

/* Selos que a pessoa ganhou neste servidor (ícones pequenos embaixo do nome) e a linha do tempo com a turma. */

type Selo = { id: string; icon: string; name: string; hint: string };
type Momento = { at: string; icon: string; text: string; link?: { channel_id: string; message_id: string } };
type Story = { selos: Selo[]; linha: Momento[] };

const ICONS: Record<string, LucideIcon> = { CalendarHeart, Flame, Gamepad2, Headphones, KeyRound, LogIn, Sparkles, Sprout, Star, Trophy };
const TONES: Record<string, string> = {
  mudanca: "text-[#ffb45c]",
  fundador: "text-[#8fd18a]",
  veterano: "text-[#f0a3c4]",
  maratona: "text-[#8fb6ff]",
  presenca: "text-[#ff9d6b]",
  minijogos: "text-[#c7a6ff]",
  hall: "text-[#ffd98a]",
  campeao: "text-[#ffd24a]",
};

const cache = new Map<string, Story>();
// o cartão pede os selos e a linha separados: uma busca só para os dois
const pending = new Map<string, Promise<Story>>();
function load(serverId: string, userId: string): Promise<Story> {
  const key = `${serverId}:${userId}`;
  let p = pending.get(key);
  if (!p) {
    p = api<Story>(`/servers/${serverId}/members/${userId}/perfil`).then((s) => {
      cache.set(key, s);
      return s;
    });
    p.finally(() => pending.delete(key)).catch(() => {});
    pending.set(key, p);
  }
  return p;
}

function when(iso: string) {
  return new Date(iso).toLocaleDateString("pt-BR", { month: "short", year: "numeric" }).replace(".", "").replace(" de ", " ");
}

/** part "selos": ícones embaixo do nome; part "linha": a linha do tempo recolhida. */
export function ServerStory({ serverId, userId, part }: { serverId: string; userId: string; part: "selos" | "linha" }) {
  const key = `${serverId}:${userId}`;
  const [story, setStory] = useState<Story | null>(() => cache.get(key) ?? null);
  const [loadedKey, setLoadedKey] = useState(key);
  const [open, setOpen] = useState(false);
  if (loadedKey !== key) {
    setLoadedKey(key);
    setStory(cache.get(key) ?? null);
    setOpen(false);
  }

  useEffect(() => {
    let alive = true;
    load(serverId, userId)
      .then((s) => alive && setStory(s))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [key, serverId, userId]);

  if (!story) return null;
  return (
    <>
      {part === "selos" && story.selos.length > 0 && (
        <div className="mt-2 flex flex-wrap items-center gap-1" aria-label="Selos neste servidor">
          {story.selos.map((s) => {
            const Icon = ICONS[s.icon] ?? Star;
            return (
              <span key={s.id} title={`${s.name} · ${s.hint}`} className={`grid size-6 place-items-center rounded-[7px] bg-white/[0.06] ${TONES[s.id] ?? "text-oat/70"}`}>
                <Icon className="size-3.5" aria-label={s.name} />
              </span>
            );
          })}
        </div>
      )}
      {part === "linha" && story.linha.length > 1 && (
        <div className="mt-3">
          <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex items-center gap-1 text-[12.5px] font-semibold text-oat/45 hover:text-oat/80">
            Linha do tempo aqui
            <ChevronDown className={`size-3.5 transition-transform ${open ? "rotate-180" : ""}`} />
          </button>
          {open && (
            <ol className="mt-2 max-h-56 space-y-2 overflow-y-auto border-l border-oat/[0.08] pl-3">
              {story.linha.map((m, i) => {
                const Icon = ICONS[m.icon] ?? Star;
                const body = (
                  <>
                    <Icon className="mt-0.5 size-3.5 shrink-0 text-oat/45" />
                    <span className="min-w-0 flex-1 text-[13px] leading-snug text-oat/80">{m.text}</span>
                    <span className="shrink-0 text-[11.5px] tabular-nums text-oat/35">{when(m.at)}</span>
                  </>
                );
                return (
                  <li key={i}>
                    {m.link ? (
                      <Link href={`/app/s/${serverId}/${m.link.channel_id}`} onClick={closeProfile} className="flex items-start gap-2 rounded-[6px] hover:bg-white/[0.04]">
                        {body}
                      </Link>
                    ) : (
                      <div className="flex items-start gap-2">{body}</div>
                    )}
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      )}
    </>
  );
}
