// Os eventos que nós preparamos para o app inteiro. Cada um é só dados (lib/efeitos.ts: ThemedEvent) e liga
// e desliga sozinho pela data de Brasília. Nada de nome, logo ou arte de marca: a referência vem só de cor,
// clima e efeito (ex.: a estreia verde e metálica, sem citar o filme).
// Para criar um: copie um item, troque as datas, as cores e os efeitos (a lista está em lib/efeitos.ts: EFFECTS).
import type { ThemedEvent } from "./efeitos";

const pad = (n: number) => String(n).padStart(2, "0");
const iso = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86400000);

/** Domingo de Páscoa (calendário gregoriano), para achar o Carnaval: a terça é 47 dias antes. */
export function easter(year: number): Date {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(year, month - 1, day));
}

/** Meia-noite de Brasília daquele dia, para a contagem da faixa. */
const midnightBR = (date: string) => `${date}T03:00:00Z`;

/** Eventos de um ano (os que atravessam a virada ficam no ano em que começam). */
function yearEvents(y: number): ThemedEvent[] {
  const carnaval = addDays(easter(y), -47);
  const list: ThemedEvent[] = [
    {
      id: `app:carnaval-${y}`,
      scope: "app",
      name: "Carnaval da turma",
      tagline: "Serpentina liberada, juízo opcional.",
      start: iso(addDays(carnaval, -3)),
      end: iso(addDays(carnaval, 1)),
      colors: { accent: "#e5398c", tint: "#7c3aed", second: "#facc15" },
      effects: ["cores", "faixa", "confete", "faiscas", "nome"],
      icon: "🎭",
    },
    {
      id: `app:mentira-${y}`,
      scope: "app",
      name: "Dia da mentira",
      tagline: "Hoje nada aqui é o que parece. Ou é?",
      start: `${y}-04-01`,
      end: `${y}-04-01`,
      colors: { accent: "#22c55e", tint: "#f97316" },
      effects: ["cores", "faixa", "nome"],
      icon: "🃏",
    },
    {
      id: `app:namorados-${y}`,
      scope: "app",
      name: "Semana dos namorados",
      tagline: "Para quem tem dupla, e para quem joga solo também.",
      start: `${y}-06-10`,
      end: `${y}-06-12`,
      colors: { accent: "#f43f5e", tint: "#ec4899", second: "#fda4af" },
      effects: ["cores", "faixa", "coracoes", "faiscas"],
      icon: "💘",
    },
    {
      id: `app:dia-gamer-${y}`,
      scope: "app",
      name: "Dia do gamer",
      tagline: "Hoje a call é obrigatória (mentira, mas bem que podia).",
      start: `${y}-08-29`,
      end: `${y}-08-29`,
      colors: { accent: "#22d3ee", tint: "#6366f1", second: "#a78bfa" },
      effects: ["cores", "faixa", "brasas", "faiscas", "nome"],
      icon: "🎮",
    },
    {
      id: `app:terror-${y}`,
      scope: "app",
      name: "Noite do medo",
      tagline: "Se a luz piscar, não foi a internet.",
      start: `${y}-10-29`,
      end: `${y}-10-31`,
      colors: { accent: "#f97316", tint: "#7c3aed", second: "#a3e635" },
      effects: ["cores", "faixa", "nevoa", "po"],
      icon: "🎃",
    },
    {
      id: `app:natal-${y}`,
      scope: "app",
      name: "Natal da turma",
      tagline: "Neve no app, panetone na mão.",
      start: `${y}-12-20`,
      end: `${y}-12-26`,
      countdown: midnightBR(`${y}-12-25`),
      colors: { accent: "#dc2626", tint: "#16a34a", second: "#fbbf24" },
      effects: ["cores", "faixa", "neve", "faiscas"],
      icon: "🎄",
    },
    {
      id: `app:virada-${y}`,
      scope: "app",
      name: `Virada para ${y + 1}`,
      tagline: "Contagem rolando. Quem vai estar na call à meia-noite?",
      start: `${y}-12-30`,
      end: `${y + 1}-01-01`,
      countdown: midnightBR(`${y + 1}-01-01`),
      colors: { accent: "#eab308", tint: "#6366f1", second: "#f5f5f4" },
      effects: ["cores", "faixa", "confete", "faiscas", "brasas"],
      icon: "🎆",
    },
  ];
  return list;
}

/** Estreias e datas que só acontecem uma vez (com ano certo). A referência é só de clima: cor, metal, runas, estalo. */
const ONE_OFF: ThemedEvent[] = [
  {
    id: "app:trono-de-ferro-2026",
    scope: "app",
    name: "Era do Trono de Ferro",
    tagline: "Armaduras verdes, runas acesas. E cuidado com o estalo.",
    start: "2026-12-14",
    end: "2026-12-19",
    colors: { accent: "#4d7c0f", tint: "#3f6212", second: "#a8a29e" },
    effects: ["cores", "faixa", "po", "brasas", "nome"],
    icon: "🛡️",
  },
];

/** Todos os eventos do app que podem valer perto desta data (ano passado, este e o próximo). */
export function appEventsFor(now = Date.now()): ThemedEvent[] {
  const y = new Date(now - 3 * 3600 * 1000).getUTCFullYear();
  return [...ONE_OFF, ...yearEvents(y - 1), ...yearEvents(y), ...yearEvents(y + 1)];
}
