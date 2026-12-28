/** Silêncio com hora para acabar: 1 hora, 8 horas, até amanhã ou sempre. Vale para servidor, canal e conversa. */

export type MuteFor = "1h" | "8h" | "amanha" | "sempre";
export const MUTE_FOR: MuteFor[] = ["1h", "8h", "amanha", "sempre"];

export interface Mutes {
  servers: string[];
  channels: string[];
  /** id -> até quando (ms). Quem não está aqui fica em silêncio até a pessoa tirar. */
  until: Record<string, number>;
}

const HOUR = 3600_000;
const WAKE = 8;

/** Até quando vale, em ms (null = sempre). "Até amanhã" é até as 8h; de madrugada, as 8h do mesmo dia. */
export function untilOf(choice: MuteFor, now: number): number | null {
  if (choice === "1h") return now + HOUR;
  if (choice === "8h") return now + 8 * HOUR;
  if (choice === "sempre") return null;
  const d = new Date(now);
  if (d.getHours() >= 5) d.setDate(d.getDate() + 1);
  d.setHours(WAKE, 0, 0, 0);
  return d.getTime();
}

const on = (list: string[], until: Record<string, number>, id: string, now: number) => list.includes(id) && (until[id] ?? Infinity) > now;

export function mutedAt(s: Mutes, serverId: string | null | undefined, channelId: string, now: number): boolean {
  return on(s.channels, s.until, channelId, now) || (!!serverId && on(s.servers, s.until, serverId, now));
}
export const serverMutedAt = (s: Mutes, serverId: string, now: number) => on(s.servers, s.until, serverId, now);
export const channelMutedAt = (s: Mutes, channelId: string, now: number) => on(s.channels, s.until, channelId, now);

/** Liga ou muda o silêncio de um id. */
export function withMute(s: Mutes, kind: "servers" | "channels", id: string, until: number | null): Mutes {
  const next = { servers: s.servers, channels: s.channels, until: { ...s.until } };
  if (!next[kind].includes(id)) next[kind] = [...next[kind], id];
  if (until === null) delete next.until[id];
  else next.until[id] = until;
  return next;
}
export function withoutMute(s: Mutes, kind: "servers" | "channels", id: string): Mutes {
  const until = { ...s.until };
  delete until[id];
  return { servers: s.servers, channels: s.channels, [kind]: s[kind].filter((x) => x !== id), until } as Mutes;
}

/** Tira os que já venceram. Devolve null quando não há nada para tirar. */
export function pruneMutes(s: Mutes, now: number): Mutes | null {
  const over = new Set(Object.entries(s.until).filter(([, t]) => t <= now).map(([id]) => id));
  if (!over.size) return null;
  const keep = (l: string[]) => l.filter((x) => !over.has(x));
  return { servers: keep(s.servers), channels: keep(s.channels), until: Object.fromEntries(Object.entries(s.until).filter(([id]) => !over.has(id))) };
}

/** O próximo a vencer (ms), ou null. */
export function nextExpiry(s: Mutes): number | null {
  const all = Object.values(s.until);
  return all.length ? Math.min(...all) : null;
}

/** "até 18:30", "até amanhã, 08:00" ou "" (sempre). */
export function untilText(until: number | undefined, now: number): string {
  if (!until) return "";
  const d = new Date(until);
  const hm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  return d.toDateString() === new Date(now).toDateString() ? `até ${hm}` : `até amanhã, ${hm}`;
}

/** Lê o que estava guardado no aparelho sem confiar no formato. */
export function cleanUntil(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== "object") return {};
  return Object.fromEntries(Object.entries(raw as Record<string, unknown>).filter((e): e is [string, number] => typeof e[1] === "number" && Number.isFinite(e[1]) && e[1] > 0));
}
