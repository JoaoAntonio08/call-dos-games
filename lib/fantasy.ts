/* Fantasy: tipos da API e as contas do time feitas no aparelho (o servidor confere tudo de novo). */

import type { Media } from "./types";

export type Pos = "GOL" | "ZAG" | "LAT" | "MEI" | "ATA" | "TEC";
export type FieldPos = Exclude<Pos, "TEC">;
export const FIELD_POS: FieldPos[] = ["GOL", "ZAG", "LAT", "MEI", "ATA"];

export const POS_NAME: Record<Pos, string> = { GOL: "Goleiro", ZAG: "Zagueiro", LAT: "Lateral", MEI: "Meia", ATA: "Atacante", TEC: "Técnico" };
export const POS_SHORT: Record<Pos, string> = { GOL: "GOL", ZAG: "ZAG", LAT: "LAT", MEI: "MEI", ATA: "ATA", TEC: "TÉC" };

export const FORMATIONS: Record<string, Record<FieldPos, number>> = {
  "3-4-3": { GOL: 1, ZAG: 3, LAT: 0, MEI: 4, ATA: 3 },
  "3-5-2": { GOL: 1, ZAG: 3, LAT: 0, MEI: 5, ATA: 2 },
  "4-3-3": { GOL: 1, ZAG: 2, LAT: 2, MEI: 3, ATA: 3 },
  "4-4-2": { GOL: 1, ZAG: 2, LAT: 2, MEI: 4, ATA: 2 },
  "4-5-1": { GOL: 1, ZAG: 2, LAT: 2, MEI: 5, ATA: 1 },
  "5-3-2": { GOL: 1, ZAG: 3, LAT: 2, MEI: 3, ATA: 2 },
  "5-4-1": { GOL: 1, ZAG: 3, LAT: 2, MEI: 4, ATA: 1 },
};

/** Siglas dos lances, na ordem em que aparecem. */
export const SCOUTS: { key: string; name: string; good: boolean }[] = [
  { key: "G", name: "Gols", good: true },
  { key: "A", name: "Assistências", good: true },
  { key: "FD", name: "Finalizações no gol", good: true },
  { key: "FF", name: "Finalizações para fora", good: true },
  { key: "FT", name: "Bolas na trave", good: true },
  { key: "PS", name: "Pênaltis sofridos", good: true },
  { key: "FS", name: "Faltas sofridas", good: true },
  { key: "DS", name: "Desarmes (do setor)", good: true },
  { key: "DE", name: "Defesas", good: true },
  { key: "DP", name: "Pênaltis defendidos", good: true },
  { key: "SG", name: "Jogos sem sofrer gol", good: true },
  { key: "V", name: "Vitórias", good: true },
  { key: "E", name: "Empates", good: true },
  { key: "GS", name: "Gols sofridos", good: false },
  { key: "FC", name: "Faltas cometidas", good: false },
  { key: "I", name: "Impedimentos", good: false },
  { key: "PC", name: "Pênaltis cometidos", good: false },
  { key: "PP", name: "Pênaltis perdidos", good: false },
  { key: "CA", name: "Cartões amarelos", good: false },
  { key: "CV", name: "Cartões vermelhos", good: false },
  { key: "GC", name: "Gols contra", good: false },
];

export interface Comp {
  code: string;
  name: string;
}
export interface League {
  currency: string;
  prize: string;
  captain_mult: number;
  comps: Comp[];
  available: Comp[];
  captain_options: number[];
  /** canal do resumo da rodada (null = o primeiro canal de texto aberto) */
  channel_id: string | null;
  can_edit: boolean;
}
export interface Round {
  numero: number | null;
  status: "aberto" | "fechado" | "fim" | "sem_dados";
  fecha_em: string | null;
}
export interface Team {
  id: number;
  name: string;
  short: string;
  abbr: string;
  color: string;
  alt_color: string;
}
export interface Player {
  id: number;
  name: string;
  pos: Pos;
  team: number;
  price: number;
  variation: number;
  mv: number;
  games: number;
  avg: number | null;
  /** média e lances estimados pelos números da temporada na ESPN (ainda sem rodadas nossas suficientes) */
  estimated?: boolean;
  home_avg: number | null;
  home_games: number;
  away_avg: number | null;
  away_games: number;
  last: number | null;
  scouts: Record<string, number>;
}
export interface Game {
  id: string;
  kickoff: string;
  state: string;
  home_team: number | null;
  away_team: number | null;
  home_name: string;
  away_name: string;
  home_goals: number | null;
  away_goals: number | null;
}
export interface Market {
  comp: string;
  season: number;
  rodada: Round;
  teams: Team[];
  games: Game[];
  /** times que jogam na rodada; null = ainda não dá para saber */
  playing: number[] | null;
  players: Player[];
}
export interface Pick {
  id: number;
  role: "titular" | "reserva" | "tecnico";
  name: string;
  pos: Pos;
  team: number;
  price: number;
}
export interface Squad {
  comp: string;
  season: number;
  name: string;
  cash: number;
  value: number;
  formation: string;
  captain: number | null;
  /** reserva de luxo (um dos reservas) */
  luxury?: number | null;
  crest: MyCrest | null;
  picks: Pick[];
  history: { round: number; points: number | null }[];
  rodada: Round;
  league: { currency: string; prize: string; captain_mult: number };
}
/** Escudo que a pessoa desenhou para o time dela. */
export interface MyCrest {
  color: string;
  alt_color: string;
  abbr: string;
}
/** O escudo da pessoa no formato dos escudos dos clubes (para reaproveitar o desenho). */
export function crestTeam(c: MyCrest | null | undefined, name: string): Team | null {
  if (!c) return null;
  return { id: -1, name, short: name, abbr: c.abbr, color: c.color, alt_color: c.alt_color };
}
export interface DuelSide {
  id: string;
  display_name: string;
  avatar: Media | null;
  team_name: string;
  crest: MyCrest | null;
  points?: number | null;
}
export interface Duels {
  round: number | null;
  live: boolean;
  pairs: { a: DuelSide; b: DuelSide; result: 1 | 0 | -1 | null }[];
  bye: DuelSide | null;
  table: { user: DuelSide; v: number; e: number; d: number; pts: number; pro: number }[];
}
export interface Trophy {
  key: string;
  emoji: string;
  name: string;
  rule: string;
  count: number;
}

