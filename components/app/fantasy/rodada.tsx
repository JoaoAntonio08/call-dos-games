"use client";

/* Acompanhar a rodada: todos os jogos com placar, relógio, gols (com autor e minuto) e cartões.
   Atualiza sozinho enquanto tem jogo rolando. Os seus jogadores aparecem destacados. */

import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { api, errorText } from "@/lib/api";
import type { Team } from "@/lib/fantasy";
import { Crest } from "./campo";

type Lance = { kind: "gol" | "gol_contra" | "amarelo" | "vermelho"; minute: number | null; side: "home" | "away" | null; penalty: boolean; player: number | null; name: string | null };
type Side = { team: number | null; name: string; goals: number | null };
type Jogo = { id: string; kickoff: string; status: string; state: string; clock: string; home: Side; away: Side; events: Lance[] };
type Rodada = { round: number | null; current: number | null; rounds: number[]; matches: Jogo[]; teams: Team[] };

const LIVE_EVERY = 30_000;

function when(iso: string) {
  const d = new Date(iso);
  const day = d.toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit" });
  return `${day} · ${d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`;
}

function Mark({ kind }: { kind: Lance["kind"] }) {
  if (kind === "amarelo") return <span className="inline-block h-3 w-2 shrink-0 rounded-[2px] bg-honey" aria-label="Cartão amarelo" />;
  if (kind === "vermelho") return <span className="inline-block h-3 w-2 shrink-0 rounded-[2px] bg-rust" aria-label="Cartão vermelho" />;
  return (
    <span className="shrink-0 text-[12px] leading-none" aria-label={kind === "gol_contra" ? "Gol contra" : "Gol"}>
      ⚽
    </span>
  );
}

function LanceRow({ l, mine, right }: { l: Lance; mine: boolean; right?: boolean }) {
  const label = l.name ?? (l.kind === "gol" || l.kind === "gol_contra" ? "Gol" : "Cartão");
  return (
    <li className={`flex items-center gap-1.5 text-[12.5px] ${right ? "flex-row-reverse text-right" : ""} ${mine ? "font-semibold text-ember-2" : "text-oat/70"}`}>
      <Mark kind={l.kind} />
      <span className="tabular-nums text-oat/45">{l.minute !== null ? `${l.minute}'` : ""}</span>
      <span className="min-w-0 truncate">
        {label}
        {l.penalty && <span className="text-oat/45"> (pên.)</span>}
        {l.kind === "gol_contra" && <span className="text-oat/45"> (contra)</span>}
      </span>
    </li>
  );
}

function MatchCard({ m, teams, mine }: { m: Jogo; teams: Map<number, Team>; mine: Set<number> }) {
  const home = m.home.team !== null ? teams.get(m.home.team) : undefined;
  const away = m.away.team !== null ? teams.get(m.away.team) : undefined;
  const live = m.state === "in";
  const off = m.state === "postponed" || m.state === "canceled";
  const started = live || m.state === "post";
  const mineHere = m.events.some((e) => e.player !== null && mine.has(e.player));
  const name = (s: Side, t?: Team) => t?.short || t?.name || s.name;
  return (
    <article className={`rounded-[16px] bg-cocoa-2 p-3.5 ${live ? "ring-1 ring-rust/40" : ""} ${mineHere ? "shadow-[inset_3px_0_0_var(--color-ember)]" : ""}`}>
      <div className="mb-2 flex items-center justify-between text-[11.5px] font-semibold">
        {live ? (
          <span className="flex items-center gap-1.5 text-rust">
            <span className="size-2 animate-pulse rounded-full bg-rust" aria-hidden />
            AO VIVO{m.clock ? ` · ${m.clock}` : ""}
          </span>
        ) : (
          <span className="text-oat/45">{off ? (m.state === "postponed" ? "Adiado" : "Cancelado") : m.state === "post" ? "Encerrado" : when(m.kickoff)}</span>
        )}
        {m.state === "post" && <span className="text-oat/35">{when(m.kickoff).split(" · ")[0]}</span>}
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <Crest team={home} size={28} />
          <span className="truncate text-[14.5px] font-semibold">{name(m.home, home)}</span>
        </div>
        <div className={`rounded-[10px] px-2.5 py-1 text-center font-display text-[20px] font-semibold tabular-nums ${live ? "bg-rust/15" : "bg-cocoa-3"}`}>
          {started ? `${m.home.goals ?? 0} × ${m.away.goals ?? 0}` : <span className="text-[14px] text-oat/50">×</span>}
        </div>
        <div className="flex min-w-0 flex-row-reverse items-center gap-2">
          <Crest team={away} size={28} />
          <span className="truncate text-right text-[14.5px] font-semibold">{name(m.away, away)}</span>
        </div>
      </div>
      {m.events.length > 0 && (
        <div className="mt-2.5 grid grid-cols-2 gap-x-3 border-t border-oat/[0.06] pt-2">
          <ul className="space-y-1">
            {m.events.filter((e) => e.side === "home").map((e, i) => (
              <LanceRow key={i} l={e} mine={e.player !== null && mine.has(e.player)} />
            ))}
          </ul>
          <ul className="space-y-1">
            {m.events.filter((e) => e.side === "away").map((e, i) => (
              <LanceRow key={i} l={e} right mine={e.player !== null && mine.has(e.player)} />
            ))}
          </ul>
        </div>
      )}
    </article>
  );
}

