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
  const count = Math.max(2, Math.min(MAX_TEAMS, Math.floor(n) || 2));
  const pool = [...new Map(people.map((p) => [p.identity, p])).values()];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const start = Math.floor(rng() * count);
  const teams: Team[] = TEAM_STYLES.slice(0, count).map((s) => ({ name: s.name, color: s.color, members: [] }));
  pool.forEach((p, i) => teams[(start + i) % count].members.push(p));
  return teams;
}

/** Confere o que chegou pela call: só aceita o formato certo, com nomes curtos. */
export function readTeams(msg: unknown): Teams | null {
  if (!msg || typeof msg !== "object") return null;
  const m = msg as Record<string, unknown>;
  if (typeof m.id !== "string" || !Array.isArray(m.teams) || m.teams.length < 2 || m.teams.length > MAX_TEAMS) return null;
  const teams: Team[] = [];
  for (const [i, t] of (m.teams as unknown[]).entries()) {
    const raw = t && typeof t === "object" ? (t as Record<string, unknown>) : null;
    if (!raw || !Array.isArray(raw.members)) return null;
    const members = (raw.members as unknown[])
      .filter((x): x is Record<string, unknown> => !!x && typeof x === "object" && typeof (x as Record<string, unknown>).identity === "string")
      .slice(0, 50)
      .map((x) => ({ identity: String(x.identity).slice(0, 80), name: String(x.name ?? "Alguém").slice(0, 40) }));
    teams.push({ name: TEAM_STYLES[i].name, color: TEAM_STYLES[i].color, members });
  }
  return { id: m.id.slice(0, 40), at: Number(m.at) || Date.now(), by: String(m.by ?? "Alguém").slice(0, 40), teams };
}
