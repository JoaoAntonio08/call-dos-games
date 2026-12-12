"use client";

import { useState } from "react";
import { ArrowLeftRight, Ban, CornerUpLeft, Layers, Sparkles, Undo2 } from "lucide-react";
import { gameAct, type GameView } from "../minigames";

/* Sem Piedade: a mesa (quem tem quantas cartas, a carta de cima, a pilha) e a sua mão. */

type Card = { id: number; color: string; kind: string; n?: number; ok?: boolean };

export const SP_COLORS: Record<string, string> = {
  vermelho: "#e5484d",
  amarelo: "#e9a919",
  verde: "#2f9e64",
  azul: "#3b6fe0",
};
const COLOR_NAMES: [string, string][] = [
  ["vermelho", "Vermelho"],
  ["amarelo", "Amarelo"],
  ["verde", "Verde"],
  ["azul", "Azul"],
];

function face(c: Card): { big: React.ReactNode; small: string } {
  switch (c.kind) {
    case "n":
      return { big: String(c.n), small: String(c.n) };
    case "skip":
      return { big: <Ban />, small: "⊘" };
    case "rev":
      return { big: <ArrowLeftRight />, small: "⇄" };
    case "d2":
      return { big: "+2", small: "+2" };
    case "d4":
      return { big: "+4", small: "+4" };
    case "r2":
      return {
        big: (
          <span className="flex items-center gap-0.5">
            <Undo2 className="!size-[0.7em]" />2
          </span>
        ),
        small: "↩2",
      };
    case "r4":
      return {
        big: (
          <span className="flex items-center gap-0.5">
            <Undo2 className="!size-[0.7em]" />4
          </span>
        ),
        small: "↩4",
      };
    case "d99":
      return { big: "+99", small: "+99" };
    default:
      return { big: <Sparkles />, small: "?" };
  }
}

export function SpCard({ c, size = "md", dim, lift }: { c: Card; size?: "sm" | "md" | "lg"; dim?: boolean; lift?: boolean }) {
  const wild = c.kind === "d99" || c.kind === "surp";
  const f = face(c);
  const dims = size === "lg" ? "h-[120px] w-[84px] text-[34px]" : size === "sm" ? "h-[64px] w-[44px] text-[18px]" : "h-[80px] w-[56px] text-[22px] sm:h-[92px] sm:w-[64px] sm:text-[26px]";
  return (
    <span
      className={`relative grid shrink-0 select-none place-items-center overflow-hidden rounded-[12px] font-display font-bold text-white shadow-[0_2px_0_rgba(0,0,0,.35)] ring-1 ring-black/25 transition-transform [&_svg]:size-[1em] ${dims} ${
        dim ? "opacity-40 saturate-50" : ""
      } ${lift ? "-translate-y-2" : ""}`}
      style={{ background: wild ? "#17171b" : (SP_COLORS[c.color] ?? "#555") }}
    >
      {wild ? (
        <span
          aria-hidden
          className="absolute inset-[18%] rounded-full opacity-90"
          style={{ background: `conic-gradient(${SP_COLORS.vermelho} 0 25%, ${SP_COLORS.amarelo} 0 50%, ${SP_COLORS.verde} 0 75%, ${SP_COLORS.azul} 0)` }}
        />
      ) : (
        <span aria-hidden className="absolute inset-[10%] rounded-[45%] border-2 border-white/25" />
      )}
      <span className="relative drop-shadow-[0_1px_1px_rgba(0,0,0,.5)]">{f.big}</span>
      <span className="absolute left-1.5 top-1 text-[11px] leading-none">{f.small}</span>
    </span>
  );
}

function CardBack({ count }: { count: number }) {
  return (
    <span className="relative grid h-[92px] w-[64px] place-items-center rounded-[12px] bg-cocoa-3 ring-1 ring-black/30" title={`${count} cartas na pilha`}>
      <span aria-hidden className="absolute inset-[10%] rounded-[45%] border-2 border-ember/40" />
      <span className="relative px-1 text-center font-display text-[12px] font-bold leading-tight text-ember-2">Sem Piedade</span>
      <span className="absolute -bottom-2 rounded-full bg-cocoa-0 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-oat/70">{count}</span>
    </span>
  );
}

