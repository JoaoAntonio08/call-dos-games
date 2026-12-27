"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Check, ChevronDown, Minus, Plus, Search, X } from "lucide-react";
import { api, errorText } from "@/lib/api";
import { POS_NAME, POS_SHORT, SCOUTS, money, pts, type Game, type Market, type Player, type PlayerHistory, type Pos, type Team } from "@/lib/fantasy";
import { Crest } from "./campo";
import { Lista } from "@/components/app/lista";

/* ------------------------------------------------------------------ */
/* Mercado: filtros fixos no topo, lista que rola dentro do painel.     */
/* No computador fica ao lado do campo; no celular é uma aba.           */
/* ------------------------------------------------------------------ */

type SortKey = "price" | "avg" | "last" | "variation" | "mv";
const COLS: { key: SortKey; label: string; title: string }[] = [
  { key: "price", label: "Preço", title: "Preço agora (e a variação na última rodada)" },
  { key: "avg", label: "Média", title: "Pontos por jogo na temporada" },
  { key: "last", label: "Últ.", title: "Pontos na última rodada" },
  { key: "mv", label: "Mín.", title: "Mínimo de pontos para valorizar na próxima rodada" },
];
const POS_FILTERS: (Pos | "")[] = ["", "GOL", "LAT", "ZAG", "MEI", "ATA", "TEC"];
const STEP = 40;

const value = (p: Player, k: SortKey): number => (k === "avg" ? (p.avg ?? -99) : k === "last" ? (p.last ?? -99) : p[k]);

const plain = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

export function opponentOf(team: number, games: Game[], teams: Map<number, Team>): { team: Team | null; name: string; home: boolean; kickoff: string } | null {
  const g = games.find((x) => x.home_team === team || x.away_team === team);
  if (!g) return null;
  const home = g.home_team === team;
  const other = home ? g.away_team : g.home_team;
  return { team: other !== null ? (teams.get(other) ?? null) : null, name: home ? g.away_name : g.home_name, home, kickoff: g.kickoff };
}

