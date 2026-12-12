"use client";

import { useEffect, useRef, useState } from "react";
import { ThumbsDown } from "lucide-react";
import { gameAct, type GameView } from "../minigames";

/* Stop: preenche as categorias com a letra sorteada; depois do STOP, a turma confere as respostas. */

type Row = { player: string; answers: string[]; down: string[][]; auto: boolean[]; valid: boolean[] };

export function StopView({ channelId, g, me, name }: { channelId: string; g: GameView; me: string; name: (id: string) => string }) {
  const cats = (g.cats as string[]) ?? [];
  const letter = String(g.letter ?? "");
  const mine = (g.mine as string[] | null) ?? null;
  const filled = (g.filled as Record<string, number>) ?? {};
  const table = (g.table as Row[] | null) ?? null;
  const gained = (g.gained as Record<string, number> | null) ?? null;
  const stopper = (g.stopper as string | null) ?? null;
  const watching = !!g.watching;
  const round = Number(g.round) || 1;

  // rascunho local: manda para o servidor aos poucos (o servidor só mostra para os outros depois do STOP)
  const [draft, setDraft] = useState<string[]>(() => mine ?? cats.map(() => ""));
  const key = `${round}-${letter}-${cats.length}`;
  const [draftKey, setDraftKey] = useState(key);
  if (draftKey !== key) {
    setDraftKey(key);
    setDraft(mine ?? cats.map(() => ""));
  }
  const timer = useRef<number | null>(null);
  useEffect(() => () => void (timer.current && window.clearTimeout(timer.current)), []);
  const send = (next: string[]) => {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void gameAct(channelId, { action: "respostas", answers: next }), 450);
  };
  const edit = (i: number, v: string) => {
    const next = draft.map((x, j) => (j === i ? v : x));
    setDraft(next);
    send(next);
  };
  const complete = draft.every((x) => x.trim().length > 0);
  const startsOk = (v: string) => !v || v.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().startsWith(letter);

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4">
      <div className="flex items-center justify-center gap-4">
        <span className="grid size-12 shrink-0 place-items-center rounded-[14px] bg-ember font-display text-[30px] font-bold text-white sm:size-16 sm:rounded-[18px] sm:text-[40px]">{letter}</span>
        <div>
          <p className="font-display text-[20px] font-semibold">
            Rodada {round} de {String(g.rounds)}
          </p>
          <p className="text-[13px] text-oat/55">
            {g.phase === "play"
              ? stopper
                ? `${stopper === me ? "Você" : name(stopper)} gritou STOP! Termine a palavra…`
                : "Tudo começando com essa letra. Quem terminar primeiro grita STOP."
              : g.phase === "vote"
                ? "Confiram: toque no polegar para derrubar uma resposta que não vale."
                : g.phase === "result"
                  ? "Pontos da rodada. A próxima já vem."
                  : "Fim de jogo."}
          </p>
        </div>
      </div>

      {g.phase === "play" && (
        <>
          {watching ? (
            <p className="text-center text-[13.5px] text-oat/55">Você está assistindo. Entra na próxima partida.</p>
          ) : (
            <div className="grid grid-cols-2 gap-x-2 gap-y-1.5">
              {cats.map((c, i) => (
                <label key={c} className="block">
                  <span className="mb-0.5 block truncate text-[12px] font-semibold text-oat/55">{c}</span>
                  <input
                    value={draft[i] ?? ""}
                    onChange={(e) => edit(i, e.target.value)}
                    maxLength={40}
                    autoComplete="off"
                    className={`h-10 w-full rounded-[10px] bg-cocoa-3 px-3 text-[15px] outline-none ring-1 focus:ring-ember ${startsOk(draft[i] ?? "") ? "ring-transparent" : "ring-rust"}`}
                    placeholder={`${letter}…`}
                  />
                </label>
              ))}
            </div>
          )}
          <div className="flex flex-wrap items-center justify-center gap-1.5">
            {Object.entries(filled).map(([id, n]) => (
              <span key={id} className="rounded-full bg-cocoa-3 px-2.5 py-1 text-[12.5px] text-oat/70">
                {id === me ? "Você" : name(id)} <b className="tabular-nums">{n}/{cats.length}</b>
              </span>
            ))}
          </div>
          {!watching && !stopper && (
            <div className="sticky bottom-0 -mx-1 flex justify-center bg-gradient-to-t from-cocoa-0 from-60% to-transparent px-1 pb-1 pt-4">
              <button
                type="button"
                disabled={!complete}
                onClick={() => {
                  if (timer.current) window.clearTimeout(timer.current);
                  void gameAct(channelId, { action: "stop", answers: draft });
                }}
                className="press rounded-[14px] bg-rust px-8 py-3 font-display text-[22px] font-bold text-white disabled:opacity-35"
              >
                STOP!
              </button>
            </div>
          )}
        </>
      )}

      {gained && (
        <div className="flex flex-wrap justify-center gap-1.5">
          {Object.entries(gained)
            .sort((a, b) => b[1] - a[1])
            .map(([id, n]) => (
              <span key={id} className="rounded-full bg-cocoa-3 px-3 py-1 text-[13.5px]">
                {id === me ? "Você" : name(id)} <b className="text-ember-2">+{n}</b>
              </span>
            ))}
        </div>
      )}

      {table && g.phase !== "play" && (
        <div className="space-y-2">
          {cats.map((c, i) => (
            <div key={c} className="rounded-[14px] bg-cocoa-3 p-3">
              <p className="mb-1.5 text-[12.5px] font-semibold text-oat/55">{c}</p>
              <div className="flex flex-wrap gap-1.5">
                {table.map((r) => {
                  const ans = r.answers[i];
                  const votes = r.down[i]?.length ?? 0;
                  const iVoted = r.down[i]?.includes(me);
                  const ok = r.valid[i];
                  return (
                    <span key={r.player} className={`flex items-center gap-1.5 rounded-full py-1 pl-3 pr-1 text-[13.5px] ${ok ? "bg-cocoa-1" : "bg-cocoa-1/50 text-oat/40"}`}>
                      <span className="text-oat/45">{r.player === me ? "Você" : name(r.player)}:</span>
                      <span className={ok ? "" : "line-through"}>{ans || "—"}</span>
                      {r.auto[i] && <span className="text-[11px] text-rust">não começa com {letter}</span>}
                      {g.phase === "vote" && ans && !r.auto[i] && r.player !== me && !watching ? (
                        <button
                          type="button"
                          onClick={() => void gameAct(channelId, { action: "derrubar", target: r.player, card: i })}
                          aria-pressed={iVoted}
                          title={iVoted ? "Tirar meu voto" : "Derrubar essa resposta"}
                          className={`press flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[12px] ${iVoted ? "bg-rust text-white" : "text-oat/50 hover:bg-cocoa-4"}`}
                        >
                          <ThumbsDown className="size-3.5" />
                          {votes > 0 && <span className="tabular-nums">{votes}</span>}
                        </button>
                      ) : (
                        <span className="w-1" />
                      )}
                    </span>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="sticky bottom-0 -mx-1 flex justify-center gap-2 bg-gradient-to-t from-cocoa-0 from-60% to-transparent px-1 pb-1 pt-4 empty:hidden">
        {(g.phase === "vote" || g.phase === "result") && g.host_id === me && (
          <button type="button" onClick={() => void gameAct(channelId, { action: "proxima" })} className="press rounded-[12px] bg-cocoa-3 px-4 py-2 text-[14px] font-semibold hover:bg-cocoa-4">
            {g.phase === "vote" ? "Fechar conferência" : "Próxima rodada"}
          </button>
        )}
        {g.phase === "end" && (
          <button type="button" onClick={() => void gameAct(channelId, { action: "nova" })} className="press rounded-[12px] bg-ember px-5 py-2 font-semibold text-white">
            Nova partida
          </button>
        )}
      </div>
    </div>
  );
}
