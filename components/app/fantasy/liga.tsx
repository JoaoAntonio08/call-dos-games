"use client";

import { useEffect, useState } from "react";
import { Gift, Lock, Swords } from "lucide-react";
import { api, errorText } from "@/lib/api";
import { toast } from "@/lib/ui";
import { BONUSES, FIELD_POS, crestTeam, money, pts, type Bonus, type DuelSide, type Duels, type FieldPos, type League, type LineupView, type Ranking, type Team } from "@/lib/fantasy";
import type { Server } from "@/lib/types";
import { Avatar, CloseButton, FormError, Modal, Section, Tip } from "../bits";
import { Crest, Pitch, type SlotData } from "./campo";
import { Lista } from "@/components/app/lista";
import { MascoteDaRodada } from "@/components/app/mascote";

/* ------------------------------------------------------------------ */
/* Ranking da liga                                                      */
/* ------------------------------------------------------------------ */

export function RankingPanel({ server, comp, teams, meId }: { server: Server; comp: string; teams: Map<number, Team>; meId: string }) {
  const [round, setRound] = useState<number | null>(null);
  const [data, setData] = useState<Ranking | null>(null);
  const [error, setError] = useState("");
  const [viewing, setViewing] = useState<{ id: string; name: string } | null>(null);

  const [tick, setTick] = useState(0);
  useEffect(() => {
    let alive = true;
    api<Ranking>(`/servers/${server.id}/fantasy/${comp}/ranking${round ? `?rodada=${round}` : ""}`)
      .then((r) => {
        if (!alive) return;
        setData(r);
        setError("");
      })
      .catch((e) => alive && setError(errorText(e)));
    return () => {
      alive = false;
    };
  }, [server.id, comp, round, tick]);
  // rodada rolando: a parcial atualiza a cada minuto
  const live = !!data?.live;
  useEffect(() => {
    if (!live) return;
    const t = setInterval(() => setTick((n) => n + 1), 60_000);
    return () => clearInterval(t);
  }, [live]);

  if (error) return <p className="mt-6 text-[14px] text-ember-2">{error}</p>;
  if (!data) return <p className="mt-6 text-[14px] text-oat/40">Montando a tabela…</p>;
  const latest = data.rodada.status === "fechado" || data.rodada.status === "fim" ? data.rodada.numero : (data.rodada.numero ?? 1) - 1;
  const rounds = latest && latest > 0 ? Array.from({ length: latest }, (_, i) => latest - i) : [];
  const currency = data.league.currency;

  return (
    <div>
      {data.league.prize && (
        <div className="mb-5 flex gap-3 rounded-[14px] bg-gradient-to-r from-[#ffd24a]/15 to-transparent px-4 py-3 ring-1 ring-[#ffd24a]/20">
          <Gift className="mt-0.5 size-5 shrink-0 text-[#ffd24a]" />
          <div className="min-w-0">
            <p className="label text-[#ffd24a]/80">Prêmio da liga</p>
            <p className="mt-1 whitespace-pre-wrap break-words text-[14px] text-oat/85">{data.league.prize}</p>
          </div>
        </div>
      )}
      {data.shown_round !== null && data.shown_round === latest && <MascoteDaRodada key={data.shown_round} server={server} data={data} />}
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-[13px] text-oat/50">Pontos da rodada</p>
        {data.live && (
          <span className="flex items-center gap-1.5 rounded-full bg-[#ff5b5b]/12 px-2 py-0.5 text-[12px] font-semibold text-[#ff9b9b]">
            <span className="size-1.5 animate-pulse rounded-full bg-[#ff5b5b]" /> parcial ao vivo
          </span>
        )}
        <Lista
          value={data.shown_round ?? ""}
          onChange={(e) => setRound(e.target.value ? Number(e.target.value) : null)}
          className="rounded-[8px] bg-cocoa-0/60 px-2 py-1 text-[13px] ring-1 ring-white/[0.06]"
          disabled={!rounds.length}
        >
          {!rounds.length && <option value="">nenhuma ainda</option>}
          {rounds.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </Lista>
      </div>
      {data.people.length === 0 ? (
        <p className="mt-6 text-[14px] text-oat/45">Ninguém montou o time ainda. Seja o primeiro!</p>
      ) : (
        <ol className="mt-3 space-y-1">
          {data.people.map((p, i) => {
            const canSee = data.shown_round !== null && p.played_round;
            return (
              <li key={p.user.id}>
                <button
                  type="button"
                  disabled={!canSee}
                  onClick={() => setViewing({ id: p.user.id, name: p.team_name || p.user.display_name })}
                  className={`press flex w-full items-center gap-3 rounded-[12px] px-3 py-2 text-left enabled:hover:bg-cocoa-3 ${p.user.id === meId ? "bg-ember/10" : ""}`}
                >
                  <span className="w-6 shrink-0 text-center font-display text-[18px] text-oat/45">{i === 0 && p.total > 0 ? "👑" : i + 1}</span>
                  <Avatar name={p.user.display_name} avatar={p.user.avatar} size={34} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5 truncate text-[14px] font-semibold">
                      {p.crest && <Crest team={crestTeam(p.crest, p.team_name)} size={16} />}
                      <span className="truncate">{p.team_name || p.user.display_name}</span>
                    </span>
                    <span className="block truncate text-[12px] text-oat/45">
                      {p.team_name ? `${p.user.display_name} · ` : ""}
                      {money(p.patrimonio)} {currency}
                    </span>
                  </span>
                  <span className="w-16 text-right">
                    <span className="block text-[14px] font-semibold tabular-nums">{p.played_round ? pts(p.round_points) : "—"}</span>
                    <span className="block text-[11px] text-oat/35">rodada</span>
                  </span>
                  <span className="w-20 text-right">
                    <span className="block font-display text-[18px] font-bold tabular-nums">{pts(p.total)}</span>
                    <span className="block text-[11px] text-oat/35">total</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      )}
      {data.rodada.status === "aberto" && (
        <p className="mt-4 flex items-center gap-1.5 text-[12.5px] text-oat/45">
          <Lock className="size-3.5" /> Os times da rodada {data.rodada.numero} aparecem quando o mercado fechar.
        </p>
      )}
      {data.shown_round !== null && <DuelsPanel server={server} comp={comp} round={data.shown_round} meId={meId} tick={tick} />}
      {viewing && data.shown_round !== null && (
        <LineupModal server={server} comp={comp} userId={viewing.id} title={viewing.name} round={data.shown_round} teams={teams} onClose={() => setViewing(null)} />
      )}
    </div>
  );
}

/** Bônus de setor que o time ganhou (com o quanto renderam). */
export function BonusChips({ l }: { l: LineupView }) {
  if (!l.bonuses?.length) return null;
  const pos: Record<Bonus, string> = { ataque: "ATA", garcom: "MEI" };
  return (
    <div className="mt-3 flex flex-wrap gap-2">
      {l.bonuses.map((b) => {
        const sum = l.picks.filter((x) => x.pos === pos[b] && x.bonus).reduce((a, x) => a + (x.bonus ?? 0), 0);
        return (
          <span key={b} title={BONUSES[b].rule} className="flex items-center gap-1.5 rounded-full bg-[#ffd24a]/12 px-2.5 py-1 text-[12.5px] font-semibold text-[#ffd98a]">
            ⚡ {BONUSES[b].name} <span className="tabular-nums">+{pts(sum)}</span>
          </span>
        );
      })}
    </div>
  );
}

export function lineupSlots(l: LineupView, teams: Map<number, Team>) {
  const slot = (x: LineupView["picks"][number]): SlotData => ({
    id: x.id,
    name: x.name,
    pos: x.pos,
    team: x.team !== null ? (teams.get(x.team) ?? null) : null,
    points: x.points,
    captain: x.captain ?? x.id === l.captain,
    luxury: !!x.luxury,
    fromBench: x.from_bench,
    benched: x.benched,
    bonus: x.bonus ?? 0,
  });
  const starters = l.picks.filter((x) => x.role === "titular").map(slot);
  const reserves: Partial<Record<FieldPos, SlotData>> = {};
  for (const x of l.picks) if (x.role === "reserva" && FIELD_POS.includes(x.pos as FieldPos)) reserves[x.pos as FieldPos] = slot(x);
  const c = l.picks.find((x) => x.role === "tecnico");
  return { starters, reserves, coach: c ? slot(c) : null };
}

function LineupModal({ server, comp, userId, title, round, teams, onClose }: { server: Server; comp: string; userId: string; title: string; round: number; teams: Map<number, Team>; onClose: () => void }) {
  const [l, setL] = useState<LineupView | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    api<LineupView>(`/servers/${server.id}/fantasy/${comp}/time/${userId}?rodada=${round}`)
      .then(setL)
      .catch((e) => setError(errorText(e)));
  }, [server.id, comp, userId, round]);
  const s = l ? lineupSlots(l, teams) : null;
  return (
    <Modal open onClose={onClose} label={`Time de ${title}`} className="w-[min(560px,100%)] p-4">
      <div className="mb-3 flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <p className="label text-ember-2">Rodada {round}</p>
          <h2 className="truncate font-display text-[22px] font-bold">{title}</h2>
        </div>
        {l && <span className="font-display text-[26px] font-bold tabular-nums">{pts(l.points)}</span>}
        <CloseButton onClick={onClose} />
      </div>
      {error && <p className="text-[14px] text-ember-2">{error}</p>}
      {l && s && <Pitch formation={l.formation} starters={s.starters} reserves={s.reserves} coach={s.coach} show="points" />}
      {l && <BonusChips l={l} />}
      {l?.live && <Tip>Parcial ao vivo: atualiza com a súmula de cada jogo a cada 20 minutos, mais ou menos (até a primeira chegar, contam só gols e cartões).</Tip>}
      {l && !l.live && l.points === null && <Tip>Os pontos aparecem quando os jogos começam.</Tip>}
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Confronto direto: duelos sorteados a cada rodada                     */
/* ------------------------------------------------------------------ */

function DuelsPanel({ server, comp, round, meId, tick }: { server: Server; comp: string; round: number; meId: string; tick: number }) {
  const [d, setD] = useState<Duels | null>(null);
  useEffect(() => {
    let alive = true;
    api<Duels>(`/servers/${server.id}/fantasy/${comp}/confrontos?rodada=${round}`)
      .then((x) => alive && setD(x))
      .catch(() => alive && setD(null));
    return () => {
      alive = false;
    };
  }, [server.id, comp, round, tick]);
  if (!d || (!d.pairs.length && !d.table.length)) return null;
  const side = (x: DuelSide, win: boolean | null, right = false) => (
    <span className={`flex min-w-0 flex-1 items-center gap-2 ${right ? "flex-row-reverse text-right" : ""}`}>
      {x.crest ? <Crest team={crestTeam(x.crest, x.team_name)} size={22} /> : <Avatar name={x.display_name} avatar={x.avatar} size={24} />}
      <span className="min-w-0">
        <span className={`block truncate text-[13.5px] font-semibold ${x.id === meId ? "text-ember-2" : ""}`}>{x.team_name || x.display_name}</span>
        <span className={`block text-[12px] tabular-nums ${win === true ? "text-[#7ef0b4]" : win === false ? "text-oat/35" : "text-oat/55"}`}>{pts(x.points ?? null)}</span>
      </span>
    </span>
  );
  return (
    <div className="mt-7">
      <p className="flex items-center gap-2 font-display text-[18px] font-bold">
        <Swords className="size-5 text-ember-2" /> Confrontos da rodada {d.round}
        {d.live && <span className="rounded-full bg-[#ff5b5b]/12 px-2 py-0.5 text-[11.5px] font-semibold text-[#ff9b9b]">ao vivo</span>}
      </p>
      <p className="mt-1 text-[12.5px] text-oat/45">Toda rodada a turma é sorteada em duelos: quem fizer mais pontos ganha (vitória vale 3, empate 1).</p>
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        {d.pairs.map((p) => (
          <div key={`${p.a.id}-${p.b.id}`} className="flex items-center gap-2 rounded-[12px] bg-cocoa-2 px-3 py-2.5">
            {side(p.a, p.result === null ? null : p.result === 1 ? true : p.result === -1 ? false : null)}
            <span className="shrink-0 text-[11px] font-bold text-oat/35">X</span>
            {side(p.b, p.result === null ? null : p.result === -1 ? true : p.result === 1 ? false : null, true)}
          </div>
        ))}
      </div>
      {d.bye && <p className="mt-2 text-[12.5px] text-oat/45">De folga nesta rodada: {d.bye.team_name || d.bye.display_name}.</p>}
      {d.table.length > 0 && (
        <table className="mt-4 w-full text-[13px]">
          <thead>
            <tr className="text-left text-[11.5px] text-oat/40">
              <th className="py-1 font-medium">Tabela dos confrontos</th>
              <th className="w-9 text-center font-medium">P</th>
              <th className="w-9 text-center font-medium">V</th>
              <th className="w-9 text-center font-medium">E</th>
              <th className="w-9 text-center font-medium">D</th>
            </tr>
          </thead>
          <tbody>
            {d.table.map((t, i) => (
              <tr key={t.user.id} className={`border-t border-white/[0.04] ${t.user.id === meId ? "text-ember-2" : ""}`}>
                <td className="truncate py-1.5">
                  {i + 1}. {t.user.team_name || t.user.display_name}
                </td>
                <td className="text-center font-bold tabular-nums">{t.pts}</td>
                <td className="text-center tabular-nums text-oat/60">{t.v}</td>
                <td className="text-center tabular-nums text-oat/60">{t.e}</td>
                <td className="text-center tabular-nums text-oat/60">{t.d}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Ajustes do dono                                                      */
/* ------------------------------------------------------------------ */

export function ConfigPanel({ server, league, onSaved }: { server: Server; league: League; onSaved: (l: League) => void }) {
  const [comps, setComps] = useState<string[]>(league.comps.map((c) => c.code));
  const [currency, setCurrency] = useState(league.currency);
  const [prize, setPrize] = useState(league.prize);
  const [mult, setMult] = useState(league.captain_mult);
  const [channel, setChannel] = useState(league.channel_id ?? "");
  const textChannels = server.channels.filter((c) => c.type === "text");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const save = async () => {
    setBusy(true);
    setError("");
    try {
      const l = await api<League>(`/servers/${server.id}/fantasy`, { method: "PATCH", json: { comps, currency, prize, captain_mult: mult, channel_id: channel } });
      onSaved(l);
      toast("Fantasy atualizado.");
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-[620px]">
      <Section title="Campeonatos" hint="Cada campeonato é uma liga à parte: um time, um saldo e um ranking para cada.">
        <div className="grid gap-1.5 sm:grid-cols-2">
          {league.available.map((c) => {
            const on = comps.includes(c.code);
            return (
              <label key={c.code} className={`press flex cursor-pointer items-center gap-2.5 rounded-[10px] px-3 py-2 ring-1 ${on ? "bg-ember/15 ring-ember/50" : "bg-cocoa-3 ring-transparent hover:bg-cocoa-4"}`}>
                <input type="checkbox" checked={on} onChange={() => setComps(on ? comps.filter((x) => x !== c.code) : [...comps, c.code])} className="accent-[var(--color-ember)]" />
                <span className="text-[14px]">{c.name}</span>
              </label>
            );
          })}
        </div>
      </Section>
      <Section title="Nome da moeda" hint="Só um nome para o dinheiro do jogo. Todo mundo começa com 100, e ele não vale nada fora daqui.">
        <input value={currency} onChange={(e) => setCurrency(e.target.value)} maxLength={20} placeholder="moedas" className="w-full rounded-[10px] bg-cocoa-0/60 px-3 py-2 text-[14px] outline-none ring-1 ring-white/[0.06] focus:ring-ember/60" />
      </Section>
      <Section title="Prêmio" hint="Texto livre que aparece no ranking (ex.: quem ganhar escolhe o próximo jogo). O app não guarda nem mexe com dinheiro.">
        <textarea value={prize} onChange={(e) => setPrize(e.target.value)} maxLength={500} rows={3} className="w-full resize-y rounded-[10px] bg-cocoa-0/60 px-3 py-2 text-[14px] outline-none ring-1 ring-white/[0.06] focus:ring-ember/60" />
      </Section>
      <Section title="Capitão" hint="Os pontos do capitão são multiplicados por este valor.">
        <div className="flex gap-1.5">
          {league.captain_options.map((m) => (
            <button key={m} type="button" onClick={() => setMult(m)} className={`press rounded-full px-4 py-1.5 text-[14px] font-semibold ${m === mult ? "bg-oat text-cocoa-0" : "bg-cocoa-3 text-oat/60 hover:bg-cocoa-4"}`}>
              {m.toLocaleString("pt-BR")}×
            </button>
          ))}
        </div>
      </Section>
      <Section title="Resumo da rodada" hint="Quando a rodada fecha, o Fantasy posta neste canal o mito, o lanterna, o capitão que zerou e quem mais subiu. No fim da temporada, o campeão vai para o Hall da Fama.">
        <Lista value={channel} onChange={(e) => setChannel(e.target.value)} className="w-full rounded-[10px] bg-cocoa-0/60 px-3 py-2 text-[14px] outline-none ring-1 ring-white/[0.06] focus:ring-ember/60">
          <option value="">Primeiro canal de texto ({textChannels[0] ? `#${textChannels[0].name}` : "nenhum"})</option>
          {textChannels.map((c) => (
            <option key={c.id} value={c.id}>
              #{c.name}
            </option>
          ))}
        </Lista>
      </Section>
      <FormError>{error}</FormError>
      <button type="button" onClick={save} disabled={busy} className="press mt-4 rounded-[10px] bg-ember px-5 py-2 text-[14px] font-semibold text-white disabled:opacity-50">
        {busy ? "Salvando…" : "Salvar"}
      </button>
    </div>
  );
}
