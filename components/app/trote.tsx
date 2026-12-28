"use client";

// Brincadeiras de data: o gorro do Natal na foto de quem está na call e os nomes trocados do 1º de abril.
// As duas seguem a preferência de eventos (quem desligou não vê). Os nomes trocados aparecem só no chat e na call:
// perfil, menu da pessoa, lista de membros, cargos, expulsão e banimento mostram sempre o nome de verdade.
import type { ReactNode } from "react";
import { create } from "zustand";
import { todayBR, useDateLive } from "@/lib/efeitos";
import { useNameInServer, useStore } from "@/lib/store";
import { swapNames } from "@/lib/trote";
import type { Member } from "@/lib/types";

const KEY = "cdg:trote-desfeito";

const useUndone = create<{ year: string }>(() => {
  try {
    return { year: localStorage.getItem(KEY) ?? "" };
  } catch {
    return { year: "" };
  }
});

const thisYear = () => todayBR().slice(0, 4);

function useTrote(): boolean {
  const live = useDateLive("mentira");
  const undone = useUndone((s) => s.year);
  return live && undone !== thisYear();
}

// a lista de membros só troca de objeto quando alguém entra, sai ou muda: a conta é feita uma vez por lista
const cache = new WeakMap<Member[], { seed: string; map: Map<string, string> }>();
function swapOf(members: Member[], seed: string) {
  const hit = cache.get(members);
  if (hit?.seed === seed) return hit.map;
  const map = swapNames(members.filter((m) => !m.user.bot).map((m) => m.user.id), seed);
  cache.set(members, { seed, map });
  return map;
}

/** O nome para mostrar no chat e na call de um servidor: o de verdade, menos no 1º de abril. */
export function useShownName(serverId: string | null | undefined, userId: string | null | undefined, real: string): string {
  const on = useTrote() && !!serverId && !!userId;
  const target = useStore((s) => {
    const members = on ? s.servers[serverId!]?.members : undefined;
    return members ? (swapOf(members, `${s.me?.id}|${serverId}|${thisYear()}`).get(userId!) ?? null) : null;
  });
  const swapped = useNameInServer(serverId, target, real);
  return target ? swapped : real;
}

export function TroteBar() {
  const on = useTrote();
  const inServer = useStore((s) => Object.keys(s.servers).length > 0);
  if (!on || !inServer) return null;
  return (
    <div className="flex items-center gap-3 bg-cocoa-2 px-4 py-1.5 text-[13px]" role="status">
      <span className="min-w-0 flex-1 text-oat/80">
        <span aria-hidden>🃏 </span>1º de abril: os nomes estão trocados no chat e na call, só na sua tela.
      </span>
      <button
        type="button"
        onClick={() => {
          const year = thisYear();
          useUndone.setState({ year });
          try {
            localStorage.setItem(KEY, year);
          } catch {
            /* vale só até fechar */
          }
        }}
        className="press shrink-0 rounded-full bg-oat/10 px-3 py-1 text-[12.5px] font-semibold text-oat hover:bg-oat/20"
      >
        Desfazer
      </button>
    </div>
  );
}

/** Gorro de Natal por cima da foto (a foto continua a mesma). */
export function Gorro({ size, children }: { size: number; children: ReactNode }) {
  const on = useDateLive("natal");
  if (!on) return children;
  return (
    <span className="relative inline-block shrink-0" style={{ width: size, height: size }}>
      {children}
      <svg
        viewBox="0 0 64 48"
        aria-hidden
        data-gorro
        className="pointer-events-none absolute"
        style={{ width: size * 0.86, left: -size * 0.13, top: -size * 0.3, transform: "rotate(-17deg)" }}
        stroke="#5b1010"
        strokeWidth="1.6"
        strokeLinejoin="round"
      >
        <path d="M9 36C11 17 24 4 38 5c9 1 16 7 19 16-5-3-9-3-11-1 4 5 6 10 7 16z" fill="#d42a2a" />
        <path d="M38 5c-7 6-10 13-10 22" fill="none" stroke="#a51c1c" strokeLinecap="round" />
        <rect x="4" y="33" width="54" height="11" rx="5.5" fill="#fbf7ef" stroke="#cfc6b6" />
        <circle cx="57" cy="23" r="5.500" fill="#fbf7ef" stroke="#cfc6b6" />
      </svg>
    </span>
  );
}
