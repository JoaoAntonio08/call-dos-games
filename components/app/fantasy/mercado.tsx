"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronDown, Minus, Plus, Search } from "lucide-react";
import { api, errorText } from "@/lib/api";
import { POS_NAME, POS_SHORT, SCOUTS, money, pts, type Game, type Market, type Player, type PlayerHistory, type Pos, type Team } from "@/lib/fantasy";
import { Crest } from "./campo";

const SORTS = {
  price: { label: "Mais caros", fn: (a: Player, b: Player) => b.price - a.price },
  cheap: { label: "Mais baratos", fn: (a: Player, b: Player) => a.price - b.price },
  avg: { label: "Melhor média", fn: (a: Player, b: Player) => (b.avg ?? -99) - (a.avg ?? -99) },
  last: { label: "Última rodada", fn: (a: Player, b: Player) => (b.last ?? -99) - (a.last ?? -99) },
  up: { label: "Mais valorizou", fn: (a: Player, b: Player) => b.variation - a.variation },
  mv: { label: "Menor mín. p/ valorizar", fn: (a: Player, b: Player) => a.mv - b.mv },
} as const;
type SortKey = keyof typeof SORTS;
const POS_FILTERS: (Pos | "")[] = ["", "GOL", "ZAG", "LAT", "MEI", "ATA", "TEC"];
const PAGE = 60;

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
}: {
  market: Market;
  teams: Map<number, Team>;
  owned: Set<number>;
  pos: Pos | "";
  onPos: (p: Pos | "") => void;
  editable: boolean;
  onAdd: (p: Player) => void;
  onRemove: (p: Player) => void;
}) {
  const [q, setQ] = useState("");
  // jogo adiado ou fora da data: o time não joga nesta rodada
  const noGame = useCallback((t: number) => market.playing !== null && !market.playing.includes(t), [market.playing]);
  const [team, setTeam] = useState<number | "">("");
  const [sort, setSort] = useState<SortKey>("price");
  // quantos aparecem; volta para uma página quando os filtros mudam
  const filterKey = `${pos}|${team}|${q}|${sort}`;
  const [shownFor, setShownFor] = useState({ key: filterKey, n: PAGE });
  const limit = shownFor.key === filterKey ? shownFor.n : PAGE;
  const setLimit = (n: number) => setShownFor({ key: filterKey, n });
  const [open, setOpen] = useState<number | null>(null);

  const list = useMemo(() => {
    const words = q
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);
    return market.players
      .filter((p) => (!pos || p.pos === pos) && (team === "" || p.team === team))
      .filter((p) => {
        if (!words.length) return true;
        const hay = `${p.name} ${teams.get(p.team)?.name ?? ""}`.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
        return words.every((w) => hay.includes(w));
      })
      .sort((a, b) => Number(noGame(a.team)) - Number(noGame(b.team)) || SORTS[sort].fn(a, b));
  }, [market.players, pos, team, q, sort, teams, noGame]);

  const teamList = useMemo(() => [...teams.values()].sort((a, b) => a.name.localeCompare(b.name)), [teams]);

  return (
    <div>
      <div className="flex flex-wrap gap-1.5">
        {POS_FILTERS.map((p) => (
          <button
            key={p || "todos"}
            type="button"
            onClick={() => onPos(p)}
            className={`press rounded-full px-3 py-1 text-[13px] font-semibold ${p === pos ? "bg-oat text-cocoa-0" : "bg-cocoa-3 text-oat/60 hover:bg-cocoa-4"}`}
          >
            {p ? POS_NAME[p] : "Todos"}
          </button>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <label className="flex min-w-[180px] flex-1 items-center gap-2 rounded-[10px] bg-cocoa-0/60 px-3 py-2 ring-1 ring-white/[0.06] focus-within:ring-ember/60">
          <Search className="size-4 text-oat/40" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar jogador ou time" className="min-w-0 flex-1 bg-transparent text-[14px] outline-none placeholder:text-oat/35" />
        </label>
        <select value={team} onChange={(e) => setTeam(e.target.value ? Number(e.target.value) : "")} className="rounded-[10px] bg-cocoa-0/60 px-3 py-2 text-[14px] ring-1 ring-white/[0.06]">
          <option value="">Todos os times</option>
          {teamList.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
        <select value={sort} onChange={(e) => setSort(e.target.value as SortKey)} className="rounded-[10px] bg-cocoa-0/60 px-3 py-2 text-[14px] ring-1 ring-white/[0.06]">
          {(Object.keys(SORTS) as SortKey[]).map((k) => (
            <option key={k} value={k}>
              {SORTS[k].label}
            </option>
          ))}
        </select>
      </div>

      <div className="mt-3 hidden grid-cols-[1fr_repeat(4,64px)_40px] gap-2 px-3 text-[11px] font-semibold uppercase tracking-wider text-oat/35 sm:grid">
        <span>Jogador</span>
        <span className="text-right">Preço</span>
        <span className="text-right">Média</span>
        <span className="text-right">Última</span>
        <span className="text-right" title="Mínimo para valorizar">Mín. val.</span>
        <span />
      </div>
      <ul className="mt-1 space-y-1">
        {list.slice(0, limit).map((p) => (
          <MarketRow
            key={p.id}
            p={p}
            team={teams.get(p.team) ?? null}
            opp={opponentOf(p.team, market.games, teams)}
            owned={owned.has(p.id)}
            noGame={noGame(p.team)}
            editable={editable}
            open={open === p.id}
            onToggle={() => setOpen(open === p.id ? null : p.id)}
            onAdd={() => onAdd(p)}
            onRemove={() => onRemove(p)}
            comp={market.comp}
          />
        ))}
      </ul>
      {list.length === 0 && <p className="mt-6 text-center text-[14px] text-oat/45">Ninguém com esses filtros.</p>}
      {list.length > limit && (
        <button type="button" onClick={() => setLimit(limit + PAGE)} className="press mx-auto mt-3 block rounded-full bg-cocoa-3 px-4 py-1.5 text-[13px] font-semibold text-oat/70 hover:bg-cocoa-4">
          Mostrar mais ({list.length - limit})
        </button>
      )}
    </div>
  );
}

function Var({ v }: { v: number }) {
  if (!v) return null;
  return <span className={`text-[11px] font-semibold tabular-nums ${v > 0 ? "text-[#5fd99a]" : "text-[#ff8f8f]"}`}>{(v > 0 ? "+" : "") + money(v)}</span>;
}

function MarketRow({
  p,
  team,
  opp,
  owned,
  noGame,
  editable,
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
  open: boolean;
  onToggle: () => void;
  onAdd: () => void;
  onRemove: () => void;
  comp: string;
}) {
  return (
    <li className={`rounded-[12px] transition-colors ${open ? "bg-cocoa-3" : "hover:bg-cocoa-3/60"} ${owned ? "ring-1 ring-ember/40" : ""}`}>
      <div className="grid grid-cols-[1fr_auto] items-center gap-2 px-3 py-2 sm:grid-cols-[1fr_repeat(4,64px)_40px]">
        <button type="button" onClick={onToggle} className="flex min-w-0 items-center gap-2.5 text-left">
          <Crest team={team} size={28} />
          <span className="min-w-0">
            <span className="flex items-center gap-1.5">
              <span className="truncate text-[14px] font-semibold">{p.name}</span>
              <ChevronDown className={`size-3.5 shrink-0 text-oat/35 transition-transform ${open ? "rotate-180" : ""}`} />
            </span>
            <span className="block truncate text-[12px] text-oat/45">
              {POS_SHORT[p.pos]} · {team?.short || team?.name || ""}
              {opp && (
                <>
                  {" "}
                  · {opp.home ? "x" : "@"} {opp.team?.abbr || opp.name}
                </>
              )}
              {noGame && <span className="ml-1.5 rounded-full bg-[#ff6b6b]/15 px-1.5 py-px text-[11px] font-semibold text-[#ff9b9b]">sem jogo na rodada</span>}
            </span>
            {/* no celular, os números ficam embaixo do nome */}
            <span className="mt-0.5 flex gap-3 text-[12px] tabular-nums text-oat/60 sm:hidden">
              <span>
                <b className="text-oat">{money(p.price)}</b> <Var v={p.variation} />
              </span>
              <span>méd {pts(p.avg)}</span>
              <span>mín {pts(p.mv)}</span>
            </span>
          </span>
        </button>
        <span className="hidden text-right tabular-nums sm:block">
          <span className="block text-[14px] font-semibold">{money(p.price)}</span>
          <Var v={p.variation} />
        </span>
        <span className="hidden text-right text-[14px] tabular-nums text-oat/80 sm:block">
          {pts(p.avg)}
          <span className="block text-[11px] text-oat/35">{p.games} j</span>
        </span>
        <span className="hidden text-right text-[14px] tabular-nums text-oat/80 sm:block">{pts(p.last)}</span>
        <span className="hidden text-right text-[14px] tabular-nums text-oat/60 sm:block">{pts(p.mv)}</span>
        <span className="flex justify-end">
          {editable &&
            (owned ? (
              <button type="button" onClick={onRemove} className="press grid size-8 place-items-center rounded-full bg-[#ff6b6b]/15 text-[#ff8f8f] hover:bg-[#ff6b6b]/25" aria-label={`Vender ${p.name}`} title="Vender">
                <Minus className="size-4" />
              </button>
            ) : noGame ? null : (
              <button type="button" onClick={onAdd} className="press grid size-8 place-items-center rounded-full bg-[#3ecf8e]/15 text-[#5fd99a] hover:bg-[#3ecf8e]/25" aria-label={`Escalar ${p.name}`} title="Escalar">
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
  return (
    <div className="border-t border-white/[0.05] px-3 pb-3 pt-3">
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
        <Stat label="média" value={pts(p.avg)} hint={`${p.games} jogos`} />
        <Stat label="em casa" value={pts(p.home_avg)} hint={`${p.home_games} jogos`} />
        <Stat label="fora" value={pts(p.away_avg)} hint={`${p.away_games} jogos`} />
        <Stat label="mín. p/ valorizar" value={pts(p.mv)} hint="na próxima rodada" />
        <Stat label="variação" value={(p.variation > 0 ? "+" : "") + money(p.variation)} hint="na última rodada" />
      </div>
      {scouts.length > 0 && (
        <div className="mt-3">
          <p className="label text-oat/40">Por jogo</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {scouts.map((s) => (
              <span key={s.key} className={`rounded-full px-2.5 py-1 text-[12px] tabular-nums ${s.good ? "bg-[#3ecf8e]/10 text-[#8fe8bb]" : "bg-[#ff6b6b]/10 text-[#ffb0b0]"}`} title={`${p.scouts[s.key]} no total`}>
                {s.name}: <b>{(p.scouts[s.key] / Math.max(1, p.games)).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}</b>
              </span>
            ))}
          </div>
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
      {hist && hist.games.length === 0 && <p className="mt-3 text-[13px] text-oat/45">Ainda não jogou nesta temporada.</p>}
    </div>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="rounded-[10px] bg-cocoa-0/40 px-3 py-2">
      <p className="font-display text-[20px] font-bold leading-none tabular-nums">{value}</p>
      <p className="mt-1 text-[11.5px] text-oat/55">{label}</p>
      <p className="text-[10.5px] text-oat/30">{hint}</p>
    </div>
  );
}
