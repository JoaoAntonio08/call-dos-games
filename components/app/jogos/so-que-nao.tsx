"use client";

import { useState } from "react";
import { Check, Crown, PenLine, Undo2, Users } from "lucide-react";
import { gameAct, type GameView } from "../minigames";

/*
 * Só Que Não: frase com lacuna, cada um completa (escrevendo ou com carta da mão), votação anônima e só
 * depois aparece quem escreveu. Quem decide é o servidor (backend/app/jogo_so_que_nao.py).
 */

type Prompt = { text: string; turma: boolean; by: string | null };
type Entry = { text: string; mine: boolean; by?: string; votes?: number };

export const AVISO_SQN =
  "O Call dos Games só dá o espaço: não apoia o que os jogadores escrevem. Conteúdo racista, nazista ou discriminatório (por raça, religião, origem, orientação sexual ou deficiência) é proibido e pode ser removido.";

/** A frase com a resposta no lugar da lacuna (ou a pergunta seguida da resposta). */
function Filled({ prompt, answer }: { prompt: string; answer?: string | null }) {
  const parts = prompt.split("___");
  if (parts.length === 1)
    return (
      <>
        {prompt}
        {answer && <span className="mt-1 block text-[#f47fbd]">{answer}</span>}
      </>
    );
  return (
    <>
      {parts[0]}
      {answer ? <span className="rounded-[6px] bg-[#eb459e]/15 px-1 text-[#f47fbd]">{answer.replace(/[.!?]+$/, "")}</span> : <span className="inline-block w-20 border-b-2 border-oat/40" />}
      {parts[1]}
    </>
  );
}

export function SoQueNaoView({ channelId, g, me, name }: { channelId: string; g: GameView; me: string; name: (id: string) => string }) {
  const prompt = g.prompt as Prompt | undefined;
  const host = g.host_id === me;
  const watching = !!g.watching;
  const order = (g.order as string[]) ?? [];

  if (g.phase === "loading" || !prompt) return <p className="py-10 text-center text-oat/55">Embaralhando as cartas…</p>;

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4">
      <div className="flex items-center justify-between text-[12.5px] text-oat/50">
        <span>
          Rodada {String(g.round)} de {String(g.rounds)}
        </span>
        {prompt.turma && <span className="rounded-full bg-cocoa-3 px-2 py-0.5">Carta da turma{prompt.by ? ` · ${name(prompt.by)}` : ""}</span>}
      </div>
      <div className="rounded-[16px] bg-[#111214] px-5 py-6 shadow-[inset_0_0_0_1px_rgba(255,255,255,.06)]">
        <p className="font-display text-[22px] font-semibold leading-snug text-white">
          <Filled prompt={prompt.text} answer={g.phase === "answer" ? (g.mine as string | null) : null} />
        </p>
      </div>
      {g.notice && <p className="text-center text-[13px] text-honey">{g.notice}</p>}
      {g.phase === "answer" && (watching ? <Watching /> : <Answer key={String(g.round)} channelId={channelId} g={g} />)}
      {g.phase === "answer" && <Progress label="responderam" done={(g.answered as string[]) ?? []} order={order} name={name} />}
      {g.phase === "vote" && <Vote channelId={channelId} g={g} prompt={prompt.text} watching={watching} />}
      {g.phase === "vote" && <Progress label="votaram" done={(g.voted as string[]) ?? []} order={order} name={name} />}
      {(g.phase === "result" || g.phase === "end") && <Result g={g} prompt={prompt.text} me={me} name={name} />}
      <div className="flex items-center justify-end gap-2">
        {host && (g.phase === "answer" || g.phase === "vote") && (
          <button type="button" onClick={() => void gameAct(channelId, { action: "proxima" })} className="press rounded-[10px] px-3 py-1.5 text-[13px] font-semibold text-oat/60 hover:bg-cocoa-3">
            {g.phase === "answer" ? "Fechar respostas" : "Fechar votação"}
          </button>
        )}
        {host && g.phase === "result" && (
          <button type="button" onClick={() => void gameAct(channelId, { action: "proxima" })} className="press rounded-[12px] bg-ember px-5 py-2 text-[14px] font-semibold text-white">
            Próxima rodada
          </button>
        )}
        {g.phase === "end" && (
          <button type="button" onClick={() => void gameAct(channelId, { action: "nova" })} className="press rounded-[12px] bg-ember px-5 py-2 text-[14px] font-semibold text-white">
            Nova partida
          </button>
        )}
        {!host && g.phase === "result" && <span className="text-[13px] text-oat/50">Quem começou o jogo passa a rodada.</span>}
      </div>
      <p className="text-center text-[11.5px] leading-snug text-oat/35">{AVISO_SQN}</p>
    </div>
  );
}

function Watching() {
  return <p className="rounded-[14px] bg-cocoa-2 p-5 text-center text-oat/60">Você está assistindo. Na votação dá para ver as respostas, e você entra na próxima partida.</p>;
}

function Progress({ label, done, order, name }: { label: string; done: string[]; order: string[]; name: (id: string) => string }) {
  const set = new Set(done);
  return (
    <div className="flex items-center justify-center gap-2 text-[12.5px] text-oat/50">
      <Users className="size-3.5" />
      <div className="flex -space-x-1">
        {order.map((id) => (
          <span key={id} title={`${name(id)}${set.has(id) ? " · pronto" : ""}`} className={`size-2.5 rounded-full ring-2 ring-cocoa-1 ${set.has(id) ? "bg-moss" : "bg-cocoa-5"}`} />
        ))}
      </div>
      <span className="tabular-nums">
        {set.size} de {order.length} {label}
      </span>
    </div>
  );
}

