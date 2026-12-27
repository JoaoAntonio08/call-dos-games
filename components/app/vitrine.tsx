"use client";

/*
 * Peças do "Perfil do servidor", no molde do Discord:
 * faixa colorida, características com emoji, jogos da turma e o cartão de prévia (como o servidor aparece para quem olha).
 */

import { useState } from "react";
import { Gamepad2, Plus, X } from "lucide-react";
import { useStore } from "@/lib/store";
import type { Server } from "@/lib/types";
import { AnimImg, ServerIcon } from "./bits";

/** As 10 cores de faixa prontas. */
export const BANNER_COLORS = ["#e0457b", "#f0b232", "#23a55a", "#1abc9c", "#00a8fc", "#5865f2", "#9b59b6", "#f47b67", "#3c3f45", "#fafafa"];

export function ServerPreviewCard({ server, draft }: { server: Server; draft?: Partial<Pick<Server, "name" | "description" | "banner_color" | "traits" | "games">> }) {
  const presence = useStore((s) => s.presence);
  const meId = useStore((s) => s.me?.id);
  const name = draft?.name ?? server.name;
  const description = draft?.description ?? server.description;
  const color = draft?.banner_color ?? server.banner_color ?? "";
  const traits = draft?.traits ?? server.traits ?? [];
  const games = draft?.games ?? server.games ?? [];
  const online = server.members.filter((m) => m.user.id === meId || (presence[m.user.id]?.status ?? m.user.status ?? "offline") !== "offline").length;
  const since = server.created_at ? new Date(server.created_at).toLocaleDateString("pt-BR", { month: "short", year: "numeric" }).replace(".", "") : null;
  return (
    <div className="w-full overflow-hidden rounded-[18px] bg-cocoa-1 ring-1 ring-oat/[0.07]">
      <div className="relative h-[88px]" style={{ background: color || server.accent }}>
        {server.banner && <AnimImg media={server.banner} alt="" className="absolute inset-0 size-full object-cover" play />}
      </div>
      <div className="px-4 pb-4">
        <div className="relative -mt-8 inline-block rounded-[20px] bg-cocoa-1 p-1">
          <ServerIcon name={name} icon={server.icon} accent={server.accent} size={60} className="group" />
        </div>
        <p className="mt-1.5 truncate font-display text-[22px] leading-tight">{name || "Sem nome"}</p>
        <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-oat/55">
          <span className="flex items-center gap-1.5">
            <span className="size-2 rounded-full bg-moss" /> {online} online
          </span>
          <span className="flex items-center gap-1.5">
            <span className="size-2 rounded-full bg-cocoa-5" /> {server.members.length} {server.members.length === 1 ? "membro" : "membros"}
          </span>
        </p>
        {since && <p className="mt-1 text-[12px] text-oat/40">Desde {since}</p>}
        {traits.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {traits.map((t, i) => (
              <span key={i} className="inline-flex items-center gap-1 rounded-full bg-cocoa-3 px-2.5 py-1 text-[12.5px] font-semibold">
                {t.emoji && <span aria-hidden>{t.emoji}</span>}
                {t.label}
              </span>
            ))}
          </div>
        )}
        {description && <p className="mt-3 whitespace-pre-wrap text-[13px] leading-relaxed text-oat/70">{description}</p>}
        {games.length > 0 && (
          <div className="mt-3 border-t border-oat/[0.07] pt-3">
            <p className="text-[11px] font-bold uppercase tracking-wide text-oat/40">Jogos da turma</p>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {games.map((g) => (
                <span key={g} className="inline-flex items-center gap-1 rounded-[8px] bg-cocoa-3 px-2 py-1 text-[12.5px]">
                  <Gamepad2 className="size-3.5 text-oat/45" aria-hidden /> {g}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/** Até 5 características: emoji + palavra curta ("🎮 Jogatina", "🌙 Madrugada"). */
export function TraitsEditor({ value, onChange }: { value: { emoji: string; label: string }[]; onChange: (v: { emoji: string; label: string }[]) => void }) {
  const rows = value.length < 5 ? [...value, { emoji: "", label: "" }] : value;
  const set = (i: number, t: { emoji: string; label: string }) => {
    const next = [...rows];
    next[i] = t;
    onChange(next.filter((x) => x.label || x.emoji));
  };
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {rows.map((t, i) => (
        <div key={i} className="flex items-center gap-1.5 rounded-[12px] bg-cocoa-0 px-2 py-1.5">
          <input
            value={t.emoji}
            onChange={(e) => set(i, { ...t, emoji: [...e.target.value].slice(-2).join("") })}
            placeholder="🙂"
            aria-label={`Emoji da característica ${i + 1}`}
            className="w-9 bg-transparent text-center text-[18px] outline-none"
          />
          <input
            value={t.label}
            maxLength={24}
            onChange={(e) => set(i, { ...t, label: e.target.value })}
            placeholder={i === value.length ? "Adicionar característica" : ""}
            aria-label={`Característica ${i + 1}`}
            className="min-w-0 flex-1 bg-transparent text-[14px] outline-none placeholder:text-oat/35"
          />
          {i < value.length && (
            <button type="button" aria-label={`Tirar ${t.label || "característica"}`} onClick={() => onChange(value.filter((_, j) => j !== i))} className="press grid size-7 place-items-center rounded-[8px] text-oat/40 hover:bg-cocoa-3 hover:text-oat">
              <X className="size-3.5" />
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

/** Jogos da turma: digita ou toca nas sugestões (o que o pessoal está jogando agora). */
export function GamesEditor({ server, value, onChange }: { server: Server; value: string[]; onChange: (v: string[]) => void }) {
  const playing = useStore((s) => s.games);
  const [text, setText] = useState("");
  const has = (g: string) => value.some((x) => x.toLowerCase() === g.toLowerCase());
  const suggestions = [...new Set(server.members.map((m) => playing[m.user.id]?.name).filter((g): g is string => !!g))].filter((g) => !has(g)).slice(0, 6);
  const add = (g: string) => {
    const clean = g.trim().slice(0, 40);
    if (clean && !has(clean) && value.length < 10) onChange([...value, clean]);
    setText("");
  };
  return (
    <div>
      <div className="flex flex-wrap gap-1.5">
        {value.map((g) => (
          <span key={g} className="inline-flex items-center gap-1 rounded-[10px] bg-cocoa-0 py-1 pl-2.5 pr-1 text-[13px]">
            <Gamepad2 className="size-3.5 text-oat/45" aria-hidden /> {g}
            <button type="button" aria-label={`Tirar ${g}`} onClick={() => onChange(value.filter((x) => x !== g))} className="press grid size-6 place-items-center rounded-[7px] text-oat/40 hover:bg-cocoa-3 hover:text-oat">
              <X className="size-3.5" />
            </button>
          </span>
        ))}
      </div>
      {value.length < 10 && (
        <form
          className="mt-2 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            add(text);
          }}
        >
          <input value={text} onChange={(e) => setText(e.target.value)} maxLength={40} placeholder="Nome do jogo" aria-label="Adicionar jogo" className="field h-9 flex-1 text-[13.5px]" />
          <button type="submit" disabled={!text.trim()} className="btn-quiet flex h-9 items-center gap-1 px-3 text-[13px]">
            <Plus className="size-4" aria-hidden /> Adicionar
          </button>
        </form>
      )}
      {suggestions.length > 0 && value.length < 10 && (
        <p className="mt-2 flex flex-wrap items-center gap-1.5 text-[12.5px] text-oat/45">
          Jogando agora:
          {suggestions.map((g) => (
            <button key={g} type="button" onClick={() => add(g)} className="press rounded-full bg-cocoa-3 px-2 py-0.5 text-oat/75 hover:text-oat">
              + {g}
            </button>
          ))}
        </p>
      )}
    </div>
  );
}
