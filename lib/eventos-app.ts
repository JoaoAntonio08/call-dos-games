// Os eventos que nós preparamos para o app inteiro. Cada um é só dados (lib/efeitos.ts: ThemedEvent) e liga
// e desliga sozinho pela data de Brasília. Nada de nome, logo ou arte de marca: a referência vem só de cor,
// clima e efeito (ex.: a estreia verde e metálica, sem citar o filme).
// O que se repete todo ano fica no CALENDAR; o que acontece uma vez só, no ONCE (o servidor tem as mesmas
// datas em backend/app/cacadas.py). Os que têm `scene` ganham uma arte própria (components/app/cenas.tsx),
// baixada só nos dias dele.
// Aniversários e eventos de um servidor não ficam aqui: são do dono, só para aquele servidor (lib/eventos-servidor.ts).
import type { SceneId, ThemedEvent } from "./efeitos";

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

/** 2ª quinta de dezembro, como costuma ser a noite da premiação dos jogos. Anunciaram outra data? Muda aqui e no servidor. */
export function awardsNight(year: number): string {
  const first = new Date(Date.UTC(year, 11, 1));
  return iso(addDays(first, ((11 - first.getUTCDay()) % 7) + 7));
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
  mel: { colors: { accent: "#a1580a", tint: "#d97706", second: "#fcd34d" }, effects: ["cores", "faixa", "polen"] },
  eclipse: { colors: { accent: "#b4430c", tint: "#1e293b", second: "#fdba74" }, effects: ["cores", "faixa"] },
  inverno: { colors: { accent: "#3a6a9b", tint: "#475569", second: "#bfdbfe" }, effects: ["cores", "faixa", "neve"] },
  mar: { colors: { accent: "#0b6f92", tint: "#0f2f4f", second: "#67e8f9" }, effects: ["cores", "faixa", "tremor"] },
  ruinas: { colors: { accent: "#2f7a45", tint: "#0f766e", second: "#99f6e4" }, effects: ["cores", "faixa", "vagalumes"] },
  brasa: { colors: { accent: "#b03a12", tint: "#475569", second: "#fdba74" }, effects: ["cores", "faixa", "brasas"] },
  espaco: { colors: { accent: "#4757c9", tint: "#1e1b4b", second: "#c7d2fe" }, effects: ["cores", "faixa", "salto"] },
  quadrinho: { colors: { accent: "#c4243a", tint: "#1d4ed8", second: "#fda4af" }, effects: ["cores", "faixa", "faiscas"] },
  estadio: { colors: { accent: "#15803d", tint: "#1d4ed8", second: "#fde047" }, effects: ["cores", "faixa", "confete"] },
  brejo: { colors: { accent: "#58750f", tint: "#4d3b1c", second: "#d9f99d" }, effects: ["cores", "faixa", "vagalumes"] },
  blocos: { colors: { accent: "#3f7d2c", tint: "#7c5a3a", second: "#bbf7d0" }, effects: ["cores", "faixa", "cubos"] },
  azar: { colors: { accent: "#7c3a94", tint: "#1f2937", second: "#ddd6fe" }, effects: ["cores", "faixa", "nevoa"] },
  bueiro: { colors: { accent: "#1c7d3c", tint: "#7e22ce", second: "#86efac" }, effects: ["cores", "faixa", "nevoa"] },
  amarela: { colors: { accent: "#a16207", tint: "#38bdf8", second: "#fde047" }, effects: ["cores", "faixa", "faiscas"] },
  gelo: { colors: { accent: "#22739c", tint: "#5b6fc7", second: "#cffafe" }, effects: ["cores", "faixa", "neve"] },
  palco: { colors: { accent: "#a05a0a", tint: "#7f1d1d", second: "#fde68a" }, effects: ["cores", "faixa", "confete"] },
  montanha: { colors: { accent: "#ad4a0c", tint: "#44403c", second: "#fcd34d" }, effects: ["cores", "faixa", "brasas"] },
  mansao: { colors: { accent: "#9b2c4a", tint: "#312e4f", second: "#fecdd3" }, effects: ["cores", "faixa", "nevoa"] },
  cacos: { colors: { accent: "#6d4fd0", tint: "#0e7490", second: "#ddd6fe" }, effects: ["cores", "faixa", "cacos"] },
  portas: { colors: { accent: "#7a4bb5", tint: "#92400e", second: "#fde68a" }, effects: ["cores", "faixa", "cacos", "brasas"] },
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
  scene?: SceneId;
};
type OnceRow = Pick<DateRow, "id" | "art" | "tagline" | "icon"> & { name: string; year: number; scene: SceneId; spans: [string, string?][]; dark?: [string, string] };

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
  { id: "premiacao", art: "palco", name: "Noite da premiação", tagline: "Quem leva o jogo do ano? Deixe o palpite antes de abrirem o envelope.", icon: "🏆", scene: "premiacao", days: (y) => [awardsNight(y)] },
  { id: "natal", art: "natal", name: "Natal da turma", tagline: "Neve no app, panetone na mão.", icon: "🎄", days: ["12-20", "12-26"], countdown: (y) => midnightBR(`${y}-12-25`) },
  // começa no dia seguinte ao do Natal: uma arte passa para a outra sem buraco
  { id: "virada", art: "virada", name: (y) => `Virada para ${y + 1}`, tagline: "Contagem rolando. Quem vai estar na call à meia-noite?", icon: "🎆", days: (y) => [`${y}-12-27`, `${y + 1}-01-01`], countdown: (y) => midnightBR(`${y + 1}-01-01`) },
];

