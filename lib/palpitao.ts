// Contas do Palpitão no navegador: só para mostrar. Quem decide é o servidor (backend/app/palpites.py).
import { awardsNight } from "./eventos-app.ts";

export interface Palpite {
  id: string;
  author_id: string | null;
  question: string;
  pack: string;
  closes_at: string;
  status: "open" | "closed" | "done" | "void";
  winner: number | null;
  settled_by: string | null;
  settled_at: string | null;
  options: { text: string; fichas: number; count: number; people: string[] }[];
  me: { option: number; fichas: number; back: number } | null;
}
export interface Palpitao {
  fichas: number;
  help: boolean;
  min: number;
  max: number;
  items: Palpite[];
  ranking: { user_id: string; fichas: number; hits: number; total: number }[];
  packs: { pack: string; user_id: string; hits: number; total: number }[];
}

export const num = (n: number) => n.toLocaleString("pt-BR");

/** Quanto voltaria se `option` ganhasse e a pessoa pusesse `mine` nela agora. */
export function wouldReturn(p: Palpite, option: number, mine: number): number {
  if (mine <= 0) return 0;
  const others = p.options.map((o, i) => o.fichas - (p.me?.option === i ? p.me.fichas : 0));
  const pot = others.reduce((a, b) => a + b, 0) + mine;
  const right = others[option] + mine;
  return Math.max(Math.floor((pot * mine) / right), Math.ceil((mine * 11) / 10));
}

/** "fecha em 3 h", "fecha em 2 dias"… */
export function closesIn(iso: string, now: number): string {
  const m = Math.ceil((Date.parse(iso) - now) / 60_000);
  if (m <= 0) return "fechado";
  if (m < 60) return `fecha em ${m} min`;
  if (m < 48 * 60) return `fecha em ${Math.round(m / 60)} h`;
  return `fecha em ${Math.round(m / 1440)} dias`;
}

/** As categorias que a turma costuma discutir na noite da premiação. Os indicados quem escreve é a turma. */
export const AWARDS = ["Jogo do ano", "Melhor história", "Melhor trilha sonora", "Melhor direção de arte", "Melhor jogo independente", "Melhor para jogar junto", "Melhor atuação", "Mais esperado do ano que vem"];

/** De um mês antes até a noite da premiação: o ano dela (senão, null). */
export function awardsSeason(now = Date.now()): { year: number; pack: string; night: string } | null {
  const today = new Date(now - 3 * 3_600_000).toISOString().slice(0, 10);
  const year = Number(today.slice(0, 4));
  const night = awardsNight(year);
  const days = (Date.parse(night) - Date.parse(today)) / 86_400_000;
  if (days >= 0 && days <= 30) return { year, pack: `premiacao:${year}`, night };
  return null;
}
export const packName = (pack: string) => (pack.startsWith("premiacao:") ? `Noite da premiação ${pack.slice(10)}` : pack);
