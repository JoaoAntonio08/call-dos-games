"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowDownUp, Crown, RotateCcw, Search, ShieldPlus, Trash2 } from "lucide-react";
import { ApiError, api, errorText } from "@/lib/api";
import { useStore } from "@/lib/store";
import { toast, useUI } from "@/lib/ui";
import {
  BONUSES,
  crestTeam,
  FORMATIONS,
  POS_NAME,
  addToDraft,
  cashAfter,
  changeFormation,
  draftFrom,
  draftIds,
  missing,
  money,
  pts,
  removeFromDraft,
  sameDraft,
  swapBench,
  whenText,
  type Draft,
  type FieldPos,
  type League,
  type LineupView,
  type Market,
  type MyCrest,
  type Player,
  type Pos,
  type Round,
  type Squad,
  type Team,
} from "@/lib/fantasy";
import type { Server } from "@/lib/types";
import { FormError, Popover } from "../bits";
import { Crest, Pitch, type SlotData, type SlotWhere } from "./campo";
import { BonusChips, ConfigPanel, RankingPanel, lineupSlots } from "./liga";
import { MarketList } from "./mercado";

/* ------------------------------------------------------------------ */
/* Fantasy: o fantasy de futebol do servidor (liga = servidor).          */
/* Meu time · Mercado · Liga · Ajustes (dono e admins).                  */
/* ------------------------------------------------------------------ */

type Tab = "time" | "mercado" | "liga" | "ajustes";

const lastComp = (serverId: string) => (typeof window === "undefined" ? null : localStorage.getItem(`cdg:fantasy:${serverId}`));

