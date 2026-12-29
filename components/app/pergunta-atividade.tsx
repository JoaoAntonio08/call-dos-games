"use client";

import { useState } from "react";
import { activityChoice, chooseActivity, type Activity } from "@/lib/atividade";
import { useStore } from "@/lib/store";
import { reportGame } from "./jogo-app";
import { reportMusic } from "./ouvindo";

/** O que este app de PC sabe ver e a pessoa ainda não respondeu. */
function pending(): Activity[] {
  if (typeof window === "undefined") return [];
  const d = (window as unknown as { cdgDesktop?: { onGame?: unknown; onMusic?: unknown } }).cdgDesktop;
  const can: Activity[] = [...(d?.onGame ? (["jogo"] as const) : []), ...(d?.onMusic ? (["musica"] as const) : [])];
  return can.filter((a) => activityChoice(a) === null);
}

const TEXT = {
  jogo: "Mostrar para a turma o jogo que você abrir?",
  musica: "Mostrar para a turma a música que você ouvir?",
  os2: "Mostrar para a turma o jogo que você abrir e a música que você ouvir?",
};

/** Pergunta uma vez, só no app de Windows. Até responder, nada é mandado. */
export function ActivityAsk() {
  const meId = useStore((s) => s.me?.id);
  const [asking, setAsking] = useState(pending);
  if (!meId || !asking.length) return null;
  const answer = (on: boolean) => {
    // a tela de Configurações pode ter respondido um deles enquanto a faixa estava aberta
    for (const a of asking) if (activityChoice(a) === null) chooseActivity(a, on);
    if (asking.includes("jogo")) void reportGame(true);
    if (asking.includes("musica")) void reportMusic(true);
    setAsking([]);
  };
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 bg-cocoa-2 px-4 py-2 text-[13px]" role="region" aria-label="Jogo e música no perfil">
      <span className="min-w-0 flex-1 basis-[260px] text-oat/80">
        <span className="font-semibold text-oat">{TEXT[asking.length > 1 ? "os2" : asking[0]]}</span> Só o nome vai. Dá para mudar em Configurações.
      </span>
      <span className="flex gap-2">
        <button type="button" onClick={() => answer(false)} className="btn-quiet h-8 px-3 text-[13px]">
          Agora não
        </button>
        <button type="button" onClick={() => answer(true)} className="btn-ember h-8 px-3 text-[13px]">
          Mostrar
        </button>
      </span>
    </div>
  );
}