/** A vez de responder: carta da mão (cartas/misto) ou escrita livre (livre/misto). */
function Answer({ channelId, g }: { channelId: string; g: GameView }) {
  const mode = String(g.mode);
  const hand = (g.hand as string[]) ?? [];
  const mine = (g.mine as string | null) ?? null;
  const mineCard = (g.mine_card as number | null) ?? null;
  const [text, setText] = useState(mineCard === null && mine ? mine : "");
  const [busy, setBusy] = useState(false);
  const send = async (body: Record<string, unknown>) => {
    setBusy(true);
    try {
      await gameAct(channelId, { action: "responder", ...body });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      {mine && (
        <div className="flex items-center justify-between gap-2 rounded-[12px] bg-moss/10 px-3 py-2 text-[13.5px] text-moss">
          <span className="flex items-center gap-1.5">
            <Check className="size-4" /> Resposta enviada. Dá para trocar até todo mundo responder.
          </span>
          <button type="button" onClick={() => void gameAct(channelId, { action: "desfazer" })} className="press flex items-center gap-1 rounded-[8px] px-2 py-1 font-semibold text-oat/65 hover:bg-cocoa-3">
            <Undo2 className="size-3.5" /> Desfazer
          </button>
        </div>
      )}
      {mode !== "livre" && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {hand.map((c, i) => (
            <button
              key={`${i}-${c}`}
              type="button"
              disabled={busy}
              onClick={() => void send({ card: i })}
              aria-pressed={mineCard === i}
              className={`press min-h-[84px] rounded-[12px] p-3 text-left text-[14px] font-semibold leading-snug transition ${mineCard === i ? "bg-white text-[#111214] shadow-[0_0_0_2px_#eb459e]" : "bg-[#f2f3f5] text-[#111214] hover:-translate-y-0.5"}`}
            >
              {c}
            </button>
          ))}
        </div>
      )}
      {mode !== "cartas" && (
        <div className="flex gap-2">
          <div className="relative flex-1">
            <PenLine className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-oat/40" />
            <input
              className="field h-11 w-full pl-9"
              value={text}
              maxLength={80}
              placeholder={mode === "misto" ? "Ou escreva a sua…" : "Sua resposta mais absurda…"}
              aria-label="Sua resposta"
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && text.trim() && void send({ text: text.trim() })}
            />
          </div>
          <button type="button" disabled={busy || !text.trim()} onClick={() => void send({ text: text.trim() })} className="press rounded-[12px] bg-ember px-4 text-[14px] font-semibold text-white disabled:opacity-50">
            Enviar
          </button>
        </div>
      )}
    </div>
  );
}

/** Votação anônima: todas as respostas, menos a própria, clicáveis. */
function Vote({ channelId, g, prompt, watching }: { channelId: string; g: GameView; prompt: string; watching: boolean }) {
  const entries = (g.entries as Entry[]) ?? [];
  const myVote = (g.my_vote as number | null) ?? null;
  return (
    <div className="flex flex-col gap-2">
      <p className="text-[13px] text-oat/55">{watching ? "Respostas desta rodada:" : "Qual é a melhor? Ninguém sabe quem escreveu (e não vale votar na sua)."}</p>
      {entries.map((e, i) => (
        <button
          key={i}
          type="button"
          disabled={watching || e.mine}
          onClick={() => void gameAct(channelId, { action: "votar", card: i })}
          aria-pressed={myVote === i}
          className={`press rounded-[14px] px-4 py-3 text-left text-[16px] leading-snug transition ${myVote === i ? "bg-cocoa-3 shadow-[0_0_0_2px_#eb459e]" : "bg-cocoa-2 hover:bg-cocoa-3"} ${e.mine ? "cursor-default opacity-55" : ""}`}
        >
          <Filled prompt={prompt} answer={e.text} />
          {e.mine && <span className="ml-2 text-[12px] text-oat/45">(a sua)</span>}
        </button>
      ))}
    </div>
  );
}

/** Depois do voto: quem escreveu cada uma e quantos votos levou. */
function Result({ g, prompt, me, name }: { g: GameView; prompt: string; me: string; name: (id: string) => string }) {
  const entries = [...((g.entries as Entry[]) ?? [])].sort((a, b) => (b.votes ?? 0) - (a.votes ?? 0));
  const top = entries[0]?.votes ?? 0;
  return (
    <div className="flex flex-col gap-2">
      {entries.map((e, i) => {
        const best = top > 0 && e.votes === top;
        return (
          <div key={i} className={`pop-in rounded-[14px] px-4 py-3 ${best ? "bg-[#eb459e]/10 shadow-[inset_0_0_0_1px_rgba(235,69,158,.35)]" : "bg-cocoa-2"}`}>
            <p className="text-[16px] leading-snug">
              <Filled prompt={prompt} answer={e.text} />
            </p>
            <div className="mt-1.5 flex items-center justify-between text-[12.5px] text-oat/55">
              <span className="flex items-center gap-1">
                {best && <Crown className="size-3.5 text-honey" />}
                {e.by === me ? "Você" : e.by ? name(e.by) : "Alguém"}
              </span>
              <span className="tabular-nums">
                {e.votes ?? 0} {e.votes === 1 ? "voto" : "votos"}
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
}