export interface RankPerson {
  user: { id: string; display_name: string; avatar: Media | null };
  team_name: string;
  crest?: MyCrest | null;
  total: number;
  rounds: number;
  round_points: number | null;
  played_round: boolean;
  patrimonio: number;
}
export interface Ranking {
  rodada: Round;
  shown_round: number | null;
  /** rodada rolando: os pontos são parciais */
  live?: boolean;
  league: { currency: string; prize: string; captain_mult: number };
  people: RankPerson[];
}
export interface LineupPick {
  id: number;
  role: Pick["role"];
  pos: Pos;
  name: string;
  team: number | null;
  points: number | null;
  from_bench: boolean;
  benched: boolean;
  /** reserva de luxo que entrou (tomou a vaga do pior titular da posição) */
  luxury?: boolean;
  /** quem ficou com a braçadeira no fim (o luxo herda a do capitão que ele tirou) */
  captain?: boolean;
  /** bônus de setor (ataque, garçom), fora o capitão */
  bonus?: number;
}
export type Bonus = "ataque" | "garcom";
/** Bônus de setor: nome e regra, para a tela explicar. */
export const BONUSES: Record<Bonus, { name: string; rule: string }> = {
  ataque: { name: "Bônus de ataque", rule: "todos os atacantes escalados marcam (no mínimo 2): +3 para cada atacante" },
  garcom: { name: "Bônus garçom", rule: "2 ou mais meias dão assistência: +1,5 para cada meia" },
};

export interface LineupView {
  round: number;
  formation: string;
  captain: number | null;
  points: number | null;
  live?: boolean;
  bonuses?: Bonus[];
  picks: LineupPick[];
}
export interface PlayerHistory {
  id: number;
  name: string;
  pos: Pos;
  games: { round: number | null; kickoff: string; home: boolean; opponent: string; points: number; minutes: number; scouts: Record<string, number>; score: [number | null, number | null] }[];
}

/** O time sendo montado (antes de salvar). */
export interface Draft {
  formation: string;
  starters: number[];
  reserves: number[];
  coach: number | null;
  captain: number | null;
  /** reserva de luxo: um dos reservas; no fim da rodada entra no lugar do pior titular da posição se fizer mais */
  luxury: number | null;
}

/** O luxo só vale enquanto está no banco. */
const keepLux = (d: Draft): Draft => (d.luxury !== null && !d.reserves.includes(d.luxury) ? { ...d, luxury: null } : d);

export function draftFrom(s: Squad): Draft {
  return {
    formation: s.formation,
    starters: s.picks.filter((p) => p.role === "titular").map((p) => p.id),
    reserves: s.picks.filter((p) => p.role === "reserva").map((p) => p.id),
    coach: s.picks.find((p) => p.role === "tecnico")?.id ?? null,
    captain: s.captain,
    luxury: s.luxury ?? null,
  };
}

export function draftIds(d: Draft): number[] {
  return [...d.starters, ...d.reserves, ...(d.coach !== null ? [d.coach] : [])];
}

export function sameDraft(a: Draft, b: Draft): boolean {
  const key = (d: Draft) => JSON.stringify([d.formation, [...d.starters].sort(), [...d.reserves].sort(), d.coach, d.captain, keepLux(d).luxury]);
  return key(a) === key(b);
}

type PosOf = (id: number) => Pos | undefined;

