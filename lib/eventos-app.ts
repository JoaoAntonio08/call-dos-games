// Os eventos que nós preparamos para o app inteiro. Cada um é só dados (lib/efeitos.ts: ThemedEvent) e liga
// e desliga sozinho pela data de Brasília. Nada de nome, logo ou arte de marca: a referência vem só de cor,
// clima e efeito (ex.: a estreia verde e metálica, sem citar o filme).
// O que se repete todo ano fica no CALENDAR; o que acontece uma vez só, no ONE_OFF.
// Aniversários e eventos de um servidor não ficam aqui: são do dono, só para aquele servidor (lib/eventos-servidor.ts).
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

/** O n-ésimo domingo do mês (Dia das Mães é o 2º de maio; Dia dos Pais, o 2º de agosto). */
function nthSunday(year: number, month: number, n: number): string {
  const first = new Date(Date.UTC(year, month - 1, 1));
  return iso(addDays(first, ((7 - first.getUTCDay()) % 7) + (n - 1) * 7));
}

/** As artes: cores e efeitos. Várias datas usam a mesma, só mudam o nome, a frase e o ícone.
 * `accent` é o fundo dos botões (texto branco por cima, então tem que ser escuro); `second` é a cor clara dos destaques. */
const ART = {
  festa: { colors: { accent: "#c2257a", tint: "#7c3aed", second: "#facc15" }, effects: ["cores", "faixa", "confete", "faiscas", "nome"] },
  travessura: { colors: { accent: "#15803d", tint: "#f97316", second: "#86efac" }, effects: ["cores", "faixa", "nome"] },
  doce: { colors: { accent: "#be3a8a", tint: "#38bdf8", second: "#fbcfe8" }, effects: ["cores", "faixa", "confete", "faiscas"] },
  brasil: { colors: { accent: "#15803d", tint: "#ca8a04", second: "#fde047" }, effects: ["cores", "faixa", "confete"] },
  homenagem: { colors: { accent: "#7e3fb5", tint: "#b45309", second: "#fcd34d" }, effects: ["cores", "faixa"] },
  amor: { colors: { accent: "#d11f48", tint: "#ec4899", second: "#fda4af" }, effects: ["cores", "faixa", "coracoes", "faiscas"] },
  familia: { colors: { accent: "#b4531a", tint: "#be185d", second: "#fed7aa" }, effects: ["cores", "faixa", "coracoes"] },
  fogueira: { colors: { accent: "#b93c0b", tint: "#b91c1c", second: "#fcd34d" }, effects: ["cores", "faixa", "brasas", "faiscas"] },
  neon: { colors: { accent: "#0e7490", tint: "#6366f1", second: "#67e8f9" }, effects: ["cores", "faixa", "brasas", "faiscas", "nome"] },
  medo: { colors: { accent: "#c2410c", tint: "#7c3aed", second: "#fdba74" }, effects: ["cores", "faixa", "nevoa", "po"] },
  natal: { colors: { accent: "#c81e1e", tint: "#16a34a", second: "#fbbf24" }, effects: ["cores", "faixa", "neve", "faiscas"] },
  virada: { colors: { accent: "#94650b", tint: "#6366f1", second: "#fde68a" }, effects: ["cores", "faixa", "confete", "faiscas", "brasas"] },
} satisfies Record<string, Pick<ThemedEvent, "colors" | "effects">>;

type DateRow = {
  id: string;
  art: keyof typeof ART;
  name: string | ((y: number) => string);
  tagline: string;
  icon: string;
  /** primeiro e último dia; "MM-DD" vale todo ano, função é para data que muda */
  days: [string, string?] | ((y: number) => [string, string?]);
  countdown?: (y: number) => string;
};

/** O calendário. Vale para qualquer ano: não precisa atualizar o app quando o ano vira.
 * Data nova = uma linha aqui, com uma arte que já existe. Se duas caem no mesmo dia, ganha a mais curta. */
