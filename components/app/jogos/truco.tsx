"use client";

import { useState } from "react";
import { gameAct, type GameView } from "../minigames";
import { CardBack, Felt, PlayingCard, SeatBadge, seatAt } from "./mesa";
import { withNames } from "./sem-piedade";

/* Truco: a mesa (quem jogou o quê), o placar "nós x eles" e a sua mão. */

type Card = { id: number; r: string; s: string; power?: number };
type Played = { by: string; hidden: boolean; card: Card | null };
type Ask = { team: number; by: string; word: string; to: number; next_word: string | null; mine: boolean };

const up = (w: string) => `${w.toUpperCase()}!`;

export function TrucoView({ channelId, g, me, name }: { channelId: string; g: GameView; me: string; name: (id: string) => string }) {
  const seats = (g.seats as string[]) ?? [];
  const points = (g.points as [number, number]) ?? [0, 0];
  const myTeam = (g.my_team as number | null) ?? null;
  const hand = (g.hand as Card[] | null) ?? null;
  const table = (g.table as Played[]) ?? [];
  const last = (g.last as { cards: Played[]; team: number | null } | null) ?? null;
  const rounds = (g.rounds as number[]) ?? [];
  const counts = (g.counts as Record<string, number>) ?? {};
  const turn = (g.turn as string | null) ?? null;
  const ask = (g.ask as Ask | null) ?? null;
  const vira = (g.vira as Card | null) ?? null;
  const partner = (g.partner as { id: string; hand: Card[] } | null) ?? null;
  const onzeTeam = (g.onze_team as number | null) ?? null;
  const winnerTeam = (g.winner_team as number | null) ?? null;
  const result = (g.result as { team: number | null; value: number } | null) ?? null;
  const events = (g.events as string[]) ?? [];
  const value = Number(g.value) || 1;
  const mineIdx = seats.indexOf(me);
  const myTurn = turn === me;
  const [covered, setCovered] = useState(false);

  // espectador vê "time A x time B"; quem joga vê "nós x eles"
  const us = myTeam ?? 0;
  const teamName = (t: number) =>
    myTeam === null
      ? seats
          .filter((_, i) => i % 2 === t)
          .map(name)
          .join(" e ")
      : t === myTeam
        ? "Nós"
        : "Eles";
  const shown = table.length ? table : (last?.cards ?? []);
  const fading = !table.length && !!last;

  const send = (body: Record<string, unknown>) => void gameAct(channelId, body);
  const play = (c: Card) => {
    if (!myTurn) return;
    send({ action: covered && g.can_hide ? "esconder" : "jogar", card: c.id });
    setCovered(false);
  };

  return (
    <div className="mx-auto flex h-full max-w-[820px] flex-col gap-3">
      {/* placar */}
      <div className="flex items-center justify-center gap-3">
        <Score label={teamName(us)} n={points[us]} hot={turn !== null && seats.indexOf(turn) % 2 === us} />
        <div className="flex flex-col items-center">
          <span className="rounded-full bg-ember/20 px-2.5 py-0.5 text-[12.5px] font-bold text-ember-2">Vale {value}</span>
          <span className="mt-1 flex gap-1" aria-label="Rodadas desta mão">
            {[0, 1, 2].map((i) => (
              <span
                key={i}
                className={`size-2.5 rounded-full ${rounds[i] === undefined ? "bg-cocoa-4" : rounds[i] === -1 ? "bg-oat/40" : rounds[i] === us ? "bg-moss" : "bg-rust"}`}
              />
            ))}
          </span>
        </div>
        <Score label={teamName(1 - us)} n={points[1 - us]} hot={turn !== null && seats.indexOf(turn) % 2 !== us} />
      </div>

      <Felt className="mt-3 aspect-square max-h-[min(46vh,420px)] sm:aspect-[16/10] sm:max-h-[min(58vh,520px)]">
        {/* vira e monte, num canto do feltro (o meio é das cartas jogadas) */}
        <div className="absolute left-[76%] top-[72%] flex -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-1">
          {vira ? (
            <div className="flex items-center">
              <CardBack size="sm" className="-mr-5 rotate-[-8deg]" />
              <PlayingCard rank={vira.r} suit={vira.s} deck="truco" size="sm" className="rotate-[6deg]" />
            </div>
          ) : (
            <span className="rounded-full bg-black/30 px-3 py-1 text-[12px] font-semibold text-white/60">Truco mineiro</span>
          )}
          {g.manilha ? <span className="text-[11.5px] font-semibold text-white/55">Manilha: {String(g.manilha)}</span> : null}
        </div>

        {/* lugares e as cartas jogadas na frente de cada um */}
        {seats.map((id, i) => {
          const pos = seatAt(i, seats.length, mineIdx, 42, 41);
          const spot = seatAt(i, seats.length, mineIdx, 22, 20);
          const t = shown.find((x) => x.by === id);
          const mine = id === me;
          return (
            <div key={id}>
              {t && (
                <span className={`absolute -translate-x-1/2 -translate-y-1/2 transition-opacity ${fading ? "opacity-55" : "pop-in"}`} style={{ left: spot.left, top: spot.top }}>
                  {t.card ? <PlayingCard rank={t.card.r} suit={t.card.s} deck="truco" size="md" /> : <CardBack size="md" />}
                </span>
              )}
              <div className="absolute flex w-[96px] -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-0.5" style={{ left: pos.left, top: pos.top }}>
                {!mine && (
                  <div className="-mb-2 flex">
                    {Array.from({ length: counts[id] ?? 0 }, (_, k) => (
                      <CardBack key={k} size="xs" className={k ? "-ml-5" : ""} />
                    ))}
                  </div>
                )}
                <SeatBadge name={name(id)} active={turn === id} />
                <span className={`max-w-full truncate rounded-full px-2 text-[12px] font-semibold ${i % 2 === us ? "bg-moss/85 text-white" : "bg-rust/85 text-white"}`}>
                  {mine ? "Você" : name(id)}
                </span>
              </div>
            </div>
          );
        })}

        {/* pedido de truco */}
        {ask && (
          <div className="pop-in absolute inset-x-[10%] top-1/2 -translate-y-1/2 rounded-[16px] bg-black/75 p-3 text-center backdrop-blur-sm">
            <p className="font-display text-[22px] font-black tracking-wide text-honey">{up(ask.word)}</p>
            <p className="text-[13px] text-white/75">
              {name(ask.by)} pediu. Se aceitar, vale {ask.to}.
            </p>
            {ask.mine ? (
              <div className="mt-2 flex flex-wrap justify-center gap-1.5">
                <button type="button" onClick={() => send({ action: "aceitar" })} className="press rounded-[12px] bg-moss px-4 py-2 text-[14px] font-semibold text-white">
                  Aceitar
                </button>
                <button type="button" onClick={() => send({ action: "correr" })} className="press rounded-[12px] bg-cocoa-4 px-4 py-2 text-[14px] font-semibold text-oat">
                  Correr
                </button>
                {ask.next_word && (
                  <button type="button" onClick={() => send({ action: "aumentar" })} className="press rounded-[12px] bg-ember px-4 py-2 text-[14px] font-black text-white">
                    {up(ask.next_word)}
                  </button>
                )}
              </div>
            ) : (
              <p className="mt-1 text-[12.5px] text-white/50">Esperando o outro time responder…</p>
            )}
          </div>
        )}

        {/* mão de onze */}
        {g.phase === "onze" && (
          <div className="pop-in absolute inset-x-[8%] top-1/2 -translate-y-1/2 rounded-[16px] bg-black/75 p-3 text-center backdrop-blur-sm">
            <p className="font-display text-[18px] font-bold text-honey">Mão de onze</p>
            {onzeTeam === myTeam ? (
              <>
                {partner && (
                  <div className="mt-1.5 flex flex-col items-center gap-1">
                    <span className="text-[12px] text-white/60">Cartas de {name(partner.id)}</span>
                    <div className="flex gap-1">
                      {partner.hand.map((c) => (
                        <PlayingCard key={c.id} rank={c.r} suit={c.s} deck="truco" size="sm" />
                      ))}
                    </div>
                  </div>
                )}
                <div className="mt-2 flex justify-center gap-1.5">
                  <button type="button" onClick={() => send({ action: "onze_jogar" })} className="press rounded-[12px] bg-moss px-4 py-2 text-[14px] font-semibold text-white">
                    Jogar
                  </button>
                  <button type="button" onClick={() => send({ action: "onze_correr" })} className="press rounded-[12px] bg-cocoa-4 px-4 py-2 text-[14px] font-semibold text-oat">
                    Correr
                  </button>
                </div>
              </>
            ) : (
              <p className="text-[13px] text-white/70">O outro time está decidindo se joga.</p>
            )}
          </div>
        )}

        {g.phase === "pausa" && result && (
          <div className="pop-in absolute left-1/2 top-[30%] -translate-x-1/2 rounded-full bg-black/70 px-4 py-1.5 text-[14px] font-semibold text-white">
            {result.team === null ? "Ninguém marcou" : `${teamName(result.team)} ${result.team === myTeam ? "levamos" : "levaram"} ${result.value}`}
          </div>
        )}
      </Felt>

      {winnerTeam !== null && g.phase === "end" ? (
        <div className="flex flex-col items-center gap-2 pb-2">
          <p className="font-display text-[24px] font-bold">{myTeam === null ? `${teamName(winnerTeam)} venceram!` : winnerTeam === myTeam ? "Vocês venceram!" : "Não foi dessa vez."}</p>
          <button type="button" onClick={() => send({ action: "nova" })} className="press rounded-[12px] bg-ember px-5 py-2 font-semibold text-white">
            Nova partida
          </button>
        </div>
      ) : g.phase === "end" ? (
        <div className="flex justify-center pb-2">
          <button type="button" onClick={() => send({ action: "nova" })} className="press rounded-[12px] bg-ember px-5 py-2 font-semibold text-white">
            Nova partida
          </button>
        </div>
      ) : hand ? (
        <div className="flex flex-col items-center gap-2">
          <div className="flex items-end gap-2">
            {hand.map((c) => (
              <button
                key={c.id}
                type="button"
                disabled={!myTurn}
                onClick={() => play(c)}
                className={`press rounded-[10px] transition-transform ${myTurn ? "hover:-translate-y-2" : "cursor-default"}`}
                aria-label={covered ? "Jogar esta carta coberta" : "Jogar esta carta"}
              >
                {covered && myTurn ? <CardBack size="lg" /> : <PlayingCard rank={c.r} suit={c.s} deck="truco" size="lg" dim={!myTurn} />}
              </button>
            ))}
          </div>
          <div className="flex min-h-[40px] items-center gap-2">
            {g.can_raise ? (
              <button type="button" onClick={() => send({ action: "truco" })} className="press rounded-[12px] bg-ember px-5 py-2 font-display text-[16px] font-black tracking-wide text-white shadow-[0_3px_0_#7a2a1a]">
                {up(String(g.next_word ?? "truco"))}
              </button>
            ) : null}
            {myTurn && g.can_hide ? (
              <button type="button" onClick={() => setCovered((x) => !x)} className={`press rounded-[12px] px-3 py-2 text-[13px] font-semibold ${covered ? "bg-oat text-cocoa-0" : "bg-cocoa-3 text-oat/70"}`}>
                {covered ? "Coberta: escolha a carta" : "Jogar coberta"}
              </button>
            ) : null}
            {!myTurn && !ask && g.phase === "play" && turn && <span className="text-[13px] text-oat/50">Vez de {name(turn)}.</span>}
          </div>
        </div>
      ) : (
        <p className="text-center text-[13px] text-oat/50">Você está assistindo. Na próxima partida você pode entrar.</p>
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

function Score({ label, n, hot }: { label: string; n: number; hot?: boolean }) {
  return (
    <div className={`flex min-w-[88px] flex-col items-center rounded-[14px] px-3 py-1 ${hot ? "bg-cocoa-3" : "bg-cocoa-2"}`}>
      <span className="max-w-[130px] truncate text-[12px] font-semibold text-oat/55">{label}</span>
      <span className="font-display text-[26px] font-bold tabular-nums leading-none">{n}</span>
    </div>
  );
}
