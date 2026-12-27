"use client";

import { useState } from "react";
import { gameAct, type GameView } from "../minigames";
import { CardBack, CardSlot, Chips, Felt, PlayingCard, SeatBadge, seatAt } from "./mesa";
import { withNames } from "./sem-piedade";
import { Barra } from "@/components/app/lista";

/* Poker (Texas Hold'em) com fichas de brincadeira: a mesa, as suas cartas e a barra de apostas. */

type Seat = {
  id: string;
  chips: number;
  bet: number;
  in: boolean;
  folded: boolean;
  allin: boolean;
  button: boolean;
  sb: boolean;
  bb: boolean;
  cards: string[] | null;
  hand_name: string | null;
};
type Payout = { to: string; amount: number; hand: string | null };

const card = (c: string, size: "xs" | "sm" | "md" | "lg", glow?: boolean, dim?: boolean) => (
  <PlayingCard key={c} rank={c[0]} suit={c[1]} deck="poker" size={size} glow={glow} dim={dim} />
);

export function PokerView({ channelId, g, me, name }: { channelId: string; g: GameView; me: string; name: (id: string) => string }) {
  const seats = (g.seats as Seat[]) ?? [];
  const board = (g.board as string[]) ?? [];
  const pot = Number(g.pot) || 0;
  const toAct = (g.to_act as string | null) ?? null;
  const hole = (g.hole as string[] | null) ?? null;
  const owe = Number(g.owe) || 0;
  const minTo = (g.min_to as number | null) ?? null;
  const maxTo = (g.max_to as number | null) ?? null;
  const myBet = Number(g.my_bet) || 0;
  const current = Number(g.current) || 0;
  const blinds = (g.blinds as [number, number]) ?? [10, 20];
  const payouts = (g.payouts as Payout[]) ?? [];
  const best = (g.best as Record<string, string[]>) ?? {};
  const winner = (g.winner as string | null) ?? null;
  const events = (g.events as string[]) ?? [];
  const mineIdx = seats.findIndex((s) => s.id === me);
  const mySeat = seats[mineIdx];
  const myTurn = toAct === me && g.phase === "play";
  const showing = g.phase === "show" || g.phase === "end";
  const winCards = new Set(showing ? payouts.flatMap((p) => best[p.to] ?? []) : []);

  // o valor escolhido volta ao mínimo a cada vez nova (vez, rua ou aposta mudou)
  const key = `${minTo}-${toAct}-${String(g.street)}-${current}`;
  const [pick, setPick] = useState<{ key: string; v: number } | null>(null);
  const to = pick && pick.key === key ? pick.v : (minTo ?? 0);
  const setTo = (v: number) => setPick({ key, v });

  const send = (action: string, amount?: number) => void gameAct(channelId, amount ? { action, amount } : { action });
  const clamp = (n: number) => Math.max(minTo ?? 0, Math.min(maxTo ?? 0, Math.round(n)));
  const raiseWord = current > 0 ? "Aumentar para" : "Apostar";

  return (
    <div className="mx-auto flex h-full max-w-[860px] flex-col gap-3 pt-5">
      <Felt className="aspect-[5/6] max-h-[min(52vh,460px)] sm:aspect-[16/10] sm:max-h-[min(64vh,560px)]">
        {/* centro: blinds, mesa e pote */}
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-[18%]">
          <p className="text-[11.5px] font-semibold uppercase tracking-wide text-white/45">
            Mão {String(g.hand_no ?? 1)} · blinds {blinds[0]}/{blinds[1]}
          </p>
          <div className="flex gap-1 sm:gap-1.5">
            {Array.from({ length: 5 }, (_, i) => (board[i] ? card(board[i], "sm", winCards.has(board[i])) : <CardSlot key={i} size="sm" />))}
          </div>
          <Chips amount={pot} className="text-[13px]" />
        </div>

        {/* lugares em volta */}
        {seats.map((s, i) => {
          const pos = seatAt(i, seats.length, mineIdx);
          const bet = seatAt(i, seats.length, mineIdx, 27, 24);
          const won = payouts.find((p) => p.to === s.id);
          const mine = s.id === me;
          const out = s.chips === 0 && (!s.in || g.phase === "end");
          return (
            <div key={s.id}>
              {s.bet > 0 && g.phase === "play" && (
                <span className="absolute -translate-x-1/2 -translate-y-1/2" style={{ left: bet.left, top: bet.top }}>
                  <Chips amount={s.bet} />
                </span>
              )}
              <div className="absolute flex w-[92px] -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-0.5 sm:w-[120px]" style={{ left: pos.left, top: pos.top }}>
                {/* cartas: as dos outros viradas; no showdown, abertas */}
                {!mine && s.in && !s.folded && (
                  <div className="-mb-3 flex">
                    {s.cards ? s.cards.map((c) => card(c, "xs", winCards.has(c))) : [<CardBack key="a" size="xs" />, <CardBack key="b" size="xs" className="-ml-4" />]}
                  </div>
                )}
                <div className="relative">
                  <SeatBadge name={name(s.id)} active={toAct === s.id} faded={s.folded || out} />
                  {s.button && <span className="absolute -right-2 -top-1 grid size-5 place-items-center rounded-full bg-white text-[10px] font-black text-black shadow">D</span>}
                </div>
                <span className={`max-w-full truncate rounded-full px-2 text-[12px] font-semibold ${mine ? "bg-honey/90 text-black" : "bg-black/50 text-white"}`}>{mine ? "Você" : name(s.id)}</span>
                <span className="text-[11.5px] font-bold tabular-nums text-white/80">
                  {out ? "fora" : s.allin ? "ALL-IN" : s.folded ? "desistiu" : s.chips.toLocaleString("pt-BR")}
                </span>
                {won && showing && (
                  <span className="pop-in rounded-full bg-honey px-2 text-[11.5px] font-bold text-black">
                    +{won.amount}
                    {won.hand ? ` · ${won.hand}` : ""}
                  </span>
                )}
                {!won && s.hand_name && showing && <span className="text-[11px] text-white/60">{s.hand_name}</span>}
              </div>
            </div>
          );
        })}
      </Felt>

      {/* sua mão e as apostas */}
      {winner ? (
        <div className="flex flex-col items-center gap-2 pb-2">
          <p className="font-display text-[24px] font-bold">{winner === me ? "Você ficou com todas as fichas!" : `${name(winner)} ficou com todas as fichas!`}</p>
          <button type="button" onClick={() => send("nova")} className="press rounded-[12px] bg-ember px-5 py-2 font-semibold text-white">
            Nova partida
          </button>
        </div>
      ) : hole && mySeat ? (
        <div className="flex flex-col items-center gap-2">
          <div className="flex items-end gap-3">
            <div className="flex gap-1.5">{hole.map((c) => card(c, "lg", winCards.has(c), mySeat.folded))}</div>
            {typeof g.my_hand === "string" && !mySeat.folded && <span className="mb-1 rounded-full bg-cocoa-3 px-2.5 py-0.5 text-[12.5px] font-semibold text-oat/75">{g.my_hand}</span>}
          </div>
          {myTurn && minTo !== null && maxTo !== null ? (
            <div className="pop-in w-full max-w-[560px] rounded-[16px] bg-cocoa-2 p-2.5">
              <div className="grid grid-cols-3 gap-1.5">
                <button type="button" onClick={() => send("desistir")} className="press rounded-[12px] bg-cocoa-4 py-2.5 text-[14px] font-semibold text-oat/80">
                  Desistir
                </button>
                {owe > 0 ? (
                  <button type="button" onClick={() => send("pagar")} className="press rounded-[12px] bg-moss/80 py-2.5 text-[14px] font-semibold text-white">
                    Pagar {owe}
                  </button>
                ) : (
                  <button type="button" onClick={() => send("passar")} className="press rounded-[12px] bg-moss/80 py-2.5 text-[14px] font-semibold text-white">
                    Passar
                  </button>
                )}
                <button
                  type="button"
                  disabled={maxTo <= current}
                  onClick={() => (to >= maxTo ? send("allin") : send("apostar", to))}
                  className="press rounded-[12px] bg-ember py-2.5 text-[14px] font-semibold text-white disabled:opacity-40"
                >
                  {to >= maxTo ? "All-in" : `${raiseWord} ${to}`}
                </button>
              </div>
              {maxTo > current && minTo < maxTo && (
                <div className="mt-2 flex items-center gap-2">
                  <Barra
                    min={minTo}
                    max={maxTo}
                    step={blinds[1] / 2}
                    value={to}
                    onChange={(e) => setTo(clamp(Number(e.target.value)))}
                    className="min-w-0 flex-1 text-oat"
                    aria-label="Valor da aposta"
                  />
                  {[
                    ["½ pote", myBet + owe + Math.round((pot + owe) / 2)],
                    ["Pote", myBet + owe + pot + owe],
                    ["Tudo", maxTo],
                  ].map(([label, v]) => (
                    <button key={label} type="button" onClick={() => setTo(clamp(Number(v)))} className="press shrink-0 rounded-full bg-cocoa-3 px-2.5 py-1 text-[12px] font-semibold text-oat/70">
                      {label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <p className="text-[13px] text-oat/50">
              {mySeat.folded ? "Você desistiu desta mão." : g.phase === "show" ? "Próxima mão já já…" : toAct ? `Vez de ${name(toAct)}.` : ""}
            </p>
          )}
        </div>
      ) : (
        <p className="text-center text-[13px] text-oat/50">{mySeat ? "Você ficou sem fichas: agora é só torcer." : "Você está assistindo. Na próxima partida você entra."}</p>
      )}

      {events.length > 0 && (
        <ul className="mx-auto w-full max-w-[560px] space-y-0.5 text-center text-[12.5px] text-oat/45">
          {events.slice(-2).map((e, i) => (
            <li key={`${i}-${e}`}>{withNames(e, name)}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