export function RoundPanel({ comp, mine }: { comp: string; mine: Set<number> }) {
  const [pick, setPick] = useState<number | null>(null);
  const [data, setData] = useState<Rodada | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    let timer = 0;
    const load = () =>
      api<Rodada>(`/fantasy/${comp}/rodada${pick !== null ? `?r=${pick}` : ""}`).then(
        (d) => {
          if (!alive) return;
          setData(d);
          setError("");
          // atualiza sozinho só enquanto tem jogo rolando ou prestes a começar
          const soon = d.matches.some((m) => m.state === "in" || (m.state === "pre" && Math.abs(new Date(m.kickoff).getTime() - Date.now()) < 15 * 60_000));
          if (soon) timer = window.setTimeout(load, LIVE_EVERY);
        },
        (e) => alive && setError(errorText(e)),
      );
    void load();
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [comp, pick]);

  const teams = useMemo(() => new Map<number, Team>((data?.teams ?? []).map((t) => [t.id, t])), [data]);
  if (error) return <p className="text-[14px] text-ember-2">{error}</p>;
  if (!data) return <p className="py-8 text-center text-[13px] text-oat/40">Carregando a rodada…</p>;
  if (data.round === null) return <p className="py-8 text-center text-[14px] text-oat/50">Ainda sem jogos deste campeonato.</p>;

  const idx = data.rounds.indexOf(data.round);
  const go = (d: number) => setPick(data.rounds[idx + d] ?? data.round);
  const live = data.matches.filter((m) => m.state === "in").length;
  const scorers = data.matches.flatMap((m) => m.events.filter((e) => e.kind === "gol" && e.player !== null && mine.has(e.player)).map((e) => e.name ?? "Seu jogador"));

  return (
    <section>
      <div className="mb-3 flex items-center gap-2">
        <button type="button" onClick={() => go(-1)} disabled={idx <= 0} aria-label="Rodada anterior" className="press grid size-9 place-items-center rounded-[10px] text-oat/60 hover:bg-cocoa-3 hover:text-oat disabled:opacity-30">
          <ChevronLeft className="size-5" />
        </button>
        <div className="min-w-0 flex-1 text-center">
          <p className="font-display text-[19px] font-semibold">Rodada {data.round}</p>
          <p className="text-[12px] text-oat/45">
            {live > 0 ? `${live} ${live === 1 ? "jogo rolando" : "jogos rolando"} · atualiza sozinho` : data.round === data.current ? "rodada atual" : data.round < (data.current ?? 0) ? "já jogada" : "ainda vai acontecer"}
          </p>
        </div>
        <button type="button" onClick={() => go(1)} disabled={idx >= data.rounds.length - 1} aria-label="Próxima rodada" className="press grid size-9 place-items-center rounded-[10px] text-oat/60 hover:bg-cocoa-3 hover:text-oat disabled:opacity-30">
          <ChevronRight className="size-5" />
        </button>
      </div>
      {scorers.length > 0 && (
        <p className="mb-3 rounded-[12px] bg-ember/15 px-3.5 py-2 text-[13.5px]">
          <span className="font-semibold text-ember-2">Do seu time, marcaram: </span>
          {scorers.join(", ")}
        </p>
      )}
      <div className="grid grid-cols-1 items-start gap-2.5 md:grid-cols-2">
        {data.matches.map((m) => (
          <MatchCard key={m.id} m={m} teams={teams} mine={mine} />
        ))}
      </div>
      <p className="mt-3 text-center text-[11.5px] text-oat/35">Placar e lances da ESPN; a rodada vem do football-data.org.</p>
    </section>
  );
}