/** Toda sexta-feira 13 do ano (de uma a três). */
const FRIDAY: Omit<DateRow, "days"> & { name: string } = { id: "sexta-treze", art: "azar", name: "Sexta-feira 13", tagline: "Não passe embaixo da escada. Nem da call sem microfone.", icon: "🐈‍⬛", scene: "sexta-treze" };
const fridays13 = (y: number) => Array.from({ length: 12 }, (_, m) => new Date(Date.UTC(y, m, 13))).filter((d) => d.getUTCDay() === 5).map(iso);

/** Eventos de um ano (os que atravessam a virada ficam no ano em que começam). */
function yearEvents(y: number): ThemedEvent[] {
  const rows: DateRow[] = [...CALENDAR, ...fridays13(y).map((d) => ({ ...FRIDAY, days: (): [string] => [d] }))];
  return rows.map((r) => {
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
      scene: r.scene,
      colors: ART[r.art].colors,
      effects: ART[r.art].effects,
    } as ThemedEvent;
  });
}
const length = (e: ThemedEvent) => Date.parse(e.end) - Date.parse(e.start);

/** Nome e ícone de uma data do calendário, para o selo de participação. */
export function dateInfo(id: string, year: number): { name: string; icon: string } | null {
  const r = [...CALENDAR, FRIDAY, ...ONCE].find((x) => x.id === id);
  return r ? { name: typeof r.name === "function" ? r.name(year) : r.name, icon: r.icon } : null;
}

/** O que só acontece uma vez (com ano certo). Nome e arte são nossos: a referência é só de clima. Quando acaba, sai do
 * app sozinho; a linha fica aqui porque a placa e o selo de quem ganhou ainda usam o nome e o ícone. */