/** Muda a formação mantendo quem ainda cabe (os primeiros de cada posição). */
export function changeFormation(d: Draft, formation: string, pos: PosOf): Draft {
  const want = FORMATIONS[formation];
  const count: Record<string, number> = {};
  const starters = d.starters.filter((id) => {
    const p = pos(id);
    if (!p || p === "TEC") return false;
    count[p] = (count[p] ?? 0) + 1;
    return count[p] <= want[p];
  });
  return { ...d, formation, starters, captain: d.captain !== null && starters.includes(d.captain) ? d.captain : null };
}

/** Coloca um jogador no time: titular se houver vaga na posição, senão reserva. Devolve null se não couber. */
export function addToDraft(d: Draft, p: { id: number; pos: Pos }, pos: PosOf): Draft | null {
  if (draftIds(d).includes(p.id)) return d;
  if (p.pos === "TEC") return { ...d, coach: p.id };
  const used = d.starters.filter((id) => pos(id) === p.pos).length;
  if (used < FORMATIONS[d.formation][p.pos]) return { ...d, starters: [...d.starters, p.id] };
  if (!d.reserves.some((id) => pos(id) === p.pos)) return { ...d, reserves: [...d.reserves, p.id] };
  return null;
}

export function removeFromDraft(d: Draft, id: number): Draft {
  return keepLux({
    ...d,
    starters: d.starters.filter((x) => x !== id),
    reserves: d.reserves.filter((x) => x !== id),
    coach: d.coach === id ? null : d.coach,
    captain: d.captain === id ? null : d.captain,
  });
}

/** Troca titular e reserva da mesma posição. */
export function swapBench(d: Draft, reserve: number, pos: PosOf): Draft {
  const p = pos(reserve);
  const starter = d.starters.find((id) => pos(id) === p);
  if (starter === undefined) return keepLux({ ...d, reserves: d.reserves.filter((x) => x !== reserve), starters: [...d.starters, reserve] });
  return keepLux({
    ...d,
    starters: d.starters.map((x) => (x === starter ? reserve : x)),
    reserves: d.reserves.map((x) => (x === reserve ? starter : x)),
    captain: d.captain === starter ? null : d.captain,
  });
}

/** Quem o saldo paga: titulares e técnico. Reserva não custa (como no Cartola). */
export function paidIds(d: Draft): number[] {
  return [...d.starters, ...(d.coach !== null ? [d.coach] : [])];
}

/** Teto de preço do reserva de cada posição: o titular mais barato dela. */
export function benchLimit(d: Draft, pos: PosOf, price: (id: number) => number): Partial<Record<FieldPos, number>> {
  const out: Partial<Record<FieldPos, number>> = {};
  for (const id of d.starters) {
    const p = pos(id);
    if (!p || p === "TEC") continue;
    out[p] = Math.min(out[p] ?? Infinity, price(id));
  }
  return out;
}

/** Reservas mais caros que o titular mais barato da posição (o servidor não deixa salvar assim). */
export function benchTooExpensive(d: Draft, pos: PosOf, price: (id: number) => number): { id: number; limit: number }[] {
  const limit = benchLimit(d, pos, price);
  return d.reserves.flatMap((id) => {
    const p = pos(id);
    const max = p && p !== "TEC" ? limit[p] : undefined;
    return max !== undefined && price(id) > max + 1e-9 ? [{ id, limit: max }] : [];
  });
}

/** Saldo depois de salvar: vende quem saiu e compra quem entrou, pelo preço de agora. Reserva não entra na conta. */
export function cashAfter(cash: number, saved: Draft, draft: Draft, price: (id: number) => number): number {
  const before = new Set(paidIds(saved));
  const after = new Set(paidIds(draft));
  let c = cash;
  before.forEach((id) => {
    if (!after.has(id)) c += price(id);
  });
  after.forEach((id) => {
    if (!before.has(id)) c -= price(id);
  });
  return Math.round(c * 100) / 100;
}

/** O que falta para o time poder salvar (vazio = pronto). */
export function missing(d: Draft, pos: PosOf): string[] {
  const want = FORMATIONS[d.formation];
  const out: string[] = [];
  for (const p of FIELD_POS) {
    const n = want[p] - d.starters.filter((id) => pos(id) === p).length;
    if (n > 0) out.push(`${n} ${POS_NAME[p].toLowerCase()}${n > 1 ? "s" : ""}`);
  }
  if (d.coach === null) out.push("o técnico");
  if (d.captain === null && out.length === 0) out.push("o capitão");
  return out;
}

export const money = (n: number | null | undefined) =>
  n === null || n === undefined ? "—" : n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const pts = (n: number | null | undefined) =>
  n === null || n === undefined ? "—" : n.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

export function whenText(iso: string | null): string {
  if (!iso) return "";
  return new Date(iso)
    .toLocaleString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })
    .replace(".", "");
}
