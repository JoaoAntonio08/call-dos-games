/** Times aleatórios da call: quem sorteia manda o resultado pronto para todo mundo ver igual. */

export interface TeamMember {
  identity: string;
  name: string;
}

export interface Team {
  name: string;
  color: string;
  members: TeamMember[];
}

export interface Teams {
  id: string;
  at: number;
  by: string;
  teams: Team[];
}

export const TEAM_STYLES = [
  { name: "Azul", color: "#5865f2" },
  { name: "Amarelo", color: "#f0b232" },
  { name: "Verde", color: "#23a55a" },
  { name: "Rosa", color: "#eb459e" },
] as const;

export const MAX_TEAMS = TEAM_STYLES.length;

/** Embaralha e reparte: os times ficam com o mesmo tamanho (no máximo 1 de diferença), e a sobra cai num time qualquer. */
export function splitTeams(people: TeamMember[], n: number, rng: () => number = Math.random): Team[] {
  const pool = [...new Map(people.map((p) => [p.identity, p])).values()];
  // nunca mais times que pessoas (time vazio não é time); com 0 ou 1 pessoa ainda saem 2 times
  const count = Math.max(2, Math.min(MAX_TEAMS, Math.floor(n) || 2, pool.length));
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const start = Math.floor(rng() * count);
  const teams: Team[] = TEAM_STYLES.slice(0, count).map((s) => ({ name: s.name, color: s.color, members: [] }));
  pool.forEach((p, i) => teams[(start + i) % count].members.push(p));
  return teams;
}

/** Quem mandou o sorteio e quem está na call agora (o que quem recebe sabe por conta própria). */
export interface TeamsContext {
  /** identidade de quem mandou (a do LiveKit, que o servidor assinou) */
  sender: string;
  /** nome de quem mandou, como esta tela conhece */
  senderName: string;
  /** identidade -> nome de quem está na call agora (inclui quem recebe) */
  present: Map<string, string>;
  /** quem entrou na call há poucos segundos: pode ter chegado depois do sorteio, então pode faltar nele */
  recent?: Set<string>;
}

/**
 * Confere o que chegou pela call antes de mostrar. Recusa (null) se:
 * - o formato estiver errado ou houver menos de 2 / mais de 4 times;
 * - quem mandou não estiver na call;
 * - alguém aparecer duas vezes, ou alguém que não está na call;
 * - menos de 2 pessoas no total, algum time vazio, ou times desequilibrados (mais de 1 de diferença);
 * - quem mandou não estiver no próprio sorteio (a tela sempre sorteia todo mundo da call, inclusive quem sorteia);
 * - faltar alguém que está na call (só pode faltar quem acabou de entrar, depois do sorteio sair);
 * - o id não for um id curto de letras e números.
 * Nomes e autor vêm do que esta tela sabe, nunca do texto da mensagem.
 */
export function readTeams(msg: unknown, ctx: TeamsContext): Teams | null {
  if (!msg || typeof msg !== "object") return null;
  const m = msg as Record<string, unknown>;
  if (typeof m.id !== "string" || !/^[a-z0-9]{1,40}$/i.test(m.id)) return null;
  if (!Array.isArray(m.teams) || m.teams.length < 2 || m.teams.length > MAX_TEAMS) return null;
  if (!ctx.present.has(ctx.sender)) return null;
  const seen = new Set<string>();
  const teams: Team[] = [];
  for (const [i, t] of (m.teams as unknown[]).entries()) {
    const raw = t && typeof t === "object" ? (t as Record<string, unknown>) : null;
    if (!raw || !Array.isArray(raw.members) || raw.members.length > 50) return null;
    const members: TeamMember[] = [];
    for (const x of raw.members as unknown[]) {
      const id = x && typeof x === "object" ? (x as Record<string, unknown>).identity : undefined;
      if (typeof id !== "string" || seen.has(id) || !ctx.present.has(id)) return null;
      seen.add(id);
      members.push({ identity: id, name: (ctx.present.get(id) || "Alguém").slice(0, 40) });
    }
    teams.push({ name: TEAM_STYLES[i].name, color: TEAM_STYLES[i].color, members });
  }
  const sizes = teams.map((t) => t.members.length);
  if (seen.size < 2 || Math.min(...sizes) < 1 || Math.max(...sizes) - Math.min(...sizes) > 1) return null;
  if (!seen.has(ctx.sender)) return null;
  for (const id of ctx.present.keys()) if (!seen.has(id) && !ctx.recent?.has(id)) return null;
  const at = Number(m.at);
  return {
    id: m.id.slice(0, 40),
    at: Number.isFinite(at) && at > 0 ? Math.min(at, Date.now()) : Date.now(),
    by: ctx.senderName.slice(0, 40),
    teams,
  };
}