export function FantasyView({ server }: { server: Server }) {
  const [league, setLeague] = useState<League | null>(null);
  const [error, setError] = useState("");
  const [comp, setComp] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("time");

  useEffect(() => {
    let alive = true;
    api<League>(`/servers/${server.id}/fantasy`)
      .then((l) => {
        if (!alive) return;
        setLeague(l);
        const saved = lastComp(server.id);
        setComp(l.comps.find((c) => c.code === saved)?.code ?? l.comps[0]?.code ?? null);
      })
      .catch((e) => alive && setError(errorText(e)));
    return () => {
      alive = false;
    };
  }, [server.id]);

  const pickComp = (c: string) => {
    setComp(c);
    localStorage.setItem(`cdg:fantasy:${server.id}`, c);
  };
  const onSaved = (l: League) => {
    setLeague(l);
    if (!l.comps.some((c) => c.code === comp)) setComp(l.comps[0]?.code ?? null);
  };

  const tabs: [Tab, string][] = [
    ["time", "Meu time"],
    ["mercado", "Mercado"],
    ["liga", "Liga"],
    ...(league?.can_edit ? ([["ajustes", "Ajustes"]] as [Tab, string][]) : []),
  ];

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex h-12 shrink-0 items-center gap-2.5 border-b border-cocoa-0/50 px-3 sm:px-4">
        <button type="button" onClick={() => useUI.setState({ navOpen: true })} className="press -ml-1 rounded-md p-1.5 text-oat/60 md:hidden" aria-label="Abrir menu">
          <Crown className="size-5" />
        </button>
        <Crown className="hidden size-5 text-[#ffd24a] md:block" />
        <h1 className="font-semibold">Fantasy</h1>
        {league && league.comps.length > 1 && comp && (
          <select value={comp} onChange={(e) => pickComp(e.target.value)} className="ml-1 rounded-[8px] bg-cocoa-3 px-2 py-1 text-[13px] font-semibold">
            {league.comps.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name}
              </option>
            ))}
          </select>
        )}
        {league && league.comps.length === 1 && <span className="ml-1 truncate text-[13px] text-oat/45">{league.comps[0].name}</span>}
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-[980px] px-3 pb-24 pt-5 sm:px-6">
          {error && <p className="text-[14px] text-ember-2">{error}</p>}
          {!league && !error && <p className="text-[14px] text-oat/40">Abrindo o Fantasy…</p>}
          {league && !comp && (league.can_edit ? (
            <div>
              <Intro />
              <div className="mt-6 rounded-[16px] bg-cocoa-2 p-5">
                <ConfigPanel server={server} league={league} onSaved={onSaved} />
              </div>
            </div>
          ) : (
            <div>
              <Intro />
              <p className="mt-6 text-[14px] text-oat/55">O dono do servidor ainda não escolheu os campeonatos. Quando escolher, é só voltar aqui e montar o time.</p>
            </div>
          ))}
          {league && comp && (
            <>
              <nav className="mb-5 flex gap-1 rounded-[12px] bg-cocoa-2 p-1">
                {tabs.map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setTab(k)}
                    className={`press flex-1 whitespace-nowrap rounded-[9px] px-2 py-1.5 text-[13.5px] font-semibold sm:px-3 sm:text-[14px] ${tab === k ? "bg-cocoa-4 text-oat" : "text-oat/50 hover:text-oat/80"}`}
                  >
                    {label}
                  </button>
                ))}
              </nav>
              {tab === "ajustes" ? (
                <ConfigPanel server={server} league={league} onSaved={onSaved} />
              ) : (
                <Game key={comp} server={server} comp={comp} tab={tab} setTab={setTab} />
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function Intro() {
  return (
    <div className="rounded-[18px] bg-gradient-to-br from-[#2f6b45]/50 via-cocoa-2 to-cocoa-2 p-6 ring-1 ring-white/[0.05]">
      <Crown className="size-8 text-[#ffd24a]" />
      <h2 className="mt-3 font-display text-[clamp(28px,4vw,40px)] font-bold leading-none">Fantasy</h2>
      <p className="mt-2 max-w-[560px] text-[15px] text-oat/70">
        Monte um time com jogadores de verdade, escolha o capitão e dispute rodada a rodada com a turma do servidor. Os pontos saem dos jogos reais.
      </p>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Um campeonato: mercado + meu time + liga                             */
/* ------------------------------------------------------------------ */

function Game({ server, comp, tab, setTab }: { server: Server; comp: string; tab: Tab; setTab: (t: Tab) => void }) {
  const me = useStore((s) => s.me);
  const [market, setMarket] = useState<Market | null>(null);
  const [squad, setSquad] = useState<Squad | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState("");
  const [posFilter, setPosFilter] = useState<Pos | "">("");

  useEffect(() => {
    let alive = true;
    Promise.all([api<Market>(`/fantasy/${comp}/mercado`), api<Squad>(`/servers/${server.id}/fantasy/${comp}/time`)])
      .then(([m, s]) => {
        if (!alive) return;
        setMarket(m);
        setSquad(s);
        setDraft(draftFrom(s));
        setError("");
      })
      .catch((e) => {
        if (alive) setError(e instanceof ApiError && e.status === 409 ? "Os dados deste campeonato ainda estão chegando. Volte daqui a pouco." : errorText(e));
      });
    return () => {
      alive = false;
    };
  }, [comp, server.id]);

  const teams = useMemo(() => new Map<number, Team>((market?.teams ?? []).map((t) => [t.id, t])), [market]);
  const players = useMemo(() => {
    const m = new Map<number, Player | (Squad["picks"][number] & Partial<Player>)>();
    market?.players.forEach((p) => m.set(p.id, p));
    // quem está no time joga na posição em que foi comprado
    squad?.picks.forEach((p) => m.set(p.id, { ...m.get(p.id), ...p, price: m.get(p.id)?.price ?? p.price }));
    return m;
  }, [market, squad]);
  const posOf = useCallback((id: number) => players.get(id)?.pos, [players]);
  const priceOf = useCallback((id: number) => players.get(id)?.price ?? 0, [players]);

  if (error) return <p className="text-[14px] text-ember-2">{error}</p>;
  if (!market || !squad || !draft) return <p className="text-[14px] text-oat/40">Abrindo o mercado…</p>;

  const saved = draftFrom(squad);
  const open = market.rodada.status === "aberto";
  const currency = squad.league.currency;
  const owned = new Set(draftIds(draft));

  const add = (p: Player) => {
    const next = addToDraft(draft, p, posOf);
    if (!next) {
      toast(`Sem vaga de ${POS_NAME[p.pos].toLowerCase()} nesta formação. Venda alguém ou troque a formação.`);
      return;
    }
    setDraft(next);
  };
  const remove = (id: number) => setDraft(removeFromDraft(draft, id));

  return (
    <div>
      <RoundBar round={market.rodada} />
      {tab === "time" &&
        (open ? (
          <TeamEditor
            server={server}
            comp={comp}
            squad={squad}
            saved={saved}
            draft={draft}
            setDraft={setDraft}
            teams={teams}
            posOf={posOf}
            priceOf={priceOf}
            players={players}
            currency={currency}
            onSaved={(s) => {
              setSquad(s);
              setDraft(draftFrom(s));
            }}
            goMarket={(p) => {
              setPosFilter(p);
              setTab("mercado");
            }}
            remove={remove}
            playing={market.playing}
            onCrest={(c) => setSquad({ ...squad, crest: c })}
          />
        ) : (
          <FrozenTeam server={server} comp={comp} meId={me?.id ?? ""} round={market.rodada} teams={teams} squad={squad} />
        ))}
      {tab === "mercado" && (
        <>
          {open && !sameDraft(saved, draft) && (
            <DraftBar cash={cashAfter(squad.cash, saved, draft, priceOf)} currency={currency} onTeam={() => setTab("time")} />
          )}
          {!open && <p className="mb-3 rounded-[12px] bg-cocoa-3 px-4 py-2.5 text-[13.5px] text-oat/60">O mercado está fechado durante a rodada. Dá para olhar, mas não comprar nem vender.</p>}
          <MarketList market={market} teams={teams} owned={owned} pos={posFilter} onPos={setPosFilter} editable={open} onAdd={add} onRemove={(p) => remove(p.id)} />
        </>
      )}
      {tab === "liga" && <RankingPanel server={server} comp={comp} teams={teams} meId={me?.id ?? ""} />}
    </div>
  );
}

function RoundBar({ round }: { round: Round }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  if (round.status === "sem_dados" || round.numero === null) return null;
  let text = "";
  let tone = "bg-[#3ecf8e]/12 text-[#8fe8bb] ring-[#3ecf8e]/25";
  if (round.status === "aberto") {
    const left = round.fecha_em ? new Date(round.fecha_em).getTime() - now : 0;
    const h = Math.floor(left / 3_600_000);
    const soon = left > 0 && h < 48 ? ` (${h >= 1 ? `${h} h` : `${Math.max(1, Math.floor(left / 60_000))} min`})` : "";
    text = round.fecha_em ? `Mercado aberto · fecha ${whenText(round.fecha_em)}${soon}` : "Mercado aberto";
  } else if (round.status === "fechado") {
    text = "Mercado fechado · a rodada está rolando";
    tone = "bg-[#ffb347]/12 text-[#ffcf8f] ring-[#ffb347]/25";
  } else {
    text = "Temporada encerrada";
    tone = "bg-cocoa-3 text-oat/60 ring-white/5";
  }
  return (
    <div className="mb-4 flex flex-wrap items-center gap-2">
      <span className="font-display text-[22px] font-bold">Rodada {round.numero}</span>
      <span className={`rounded-full px-3 py-1 text-[12.5px] font-semibold ring-1 ${tone}`}>{text}</span>
    </div>
  );
}

function DraftBar({ cash, currency, onTeam }: { cash: number; currency: string; onTeam: () => void }) {
  return (
    <div className="sticky top-0 z-10 mb-3 flex items-center gap-3 rounded-[12px] bg-cocoa-3/95 px-4 py-2.5 ring-1 ring-ember/30 backdrop-blur">
      <span className="text-[13.5px] text-oat/70">
        Time com mudanças · saldo depois de salvar:{" "}
        <b className={cash < 0 ? "text-[#ff8f8f]" : "text-oat"}>
          {money(cash)} {currency}
        </b>
      </span>
      <button type="button" onClick={onTeam} className="press ml-auto rounded-[9px] bg-ember px-3 py-1.5 text-[13px] font-semibold text-white">
        Ver time
      </button>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Montar o time (mercado aberto)                                       */
/* ------------------------------------------------------------------ */

function TeamEditor({
  server,
  comp,
  squad,
  saved,
  draft,
  setDraft,
  teams,
  posOf,
  priceOf,
  players,
  currency,
  onSaved,
  goMarket,
  remove,
  playing,
  onCrest,
}: {
  server: Server;
  comp: string;
  squad: Squad;
  saved: Draft;
  draft: Draft;
  setDraft: (d: Draft) => void;
  teams: Map<number, Team>;
  posOf: (id: number) => Pos | undefined;
  priceOf: (id: number) => number;
  players: Map<number, { id: number; name: string; pos: Pos; team: number; price: number }>;
  currency: string;
  onSaved: (s: Squad) => void;
  goMarket: (p: Pos | "") => void;
  remove: (id: number) => void;
  playing: number[] | null;
  onCrest: (c: MyCrest) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [name, setName] = useState(squad.name);
  const [menu, setMenu] = useState<{ rect: DOMRect; id: number; where: SlotWhere } | null>(null);

  const cash = cashAfter(squad.cash, saved, draft, priceOf);
  const value = draftIds(draft).reduce((s, id) => s + priceOf(id), 0);
  const lack = missing(draft, posOf);
  const dirty = !sameDraft(saved, draft) || name.trim() !== squad.name;

  const slot = (id: number): SlotData => {
    const p = players.get(id);
    const noGame = !!p && playing !== null && !playing.includes(p.team);
    return { id, name: p?.name ?? "?", pos: p?.pos ?? "MEI", team: p ? (teams.get(p.team) ?? null) : null, price: priceOf(id), captain: id === draft.captain, noGame };
  };
  const starters = draft.starters.map(slot);
  const reserves: Partial<Record<FieldPos, SlotData>> = {};
  for (const id of draft.reserves) {
    const p = posOf(id);
    if (p && p !== "TEC") reserves[p] = slot(id);
  }
  const coach = draft.coach !== null ? slot(draft.coach) : null;
  const benchedOut = [...starters, ...(coach ? [coach] : [])].filter((s) => s.noGame);

  const save = async () => {
    setBusy(true);
    setError("");
    try {
      const s = await api<Squad>(`/servers/${server.id}/fantasy/${comp}/time`, {
        method: "PUT",
        json: { ...draft, name: name.trim() || null },
      });
      onSaved(s);
      toast("Time salvo!");
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const onSlot = (pos: Pos, s: SlotData | undefined, where: SlotWhere, e: React.MouseEvent<HTMLButtonElement>) => {
    if (!s) return goMarket(pos);
    setMenu({ rect: e.currentTarget.getBoundingClientRect(), id: s.id, where });
  };

  const menuPlayer = menu ? players.get(menu.id) : null;
  const menuPos = menu ? posOf(menu.id) : undefined;

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
      <div className="min-w-0">
        <Pitch formation={draft.formation} starters={starters} reserves={reserves} coach={coach} show="price" onSlot={onSlot} />
        <p className="mt-2 text-center text-[12.5px] text-oat/40">Toque numa vaga vazia para escolher no mercado. Toque num jogador para capitão, banco ou venda.</p>
        <p className="mt-1 text-center text-[12.5px] text-oat/40">
          ⚡ Bônus: {BONUSES.ataque.rule}; {BONUSES.garcom.rule}. O capitão não multiplica bônus.
        </p>
      </div>

      <aside className="space-y-3 lg:sticky lg:top-4 lg:self-start">
        <div className="rounded-[16px] bg-cocoa-2 p-4">
          <label className="label text-oat/45" htmlFor="ft-name">
            Nome do time
          </label>
          <div className="mt-2 flex items-center gap-2">
            <CrestEditor server={server} comp={comp} crest={squad.crest} name={name} onSaved={onCrest} />
            <input
              id="ft-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={40}
              placeholder="Ex.: Os Brabos FC"
              className="min-w-0 flex-1 rounded-[10px] bg-cocoa-0/60 px-3 py-2 text-[14px] outline-none ring-1 ring-white/[0.06] focus:ring-ember/60"
            />
          </div>
          <div className="mt-4 grid grid-cols-2 gap-2">
            <Money label="Saldo" value={cash} currency={currency} bad={cash < 0} />
            <Money label="Valor do time" value={value} currency={currency} />
          </div>
          <p className="mt-2 text-[12px] text-oat/40">
            Patrimônio: {money(cash + value)} {currency}
          </p>

          <p className="label mt-4 text-oat/45">Formação</p>
          <div className="mt-2 grid grid-cols-4 gap-1">
            {Object.keys(FORMATIONS).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setDraft(changeFormation(draft, f, posOf))}
                className={`press rounded-[8px] py-1.5 text-[13px] font-semibold tabular-nums ${f === draft.formation ? "bg-oat text-cocoa-0" : "bg-cocoa-3 text-oat/60 hover:bg-cocoa-4"}`}
              >
                {f}
              </button>
            ))}
          </div>

          {lack.length > 0 && <p className="mt-4 text-[13px] text-oat/55">Falta escolher: {lack.join(", ")}.</p>}
          {benchedOut.length > 0 && (
            <p className="mt-3 rounded-[10px] bg-[#ff6b6b]/10 px-3 py-2 text-[13px] text-[#ffb0b0]">
              Sem jogo nesta rodada (adiado ou fora da data): {benchedOut.map((s) => s.name).join(", ")}. Eles fazem 0; troque ou deixe um reserva da mesma posição.
            </p>
          )}
          <FormError>{error}</FormError>
          <div className="mt-4 flex gap-2">
            <button
              type="button"
              onClick={save}
              disabled={busy || !dirty || lack.length > 0 || cash < 0}
              className="press flex-1 rounded-[10px] bg-ember px-4 py-2 text-[14px] font-semibold text-white disabled:opacity-40"
            >
              {busy ? "Salvando…" : dirty ? "Salvar time" : "Time salvo"}
            </button>
            {dirty && (
              <button
                type="button"
                onClick={() => {
                  setDraft(saved);
                  setName(squad.name);
                }}
                className="press grid size-10 place-items-center rounded-[10px] bg-cocoa-3 text-oat/60 hover:bg-cocoa-4"
                title="Desfazer mudanças"
                aria-label="Desfazer mudanças"
              >
                <RotateCcw className="size-4" />
              </button>
            )}
          </div>
          <button type="button" onClick={() => goMarket("")} className="press mt-2 flex w-full items-center justify-center gap-2 rounded-[10px] bg-cocoa-3 py-2 text-[13.5px] font-semibold text-oat/75 hover:bg-cocoa-4">
            <Search className="size-4" /> Abrir o mercado
          </button>
        </div>

        {squad.history.length > 0 && (
          <div className="rounded-[16px] bg-cocoa-2 p-4">
            <p className="label text-oat/45">Suas rodadas</p>
            <ul className="mt-2 space-y-1 text-[13.5px]">
              {[...squad.history].reverse().slice(0, 8).map((h) => (
                <li key={h.round} className="flex justify-between">
                  <span className="text-oat/55">Rodada {h.round}</span>
                  <b className="tabular-nums">{pts(h.points)}</b>
                </li>
              ))}
            </ul>
          </div>
        )}
      </aside>

      {menu && menuPlayer && (
        <Popover anchor={menu.rect} onClose={() => setMenu(null)} side="bottom" className="w-[230px]">
          <div className="rounded-[14px] bg-cocoa-0 p-1.5 ring-1 ring-white/[0.06]">
          <p className="truncate px-2.5 pb-1.5 pt-1 text-[13px] font-semibold text-oat/80">{menuPlayer.name}</p>
          {menu.where === "titular" && (
            <MenuBtn
              icon={<Crown />}
              onClick={() => {
                setDraft({ ...draft, captain: menu.id });
                setMenu(null);
              }}
            >
              {draft.captain === menu.id ? "Já é o capitão" : "Fazer capitão"}
            </MenuBtn>
          )}
          {menu.where === "reserva" && (
            <MenuBtn
              icon={<ArrowDownUp />}
              onClick={() => {
                setDraft(swapBench(draft, menu.id, posOf));
                setMenu(null);
              }}
            >
              Pôr de titular
            </MenuBtn>
          )}
          {menu.where === "titular" && menuPos && menuPos !== "TEC" && draft.reserves.some((id) => posOf(id) === menuPos) && (
            <MenuBtn
              icon={<ArrowDownUp />}
              onClick={() => {
                const r = draft.reserves.find((id) => posOf(id) === menuPos)!;
                setDraft(swapBench(draft, r, posOf));
                setMenu(null);
              }}
            >
              Trocar com o reserva
            </MenuBtn>
          )}
          {menu.where === "titular" && menuPos && menuPos !== "TEC" && !draft.reserves.some((id) => posOf(id) === menuPos) && (
            <MenuBtn
              icon={<ShieldPlus />}
              onClick={() => {
                setDraft({ ...draft, starters: draft.starters.filter((x) => x !== menu.id), reserves: [...draft.reserves, menu.id], captain: draft.captain === menu.id ? null : draft.captain });
                setMenu(null);
              }}
            >
              Mandar para o banco
            </MenuBtn>
          )}
          <MenuBtn
            icon={<Trash2 />}
            danger
            onClick={() => {
              remove(menu.id);
              setMenu(null);
            }}
          >
            Vender ({money(priceOf(menu.id))})
          </MenuBtn>
          </div>
        </Popover>
      )}
    </div>
  );
}

function MenuBtn({ icon, children, onClick, danger }: { icon: React.ReactNode; children: React.ReactNode; onClick: () => void; danger?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex w-full items-center gap-2.5 rounded-[9px] px-2.5 py-2 text-left text-[14px] font-medium [&_svg]:size-4 ${danger ? "text-[#ff8f92] hover:bg-rust hover:text-oat" : "text-oat/80 hover:bg-cocoa-4 hover:text-oat"}`}
    >
      {icon}
      {children}
    </button>
  );
}

function Money({ label, value, currency, bad }: { label: string; value: number; currency: string; bad?: boolean }) {
  return (
    <div className="rounded-[10px] bg-cocoa-0/40 px-3 py-2">
      <p className={`font-display text-[20px] font-bold leading-none tabular-nums ${bad ? "text-[#ff8f8f]" : ""}`}>{money(value)}</p>
      <p className="mt-1 truncate text-[11.5px] text-oat/50">
        {label} · {currency}
      </p>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Time congelado (mercado fechado): a escalação da rodada               */
/* ------------------------------------------------------------------ */

function FrozenTeam({ server, comp, meId, round, teams, squad }: { server: Server; comp: string; meId: string; round: Round; teams: Map<number, Team>; squad: Squad }) {
  const [l, setL] = useState<LineupView | null>(null);
  const [none, setNone] = useState(false);
  useEffect(() => {
    if (!meId || round.numero === null || round.status === "fim") return;
    let alive = true;
    const load = () =>
      api<LineupView>(`/servers/${server.id}/fantasy/${comp}/time/${meId}?rodada=${round.numero}`)
        .then((x) => alive && setL(x))
        .catch(() => alive && setNone(true));
    load();
    // rodada rolando: a parcial atualiza a cada minuto
    const t = setInterval(load, 60_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [server.id, comp, meId, round.numero, round.status]);

  if (round.status === "fim")
    return (
      <p className="rounded-[14px] bg-cocoa-2 px-4 py-4 text-[14px] text-oat/60">
        A temporada acabou. Quando a tabela da próxima sair, o mercado abre sozinho e dá para montar o time de novo.
      </p>
    );
  if (none)
    return (
      <p className="rounded-[14px] bg-cocoa-2 px-4 py-4 text-[14px] text-oat/60">
        Você não tinha um time completo quando o mercado fechou, então fica de fora desta rodada. Monte o time quando o mercado abrir de novo.
      </p>
    );
  if (!l) return <p className="text-[14px] text-oat/40">Abrindo a escalação…</p>;
  const s = lineupSlots(l, teams);
  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
      <Pitch formation={l.formation} starters={s.starters} reserves={s.reserves} coach={s.coach} show="points" />
      <aside className="rounded-[16px] bg-cocoa-2 p-4 lg:self-start">
        <p className="label text-oat/45">{squad.name || "Seu time"}</p>
        <p className="mt-2 font-display text-[40px] font-bold leading-none tabular-nums">{pts(l.points)}</p>
        <p className="mt-1 flex items-center gap-1.5 text-[13px] text-oat/50">
          {l.live && <span className="size-2 animate-pulse rounded-full bg-[#ff5b5b]" />}
          {l.live ? "parcial · ao vivo" : l.points === null ? "Os pontos aparecem quando os jogos começam." : "pontos na rodada"}
        </p>
        <BonusChips l={l} />
        {l.live && (
          <p className="mt-2 text-[12.5px] text-oat/40">
            Atualiza com a súmula de cada jogo a cada 20 minutos, mais ou menos. Até a primeira chegar, contam só gols e cartões. &quot;Sem sofrer gol&quot; e bônus ainda podem mudar até o apito final.
          </p>
        )}
        <p className="mt-4 text-[12.5px] text-oat/40">A escalação congelou quando o primeiro jogo começou. O reserva entra sozinho se o titular da mesma posição não jogar.</p>
      </aside>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Escudo do seu time                                                   */
/* ------------------------------------------------------------------ */

function initials(name: string): string {
  const words = name.replace(/[^\p{L}\p{N} ]/gu, "").split(/\s+/).filter((w) => w.length > 2 || /\d/.test(w));
  const out = (words.length >= 2 ? words.map((w) => w[0]).join("") : (words[0] ?? name)).slice(0, 3).toUpperCase();
  return out || "FC";
}

function CrestEditor({ server, comp, crest, name, onSaved }: { server: Server; comp: string; crest: MyCrest | null; name: string; onSaved: (c: MyCrest) => void }) {
  const [open, setOpen] = useState(false);
  const [c, setC] = useState<MyCrest>(crest ?? { color: "#5865f2", alt_color: "#ffd24a", abbr: initials(name) });
  const [busy, setBusy] = useState(false);
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  const shown = crest ?? c;
  const save = async () => {
    setBusy(true);
    try {
      const r = await api<{ crest: MyCrest }>(`/servers/${server.id}/fantasy/${comp}/escudo`, { method: "PUT", json: c });
      onSaved(r.crest);
      setC(r.crest);
      setOpen(false);
      toast("Escudo salvo.");
    } catch (e) {
      toast(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <button
        type="button"
        onClick={(e) => {
          setAnchor(e.currentTarget.getBoundingClientRect());
          setOpen(true);
        }}
        className="press shrink-0 rounded-[10px] p-1 hover:bg-cocoa-3"
        title={crest ? "Mudar o escudo" : "Criar o escudo do seu time"}
        aria-label="Escudo do time"
      >
        <Crest team={crestTeam(shown, name)} size={30} className={crest ? "" : "opacity-60"} />
      </button>
      {open && anchor && (
        <Popover anchor={anchor} onClose={() => setOpen(false)} side="bottom" className="w-[260px]">
          <div className="rounded-[14px] bg-cocoa-0 p-3.5 ring-1 ring-white/[0.06]">
            <p className="label text-oat/45">Escudo do seu time</p>
            <div className="mt-3 flex items-center gap-3">
              <Crest team={crestTeam(c, name)} size={56} />
              <div className="grid flex-1 gap-2 text-[13px]">
                <label className="flex items-center justify-between gap-2">
                  Cor principal
                  <input type="color" value={c.color} onChange={(e) => setC({ ...c, color: e.target.value })} className="h-7 w-10 cursor-pointer rounded bg-transparent" />
                </label>
                <label className="flex items-center justify-between gap-2">
                  Faixa
                  <input type="color" value={c.alt_color} onChange={(e) => setC({ ...c, alt_color: e.target.value })} className="h-7 w-10 cursor-pointer rounded bg-transparent" />
                </label>
              </div>
            </div>
            <label className="mt-3 block text-[13px]">
              Sigla (até 3 letras)
              <input
                value={c.abbr}
                onChange={(e) => setC({ ...c, abbr: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 3) })}
                className="mt-1 w-full rounded-[10px] bg-cocoa-2 px-3 py-1.5 text-[14px] font-bold tracking-wider outline-none ring-1 ring-white/[0.06] focus:ring-ember/60"
              />
            </label>
            <button type="button" disabled={busy || !c.abbr} onClick={save} className="press mt-3 w-full rounded-[10px] bg-ember py-2 text-[14px] font-semibold text-white disabled:opacity-50">
              {busy ? "Salvando…" : "Salvar escudo"}
            </button>
          </div>
        </Popover>
      )}
    </>
  );
}