export function MarketList({
  market,
  teams,
  owned,
  pos,
  onPos,
  editable,
  onAdd,
  onRemove,
  cash,
  currency,
  className = "",
}: {
  market: Market;
  teams: Map<number, Team>;
  owned: Set<number>;
  pos: Pos | "";
  onPos: (p: Pos | "") => void;
  editable: boolean;
  onAdd: (p: Player) => void;
  onRemove: (p: Player) => void;
  /** saldo que sobra com o time do jeito que está (preço acima dele fica marcado) */
  cash?: number;
  currency?: string;
  className?: string;
}) {
  const [q, setQ] = useState("");
  const noGame = useCallback((t: number) => market.playing !== null && !market.playing.includes(t), [market.playing]);
  const [team, setTeam] = useState<number | "">("");
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: "price", desc: true });
  const [onlyFits, setOnlyFits] = useState(false);
  // quantos aparecem; volta para o começo quando os filtros mudam
  const filterKey = `${pos}|${team}|${q}|${sort.key}|${sort.desc}|${onlyFits}`;
  const [shownFor, setShownFor] = useState({ key: filterKey, n: STEP });
  const limit = shownFor.key === filterKey ? shownFor.n : STEP;
  const [open, setOpen] = useState<number | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const sentinel = useRef<HTMLDivElement>(null);

  const list = useMemo(() => {
    const words = plain(q).split(/\s+/).filter(Boolean);
    const dir = sort.desc ? -1 : 1;
    return market.players
      .filter((p) => (!pos || p.pos === pos) && (team === "" || p.team === team))
      .filter((p) => !onlyFits || cash === undefined || owned.has(p.id) || p.price <= cash)
      .filter((p) => !words.length || words.every((w) => plain(`${p.name} ${teams.get(p.team)?.name ?? ""}`).includes(w)))
      .sort((a, b) => Number(noGame(a.team)) - Number(noGame(b.team)) || dir * (value(a, sort.key) - value(b, sort.key)) || a.name.localeCompare(b.name));
  }, [market.players, pos, team, q, sort, teams, noGame, onlyFits, cash, owned]);

  const counts = useMemo(() => {
    const c: Partial<Record<Pos | "", number>> = { "": market.players.length };
    for (const p of market.players) c[p.pos] = (c[p.pos] ?? 0) + 1;
    return c;
  }, [market.players]);
  const teamList = useMemo(() => [...teams.values()].sort((a, b) => a.name.localeCompare(b.name)), [teams]);

  // rolou até o fim da lista: mostra mais (sem botão)
  const more = list.length > limit;
  useEffect(() => {
    const el = sentinel.current;
    if (!el || !more) return;
    const io = new IntersectionObserver(
      (es) => {
        if (es.some((e) => e.isIntersecting)) setShownFor({ key: filterKey, n: limit + STEP });
      },
      { root: scroller.current, rootMargin: "300px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [more, limit, filterKey]);

  const sortBy = (key: SortKey) => setSort((s) => (s.key === key ? { key, desc: !s.desc } : { key, desc: key !== "mv" }));
  const changePos = (p: Pos | "") => {
    onPos(p);
    scroller.current?.scrollTo({ top: 0 });
  };

  return (
    <div className={`flex min-h-0 flex-col overflow-hidden rounded-[18px] bg-cocoa-2 ring-1 ring-white/[0.05] ${className}`}>
      {/* filtros: ficam no topo enquanto a lista rola */}
      <div className="shrink-0 space-y-2.5 border-b border-white/[0.05] p-3">
        <div className="flex gap-1 overflow-x-auto pb-0.5 [scrollbar-width:none]">
          {POS_FILTERS.map((p) => (
            <button
              key={p || "todos"}
              type="button"
              onClick={() => changePos(p)}
              className={`press flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-[12.5px] font-semibold transition-colors ${
                p === pos ? "bg-oat text-cocoa-0" : "bg-cocoa-3 text-oat/60 hover:bg-cocoa-4 hover:text-oat/85"
              }`}
            >
              {p ? POS_SHORT[p] : "Todos"}
              <span className={`text-[11px] tabular-nums ${p === pos ? "text-cocoa-0/55" : "text-oat/30"}`}>{counts[p] ?? 0}</span>
            </button>
          ))}
        </div>
        <div className="flex gap-2">
          <label className="flex min-w-0 flex-1 items-center gap-2 rounded-[10px] bg-cocoa-0/60 px-3 py-2 ring-1 ring-white/[0.06] focus-within:ring-ember/60">
            <Search className="size-4 shrink-0 text-oat/40" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Jogador ou time" className="min-w-0 flex-1 bg-transparent text-[14px] outline-none placeholder:text-oat/35" />
            {q && (
              <button type="button" onClick={() => setQ("")} className="text-oat/40 hover:text-oat" aria-label="Limpar busca">
                <X className="size-4" />
              </button>
            )}
          </label>
          <Lista
            value={team}
            onChange={(e) => setTeam(e.target.value ? Number(e.target.value) : "")}
            className="w-[42%] min-w-0 max-w-[190px] rounded-[10px] bg-cocoa-0/60 px-2.5 py-2 text-[13.5px] ring-1 ring-white/[0.06]"
            aria-label="Time"
          >
            <option value="">Todos os times</option>
            {teamList.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </Lista>
        </div>
        {editable && cash !== undefined && (
          <div className="flex items-center justify-between gap-2 text-[12.5px]">
            <span className="text-oat/50">
              Saldo livre:{" "}
              <b className={`tabular-nums ${cash < 0 ? "text-[#ff8f8f]" : "text-oat"}`}>
                {money(cash)} {currency}
              </b>
            </span>
            <button
              type="button"
              onClick={() => setOnlyFits(!onlyFits)}
              className={`press flex items-center gap-1.5 rounded-full px-2.5 py-1 font-semibold ${onlyFits ? "bg-[#3ecf8e]/15 text-[#8fe8bb]" : "text-oat/50 hover:text-oat/80"}`}
              aria-pressed={onlyFits}
            >
              {onlyFits && <Check className="size-3.5" />}
              Só quem cabe no saldo
            </button>
          </div>
        )}
      </div>

      {/* cabeçalho das colunas: clica para ordenar */}
      <div className="grid shrink-0 grid-cols-[minmax(0,1fr)_auto] gap-2 border-b border-white/[0.04] bg-cocoa-2 px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-oat/35 sm:grid-cols-[minmax(0,1fr)_64px_50px_42px_34px] 2xl:grid-cols-[minmax(0,1fr)_64px_50px_42px_42px_34px]">
        <span>{list.length} {list.length === 1 ? "jogador" : "jogadores"}</span>
        {COLS.map((c) => (
          <button
            key={c.key}
            type="button"
            title={c.title}
            onClick={() => sortBy(c.key)}
            className={`hidden items-center justify-end gap-0.5 uppercase hover:text-oat/70 ${c.key === "last" ? "2xl:flex" : "sm:flex"} ${sort.key === c.key ? "text-oat/80" : ""}`}
          >
            {c.label}
            {sort.key === c.key && (sort.desc ? <ArrowDown className="size-3" /> : <ArrowUp className="size-3" />)}
          </button>
        ))}
        {/* no celular, a ordem fica num seletor */}
        <Lista
          value={`${sort.key}:${sort.desc ? "d" : "a"}`}
          onChange={(e) => {
            const [key, d] = e.target.value.split(":");
            setSort({ key: key as SortKey, desc: d === "d" });
          }}
          className="bg-transparent text-right text-[11.5px] font-semibold normal-case tracking-normal text-oat/60 sm:hidden"
          aria-label="Ordenar"
        >
          <option value="price:d">Mais caros</option>
          <option value="price:a">Mais baratos</option>
          <option value="avg:d">Melhor média</option>
          <option value="last:d">Última rodada</option>
          <option value="variation:d">Mais valorizou</option>
          <option value="mv:a">Menor mín. p/ valorizar</option>
        </Lista>
        <span className="hidden sm:block" />
      </div>

      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <ul className="divide-y divide-white/[0.035]">
          {list.slice(0, limit).map((p) => (
            <MarketRow
              key={p.id}
              p={p}
              team={teams.get(p.team) ?? null}
              opp={opponentOf(p.team, market.games, teams)}
              owned={owned.has(p.id)}
              noGame={noGame(p.team)}
              editable={editable}
              tooPricey={editable && cash !== undefined && !owned.has(p.id) && p.price > cash}
              open={open === p.id}
              onToggle={() => setOpen(open === p.id ? null : p.id)}
              onAdd={() => onAdd(p)}
              onRemove={() => onRemove(p)}
              comp={market.comp}
            />
          ))}
        </ul>
        {more && <div ref={sentinel} className="py-4 text-center text-[12px] text-oat/30">carregando mais…</div>}
        {list.length === 0 && <p className="px-4 py-10 text-center text-[14px] text-oat/45">Ninguém com esses filtros.</p>}
      </div>
    </div>
  );
}

function Var({ v }: { v: number }) {
  if (!v) return null;
  return <span className={`text-[11px] font-semibold tabular-nums ${v > 0 ? "text-[#5fd99a]" : "text-[#ff8f8f]"}`}>{(v > 0 ? "▲" : "▼") + money(Math.abs(v))}</span>;
}

const POS_TONE: Record<Pos, string> = {
  GOL: "bg-[#f5b942]/15 text-[#ffd27a]",
  ZAG: "bg-[#4fa3ff]/15 text-[#93c8ff]",
  LAT: "bg-[#4fd1c5]/15 text-[#8ee8de]",
  MEI: "bg-[#a78bfa]/15 text-[#c9b8ff]",
  ATA: "bg-[#ff6b6b]/15 text-[#ffa3a3]",
  TEC: "bg-white/10 text-oat/70",
};

export function PosBadge({ pos }: { pos: Pos }) {
  return <span className={`shrink-0 rounded-[5px] px-1.5 py-px text-[10px] font-bold tracking-wide ${POS_TONE[pos]}`}>{POS_SHORT[pos]}</span>;
}

function MarketRow({
  p,
  team,
  opp,
  owned,
  noGame,
  editable,
  tooPricey,
  open,
  onToggle,
  onAdd,
  onRemove,
  comp,
}: {
  p: Player;
  team: Team | null;
  opp: ReturnType<typeof opponentOf>;
  owned: boolean;
  noGame: boolean;
  editable: boolean;
  tooPricey: boolean;
  open: boolean;
  onToggle: () => void;
  onAdd: () => void;
  onRemove: () => void;
  comp: string;
}) {
  return (
    <li className={`transition-colors ${open ? "bg-cocoa-3" : owned ? "bg-ember/[0.07] hover:bg-ember/[0.11]" : "hover:bg-cocoa-3/60"} ${noGame ? "opacity-55" : ""}`}>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 px-3 py-2 sm:grid-cols-[minmax(0,1fr)_64px_50px_42px_34px] 2xl:grid-cols-[minmax(0,1fr)_64px_50px_42px_42px_34px]">
        <button type="button" onClick={onToggle} className="flex min-w-0 items-center gap-2.5 text-left" aria-expanded={open}>
          <Crest team={team} size={26} />
          <span className="min-w-0">
            <span className="flex items-center gap-1.5">
              <PosBadge pos={p.pos} />
              <span className="truncate text-[14px] font-semibold">{p.name}</span>
              <ChevronDown className={`size-3.5 shrink-0 text-oat/30 transition-transform ${open ? "rotate-180" : ""}`} />
            </span>
            <span className="mt-0.5 block truncate text-[12px] text-oat/45">
              {team?.short || team?.name || ""}
              {opp && (
                <>
                  {" "}
                  <span className="text-oat/30">{opp.home ? "x" : "@"}</span> {opp.team?.short || opp.team?.abbr || opp.name}
                </>
              )}
              {noGame && <span className="ml-1.5 font-semibold text-[#ff9b9b]">sem jogo</span>}
            </span>
            {/* no celular, os números ficam embaixo do nome */}
            <span className="mt-1 flex gap-3 text-[12px] tabular-nums text-oat/55 sm:hidden">
              <span className={tooPricey ? "text-[#ff8f8f]" : ""}>
                <b className={tooPricey ? "" : "text-oat"}>{money(p.price)}</b> <Var v={p.variation} />
              </span>
              <span>
                méd <b className="text-oat/80">{pts(p.avg)}</b>
                {p.games > 0 && <span className="text-oat/35"> ({p.games}j)</span>}
              </span>
              <span>mín {pts(p.mv)}</span>
            </span>
          </span>
        </button>
        <span className="hidden text-right tabular-nums sm:block">
          <span className={`block text-[14px] font-semibold ${tooPricey ? "text-[#ff8f8f]" : ""}`} title={tooPricey ? "Mais caro que o saldo livre" : undefined}>
            {money(p.price)}
          </span>
          <Var v={p.variation} />
        </span>
        <span className="hidden text-right tabular-nums sm:block" title={p.estimated ? "Estimada pelos números da temporada" : undefined}>
          <span className="block text-[14px] text-oat/85">{pts(p.avg)}</span>
          <span className="block text-[10.5px] text-oat/35">{p.games} j</span>
        </span>
        <span className="hidden text-right text-[13.5px] tabular-nums text-oat/70 2xl:block">{pts(p.last)}</span>
        <span className="hidden text-right text-[13.5px] tabular-nums text-oat/55 sm:block">{pts(p.mv)}</span>
        <span className="flex justify-end">
          {editable &&
            (owned ? (
              <button type="button" onClick={onRemove} className="press grid size-8 place-items-center rounded-full bg-[#ff6b6b]/15 text-[#ff8f8f] hover:bg-[#ff6b6b]/25" aria-label={`Vender ${p.name}`} title="Vender">
                <Minus className="size-4" />
              </button>
            ) : noGame ? null : (
              <button type="button" onClick={onAdd} className="press grid size-8 place-items-center rounded-full bg-[#3ecf8e]/15 text-[#5fd99a] hover:bg-[#3ecf8e]/30" aria-label={`Escalar ${p.name}`} title={`Escalar ${POS_NAME[p.pos].toLowerCase()}`}>
                <Plus className="size-4" />
              </button>
            ))}
        </span>
      </div>
      {open && <PlayerCard p={p} comp={comp} />}
    </li>
  );
}

function PlayerCard({ p, comp }: { p: Player; comp: string }) {
  const [hist, setHist] = useState<PlayerHistory | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let alive = true;
    api<PlayerHistory>(`/fantasy/${comp}/jogadores/${p.id}`)
      .then((h) => alive && setHist(h))
      .catch((e) => alive && setError(errorText(e)));
    return () => {
      alive = false;
    };
  }, [comp, p.id]);

  const scouts = SCOUTS.filter((s) => p.scouts[s.key]);
  const per = (n: number) => (n / Math.max(1, p.games)).toLocaleString("pt-BR", { maximumFractionDigits: 2 });
  return (
    <div className="px-3 pb-3.5 pt-1">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat label="média" value={pts(p.avg)} hint={`${p.games} jogos${p.estimated ? " · temporada" : ""}`} />
        <Stat label="em casa" value={pts(p.home_avg)} hint={`${p.home_games} jogos aqui`} />
        <Stat label="fora" value={pts(p.away_avg)} hint={`${p.away_games} jogos aqui`} />
        <Stat label="mín. p/ valorizar" value={pts(p.mv)} hint="na próxima rodada" />
      </div>
      {scouts.length > 0 && (
        <div className="mt-3">
          <p className="label text-oat/40">Por jogo{p.estimated ? " · temporada" : ""}</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {scouts.map((s) => (
              <span key={s.key} className={`rounded-full px-2.5 py-1 text-[12px] tabular-nums ${s.good ? "bg-[#3ecf8e]/10 text-[#8fe8bb]" : "bg-[#ff6b6b]/10 text-[#ffb0b0]"}`} title={`${Math.round(p.scouts[s.key] * 10) / 10} no total`}>
                {s.name}: <b>{per(p.scouts[s.key])}</b>
              </span>
            ))}
          </div>
          {p.estimated && (
            <p className="mt-2 text-[11.5px] text-oat/35">
              Números da temporada inteira. Desarmes{p.pos === "GOL" || p.pos === "ZAG" || p.pos === "LAT" ? " e jogos sem sofrer gol" : ""} são estimados. Depois das rodadas aqui, valem os pontos de verdade.
            </p>
          )}
        </div>
      )}
      {error && <p className="mt-3 text-[13px] text-ember-2">{error}</p>}
      {hist && hist.games.length > 0 && (
        <div className="mt-3">
          <p className="label text-oat/40">Últimos jogos</p>
          <ul className="mt-2 divide-y divide-white/[0.04] text-[13px]">
            {hist.games.slice(0, 6).map((g, i) => (
              <li key={i} className="flex items-center gap-3 py-1.5">
                <span className="w-14 shrink-0 text-oat/40">{g.round ? `rod. ${g.round}` : ""}</span>
                <span className="min-w-0 flex-1 truncate">
                  {g.home ? "x" : "@"} {g.opponent}
                  <span className="ml-1.5 text-oat/40">
                    {g.score[0] ?? "?"}–{g.score[1] ?? "?"} · {g.minutes} min
                  </span>
                </span>
                <span className="hidden truncate text-[12px] text-oat/45 sm:block">
                  {Object.entries(g.scouts)
                    .map(([k, n]) => (n > 1 ? `${n}${k}` : k))
                    .join(" ")}
                </span>
                <span className={`w-12 text-right font-semibold tabular-nums ${g.points > 0 ? "text-[#7ef0b4]" : g.points < 0 ? "text-[#ff9b9b]" : ""}`}>{pts(g.points)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="rounded-[10px] bg-cocoa-0/40 px-3 py-2">
      <p className="font-display text-[19px] font-bold leading-none tabular-nums">{value}</p>
      <p className="mt-1 text-[11.5px] text-oat/55">{label}</p>
      <p className="text-[10.5px] text-oat/30">{hint}</p>
    </div>
  );
}