const COLOR_ORDER = ["vermelho", "amarelo", "verde", "azul"];
const KIND_ORDER = ["n", "skip", "rev", "d2", "r2", "d4", "r4", "surp", "d99"];
function rank(c: Card) {
  const color = COLOR_ORDER.indexOf(c.color);
  return (color < 0 ? 9 : color) * 1000 + KIND_ORDER.indexOf(c.kind) * 20 + (c.n ?? 0);
}

/** "<@id>" do registro vira o nome da pessoa. */
export function withNames(text: string, name: (id: string) => string) {
  return text.replace(/<@(\d+)>/g, (_, id: string) => name(id));
}

export function SemPiedadeView({ channelId, g, me, name }: { channelId: string; g: GameView; me: string; name: (id: string) => string }) {
  const order = (g.order as string[]) ?? [];
  const out = new Set((g.out as string[]) ?? []);
  const counts = (g.counts as Record<string, number>) ?? {};
  const raw = (g.hand as Card[] | null) ?? null;
  // mão ordenada por cor e depois pelo valor: fica fácil achar o que serve
  const hand = raw && [...raw].sort((x, y) => rank(x) - rank(y));
  const top = g.top as Card | null;
  const pending = Number(g.pending) || 0;
  const turn = (g.turn as string | null) ?? null;
  const drew = (g.drew as number | null) ?? null;
  const winner = (g.winner as string | null) ?? null;
  const events = (g.events as string[]) ?? [];
  const myTurn = turn === me;
  const [pick, setPick] = useState<{ card: Card; step: "color" | "target" } | null>(null);

  const play = async (c: Card, color?: string, target?: string) => {
    setPick(null);
    await gameAct(channelId, { action: "jogar", card: c.id, color, target });
  };
  const choose = (c: Card) => {
    if (!myTurn || !c.ok) return;
    if (c.kind === "d99" || c.kind === "surp") return setPick({ card: c, step: "color" });
    if (c.kind === "n" && c.n === 7) return setPick({ card: c, step: "target" });
    void play(c);
  };
  const many = (hand?.length ?? 0) > 14;
  const recent = events.slice(-3);

  return (
    <div className="mx-auto flex h-full max-w-3xl flex-col gap-4">
      {/* mesa: quem joga, quantas cartas, de quem é a vez */}
      <div className="flex flex-wrap items-center justify-center gap-1.5">
        {order.map((id) => (
          <span
            key={id}
            className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[13px] ${
              out.has(id) ? "bg-cocoa-3 text-oat/35 line-through" : id === turn ? "bg-oat font-semibold text-cocoa-0" : "bg-cocoa-3 text-oat/80"
            }`}
          >
            <span className="max-w-28 truncate">{id === me ? "Você" : name(id)}</span>
            <span className={`flex items-center gap-0.5 tabular-nums ${id === turn ? "text-cocoa-0/70" : "text-oat/50"}`}>
              <Layers className="size-3" />
              {counts[id] ?? 0}
            </span>
          </span>
        ))}
        <span className="ml-1 text-[12px] text-oat/40" title="Sentido do jogo">
          {Number(g.dir) === 1 ? "→" : "←"}
        </span>
      </div>

      <div className="flex flex-1 flex-col items-center justify-center gap-3">
        <div className="flex items-center gap-6">
          <CardBack count={Number(g.pile) || 0} />
          <span className="relative">
            {top && <SpCard c={top} size="lg" />}
            {/* cor valendo (importa depois de curinga) */}
            <span
              className="absolute -right-2 -top-2 size-5 rounded-full ring-2 ring-cocoa-1"
              style={{ background: SP_COLORS[String(g.color)] ?? "#777" }}
              title={`Cor valendo: ${String(g.color)}`}
            />
          </span>
        </div>
        {pending > 0 && <p className="rounded-full bg-rust/20 px-4 py-1 font-display text-[22px] font-bold text-rust">Pilha +{pending}</p>}
        <div className="min-h-[3.5em] text-center text-[13px] text-oat/55">
          {recent.map((e, i) => (
            <p key={`${events.length}-${i}`} className={i === recent.length - 1 ? "text-oat/80" : ""}>
              {withNames(e, name)}
            </p>
          ))}
        </div>
      </div>

      {winner ? (
        <div className="flex flex-col items-center gap-2 pb-2">
          <p className="font-display text-[24px] font-bold">{winner === me ? "Você venceu!" : `${name(winner)} venceu!`}</p>
          <button type="button" onClick={() => void gameAct(channelId, { action: "nova" })} className="press rounded-[12px] bg-ember px-5 py-2 font-semibold text-white">
            Nova partida
          </button>
          <p className="text-[12px] text-oat/40">Quem estava assistindo entra nesta.</p>
        </div>
      ) : hand === null ? (
        <p className="pb-3 text-center text-[13.5px] text-oat/55">Você está assistindo. Quando esta partida acabar, você entra na próxima.</p>
      ) : (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center justify-center gap-2">
            <span className={`text-[13px] font-semibold ${myTurn ? "text-ember-2" : "text-oat/45"}`}>
              {myTurn
                ? pending
                  ? `Sua vez: responda com uma carta de compra ou compre ${pending}`
                  : drew !== null
                    ? "Jogue a carta que veio ou passe"
                    : "Sua vez"
                : turn
                  ? `Vez de ${name(turn)}`
                  : ""}
            </span>
            {myTurn && drew === null && (
              <button type="button" onClick={() => void gameAct(channelId, { action: "comprar" })} className="press rounded-[10px] bg-cocoa-3 px-3 py-1.5 text-[13px] font-semibold hover:bg-cocoa-4">
                {pending ? `Comprar ${pending}` : "Comprar"}
              </button>
            )}
            {myTurn && drew !== null && (
              <button type="button" onClick={() => void gameAct(channelId, { action: "passar" })} className="press rounded-[10px] bg-cocoa-3 px-3 py-1.5 text-[13px] font-semibold hover:bg-cocoa-4">
                Passar
              </button>
            )}
            <span className="text-[12px] tabular-nums text-oat/40">{hand.length} cartas</span>
          </div>
          <div className="flex overflow-x-auto px-2 pb-2 pt-3">
            <div className="mx-auto flex">
              {hand.map((c, i) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => choose(c)}
                  disabled={!myTurn || !c.ok}
                  aria-label={`Carta ${c.kind === "n" ? c.n : c.kind} ${c.color}`}
                  className={`transition-transform ${i ? (many ? "-ml-10 sm:-ml-8" : "-ml-7 sm:-ml-2") : ""} ${myTurn && c.ok ? "hover:-translate-y-3" : ""}`}
                >
                  <SpCard c={c} dim={myTurn && !c.ok} lift={myTurn && !!c.ok} />
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {pick && (
        <div className="absolute inset-0 z-10 grid place-items-center bg-cocoa-0/70" onClick={() => setPick(null)}>
          <div className="pop-in rounded-[18px] bg-cocoa-0 p-4" onClick={(e) => e.stopPropagation()}>
            {pick.step === "color" ? (
              <>
                <p className="mb-3 text-center font-semibold">Qual cor?</p>
                <div className="grid grid-cols-2 gap-2">
                  {COLOR_NAMES.map(([id, label]) => (
                    <button key={id} type="button" onClick={() => void play(pick.card, id)} className="press h-14 w-28 rounded-[12px] font-semibold text-white" style={{ background: SP_COLORS[id] }}>
                      {label}
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <>
                <p className="mb-3 flex items-center justify-center gap-1.5 font-semibold">
                  <CornerUpLeft className="size-4" /> Trocar de mão com quem?
                </p>
                <div className="flex max-w-xs flex-wrap justify-center gap-1.5">
                  {order
                    .filter((id) => id !== me && !out.has(id))
                    .map((id) => (
                      <button key={id} type="button" onClick={() => void play(pick.card, undefined, id)} className="press rounded-full bg-cocoa-3 px-3 py-1.5 text-[13.5px] hover:bg-cocoa-4">
                        {name(id)} <span className="text-oat/45">· {counts[id] ?? 0}</span>
                      </button>
                    ))}
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