const ONCE: OnceRow[] = [
  // a noite das três portas vem antes das três: no dia 17 as datas empatam e vale a primeira
  { id: "portas", art: "portas", scene: "portas", year: 2027, spans: [["12-17"]], name: "Noite das Três Portas", tagline: "Escolha uma porta. Quem achar os três itens abre todas.", icon: "🚪" },
  { id: "colmeia", art: "mel", scene: "colmeia", year: 2027, spans: [["01-14", "01-17"]], name: "Operação Colmeia", tagline: "Não mexe na caixa. Alguém mexeu na caixa.", icon: "🐝" },
  { id: "eclipse", art: "eclipse", scene: "eclipse", year: 2027, spans: [["02-06"]], name: "Dia do eclipse", tagline: "O maior trecho é perto das 13h20. Só olhe com óculos próprio.", icon: "🌘", dark: ["2027-02-06T16:15:00Z", "2027-02-06T16:26:00Z"] },
  { id: "inverno", art: "inverno", scene: "inverno", year: 2027, spans: [["02-11", "02-14"]], name: "Porta do Inverno", tagline: "Atrás dos casacos tem neve. E um lampião aceso.", icon: "🚪" },
  { id: "tita", art: "mar", scene: "tita", year: 2027, spans: [["03-25", "03-26"]], name: "Alerta de Titã", tagline: "Se o copo d'água tremer, desligue a câmera e corra.", icon: "🌊" },
  { id: "reino", art: "ruinas", scene: "reino", year: 2027, spans: [["04-29", "05-02"]], name: "Reino Perdido", tagline: "As pedras acenderam. Os vasos já estão com medo.", icon: "🗿" },
  { id: "dragoes", art: "brasa", scene: "dragoes", year: 2027, spans: [["05-20", "05-23"]], name: "Voo dos Dragões", tagline: "Segura firme: hoje a call é acima das nuvens.", icon: "🐉" },
  { id: "galaxia", art: "espaco", scene: "galaxia", year: 2027, spans: [["05-27", "05-30"]], name: "Sinal da Galáxia", tagline: "Entrou na call, entrou no hiperespaço.", icon: "🛰️" },
  { id: "teias", art: "quadrinho", scene: "teias", year: 2027, spans: [["06-17", "06-20"]], name: "Cidade nas Teias", tagline: "Olhe para o canto do teto antes de falar mal de alguém.", icon: "🕸️" },
  { id: "copa", art: "estadio", scene: "copa", year: 2027, spans: [["06-24"], ["06-29"], ["07-04"], ["07-25"]], name: "Copa em casa", tagline: "É aqui, é nossa, e hoje a call vira arquibancada.", icon: "⚽" },
  { id: "pantano", art: "brejo", scene: "pantano", year: 2027, spans: [["06-30", "07-03"]], name: "Volta ao Pântano", tagline: "Limpe os pés antes de sair. Aqui a lama é da casa.", icon: "🐸" },
  { id: "blocos", art: "blocos", scene: "blocos", year: 2027, spans: [["07-22", "07-25"]], name: "Mundo em Blocos", tagline: "Hoje até mensagem apagada vira cubinho.", icon: "🧱" },
  { id: "esgoto", art: "bueiro", scene: "esgoto", year: 2027, spans: [["08-14", "08-16"]], name: "Turma do Esgoto", tagline: "O cheiro é ruim, a pizza é ótima.", icon: "🍕" },
  { id: "amarela", art: "amarela", scene: "amarela", year: 2027, spans: [["09-02", "09-05"]], name: "Cidade Amarela", tagline: "Todo mundo no sofá. O controle remoto sumiu de novo.", icon: "🛋️" },
  { id: "gelo", art: "gelo", scene: "gelo", year: 2027, spans: [["11-24", "11-27"]], name: "Reino de Gelo", tagline: "Pode deixar passar. O frio não incomoda, o áudio cortando sim.", icon: "❄️" },
  { id: "anel", art: "montanha", scene: "anel", year: 2027, spans: [["12-11", "12-12"], ["12-17"]], name: "Rumo à Montanha", tagline: "É só ir a pé até lá. O que pode dar errado?", icon: "🌋" },
  { id: "sotao", art: "mansao", scene: "sotao", year: 2027, spans: [["12-13", "12-14"], ["12-17"]], name: "A Porta Trancada", tagline: "A casa é linda. Só não pergunte do sótão.", icon: "🗝️" },
  { id: "caco", art: "cacos", scene: "caco", year: 2027, spans: [["12-15", "12-16"], ["12-17"]], name: "Mundos Quebrados", tagline: "Tem um universo a mais nesta call.", icon: "🌌" },
];

function onceEvents(): ThemedEvent[] {
  return ONCE.flatMap((r) =>
    r.spans.map(([a, b = a]) => ({
      id: `app:${r.id}-${r.year}`,
      scope: "app" as const,
      name: r.name,
      tagline: r.tagline,
      icon: r.icon,
      start: `${r.year}-${a}`,
      end: `${r.year}-${b}`,
      scene: r.scene,
      dark: r.dark,
      colors: ART[r.art].colors,
      effects: ART[r.art].effects,
    })),
  );
}

/** Todos os eventos do app que podem valer perto desta data (ano passado, este e o próximo). A data mais curta vem antes. */
export function appEventsFor(now = Date.now()): ThemedEvent[] {
  const y = new Date(now - 3 * 3600 * 1000).getUTCFullYear();
  return [...onceEvents(), ...yearEvents(y - 1), ...yearEvents(y), ...yearEvents(y + 1)].sort((a, b) => length(a) - length(b));
}