const CALENDAR: DateRow[] = [
  { id: "carnaval", art: "festa", name: "Carnaval da turma", tagline: "Serpentina liberada, juízo opcional.", icon: "🎭", days: (y) => [iso(addDays(easter(y), -50)), iso(addDays(easter(y), -46))] },
  { id: "mulher", art: "homenagem", name: "Dia da Mulher", tagline: "Hoje o respeito é ainda maior. Parabéns às mulheres da turma!", icon: "💜", days: ["03-08"] },
  { id: "pascoa", art: "doce", name: "Páscoa da turma", tagline: "Quem achar o ovo escondido, divide.", icon: "🐣", days: (y) => [iso(addDays(easter(y), -2)), iso(easter(y))] },
  { id: "mentira", art: "travessura", name: "Dia da mentira", tagline: "Hoje nada aqui é o que parece. Ou é?", icon: "🃏", days: ["04-01"] },
  { id: "tiradentes", art: "brasil", name: "Tiradentes", tagline: "Feriado! Hoje a call pode começar cedo.", icon: "💛", days: ["04-21"] },
  { id: "trabalho", art: "homenagem", name: "Dia do Trabalho", tagline: "Hoje o único trampo é subir de elo.", icon: "🛠️", days: ["05-01"] },
  { id: "maes", art: "familia", name: "Dia das Mães", tagline: "Pausa a partida e vai dar um abraço nela.", icon: "💐", days: (y) => [nthSunday(y, 5, 2)] },
  { id: "namorados", art: "amor", name: "Semana dos namorados", tagline: "Para quem tem dupla, e para quem joga solo também.", icon: "💘", days: ["06-10", "06-12"] },
  { id: "junina", art: "fogueira", name: "Arraiá da turma", tagline: "Fogueira acesa e quentão na mão.", icon: "🔥", days: ["06-22", "06-29"] },
  { id: "amigo", art: "familia", name: "Dia do Amigo", tagline: "Chama aquele que sumiu da call.", icon: "🤝", days: ["07-20"] },
  { id: "pais", art: "familia", name: "Dia dos Pais", tagline: "Hoje ele escolhe o jogo.", icon: "🧔", days: (y) => [nthSunday(y, 8, 2)] },
  { id: "dia-gamer", art: "neon", name: "Dia do gamer", tagline: "Hoje a call é obrigatória (mentira, mas bem que podia).", icon: "🎮", days: ["08-29"] },
  { id: "independencia", art: "brasil", name: "Independência do Brasil", tagline: "Feriado com a turma reunida.", icon: "💛", days: ["09-07"] },
  { id: "criancas", art: "doce", name: "Dia das Crianças", tagline: "Hoje vale jogar aquele jogo da infância.", icon: "🪁", days: ["10-12"] },
  { id: "terror", art: "medo", name: "Noite do medo", tagline: "Se a luz piscar, não foi a internet.", icon: "🎃", days: ["10-29", "10-31"] },
  { id: "republica", art: "brasil", name: "Proclamação da República", tagline: "Feriado! Bora fechar um time.", icon: "💛", days: ["11-15"] },
  { id: "consciencia-negra", art: "homenagem", name: "Dia da Consciência Negra", tagline: "Dia de Zumbi: memória, orgulho e respeito.", icon: "✊🏿", days: ["11-20"] },
  { id: "natal", art: "natal", name: "Natal da turma", tagline: "Neve no app, panetone na mão.", icon: "🎄", days: ["12-20", "12-26"], countdown: (y) => midnightBR(`${y}-12-25`) },
  // começa no dia seguinte ao do Natal: uma arte passa para a outra sem buraco
  { id: "virada", art: "virada", name: (y) => `Virada para ${y + 1}`, tagline: "Contagem rolando. Quem vai estar na call à meia-noite?", icon: "🎆", days: (y) => [`${y}-12-27`, `${y + 1}-01-01`], countdown: (y) => midnightBR(`${y + 1}-01-01`) },
];

/** Eventos de um ano (os que atravessam a virada ficam no ano em que começam). */
function yearEvents(y: number): ThemedEvent[] {
  return CALENDAR.map((r) => {
    const [start, end = start] = typeof r.days === "function" ? r.days(y) : r.days.map((d) => d && `${y}-${d}`);
    return {
      id: `app:${r.id}-${y}`,
      scope: "app" as const,
      name: typeof r.name === "function" ? r.name(y) : r.name,
      tagline: r.tagline,
      icon: r.icon,
      start: start!,
      end: end!,
      countdown: r.countdown?.(y),
      colors: ART[r.art].colors,
      effects: ART[r.art].effects,
    } as ThemedEvent;
  }).sort((a, b) => length(a) - length(b));
}
const length = (e: ThemedEvent) => Date.parse(e.end) - Date.parse(e.start);

/** Nome e ícone de uma data do calendário, para o selo de participação. */
export function dateInfo(id: string, year: number): { name: string; icon: string } | null {
  const r = CALENDAR.find((x) => x.id === id);
  return r ? { name: typeof r.name === "function" ? r.name(year) : r.name, icon: r.icon } : null;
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
