// Eventos temáticos: a biblioteca de efeitos e o que cada pessoa deixou ligado.
// Um evento (do app inteiro ou de um servidor) é só dados: nome, datas, cores e quais efeitos desta lista usa.
// Quem mostra é components/app/efeitos.tsx. Cada pessoa pode desligar tudo em Aparência › Eventos, e aí o app
// fica exatamente como era antes (nenhuma cor, animação ou som do evento).
import { create } from "zustand";

/** Os efeitos que um evento pode usar. "Ambiente" fica rodando; o resto acontece numa ação. */
export const EFFECTS = {
  cores: { name: "Cores do evento", hint: "Destaque e vidro do app nas cores do evento.", motion: false },
  faixa: { name: "Faixa no topo", hint: "Uma faixa com o nome do evento e a contagem.", motion: false },
  nome: { name: "Nome tingido", hint: "Nomes no chat com um brilho nas cores do evento.", motion: false },
  po: { name: "Mensagem vira pó", hint: "Mensagem apagada se desfaz em pó.", motion: true },
  faiscas: { name: "Faíscas ao mandar", hint: "Faíscas saem da caixa de texto ao mandar.", motion: true },
  confete: { name: "Confete", hint: "Chuva de confete nos momentos de festa.", motion: true },
  neve: { name: "Neve nas bordas", hint: "Flocos caindo devagar (ambiente).", motion: true },
  coracoes: { name: "Corações", hint: "Corações subindo devagar (ambiente).", motion: true },
  nevoa: { name: "Névoa", hint: "Névoa baixa no rodapé (ambiente).", motion: true },
  brasas: { name: "Brasas", hint: "Faíscas metálicas subindo (ambiente).", motion: true },
  // daqui para baixo, só dos eventos do app (APP_ONLY)
  polen: { name: "Pólen", hint: "Grãos dourados boiando (ambiente).", motion: true },
  vagalumes: { name: "Vaga-lumes", hint: "Luzinhas acendendo e apagando (ambiente).", motion: true },
  cubos: { name: "Mensagem vira cubos", hint: "Mensagem apagada quebra em cubinhos.", motion: true },
  cacos: { name: "Mensagem quebra", hint: "Mensagem apagada estilhaça como vidro.", motion: true },
  salto: { name: "Salto", hint: "As estrelas esticam quando você entra na call.", motion: true },
  tremor: { name: "Tremor", hint: "De vez em quando, um tremor bem leve.", motion: true },
} as const;
export type EffectId = keyof typeof EFFECTS;
export const AMBIENT: EffectId[] = ["neve", "coracoes", "nevoa", "brasas", "polen", "vagalumes"];
export const APP_ONLY: EffectId[] = ["polen", "vagalumes", "cubos", "cacos", "salto", "tremor"];

/** Cenas desenhadas para um evento (components/app/cenas.tsx). */
export type SceneId =
  | "colmeia" | "eclipse" | "inverno" | "tita" | "reino" | "dragoes" | "galaxia" | "teias" | "copa" | "pantano"
  | "blocos" | "sexta-treze" | "esgoto" | "amarela" | "gelo" | "premiacao" | "anel" | "sotao" | "caco" | "portas";

export interface ThemedEvent {
  /** único; "app:<id>" para os nossos, "srv:<servidor>:<id>" para os dos servidores */
  id: string;
  scope: "app" | "server";
  name: string;
  /** frase curta da faixa */
  tagline?: string;
  /** datas (AAAA-MM-DD, horário de Brasília); o fim conta o dia inteiro */
  start: string;
  end: string;
  /** contagem regressiva da faixa (ISO com horário); some depois que passa */
  countdown?: string;
  colors: { accent: `#${string}`; tint: `#${string}`; second?: `#${string}` };
  effects: EffectId[];
  /** emoji que aparece na faixa */
  icon?: string;
  /** arte da faixa e da tela de entrada */
  scene?: SceneId;
  /** de quando a quando a tela escurece um pouco (ISO), no eclipse */
  dark?: [string, string];
  /** título do aviso de quando aparece (padrão: "<nome> começou") */
  toast?: string;
}

export interface EventPrefs {
  /** eventos que nós fazemos para o app inteiro */
  app: boolean;
  /** eventos que os donos de servidor criam */
  servers: boolean;
  /** só cores e faixa, sem nada se mexendo */
  calm: boolean;
  /** sons do evento */
  sounds: boolean;
  /** eventos que a pessoa disse "Não quero ver" */
  hidden: string[];
}

const KEY = "cdg:eventos";

/** Quem pediu menos movimento ao sistema começa no modo "só cores". */
function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

function read(): EventPrefs {
  const base: EventPrefs = { app: true, servers: true, calm: prefersReducedMotion(), sounds: true, hidden: [] };
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || "null") as Partial<EventPrefs> | null;
    if (!v) return base;
    return {
      app: v.app !== false,
      servers: v.servers !== false,
      calm: typeof v.calm === "boolean" ? v.calm : base.calm,
      sounds: v.sounds !== false,
      hidden: Array.isArray(v.hidden) ? v.hidden.filter((x): x is string => typeof x === "string").slice(-50) : [],
    };
  } catch {
    return base;
  }
}

export const useEventPrefs = create<EventPrefs & { set: (p: Partial<EventPrefs>) => void }>((set, get) => ({
  ...(typeof window === "undefined" ? { app: true, servers: true, calm: false, sounds: true, hidden: [] } : read()),
  set: (p) => {
    set(p);
    const { app, servers, calm, sounds, hidden } = get();
    try {
      localStorage.setItem(KEY, JSON.stringify({ app, servers, calm, sounds, hidden }));
    } catch {
      /* vale só até fechar */
    }
  },
}));

/** Data de hoje em Brasília (AAAA-MM-DD), para ligar e desligar evento pela data. */
export function todayBR(now = Date.now()): string {
  return new Date(now - 3 * 3600 * 1000).toISOString().slice(0, 10);
}

/** O evento está valendo hoje? (início e fim inclusos; fim antes do início vira a virada do ano, ex.: 31/12 a 01/01) */
export function isLive(ev: Pick<ThemedEvent, "start" | "end">, today = todayBR()): boolean {
  return ev.start <= ev.end ? today >= ev.start && today <= ev.end : today >= ev.start || today <= ev.end;
}

/** Entre os eventos de agora, o que esta pessoa vê (servidor na frente: é o lugar onde ela está). */
export function pickEvent(list: ThemedEvent[], prefs: Pick<EventPrefs, "app" | "servers" | "hidden">, today = todayBR()): ThemedEvent | null {
  const ok = list.filter((e) => isLive(e, today) && !prefs.hidden.includes(e.id) && (e.scope === "app" ? prefs.app : prefs.servers));
  return ok.find((e) => e.scope === "server") ?? ok[0] ?? null;
}

/** Os efeitos que rodam de verdade: no modo calmo, só os que não se mexem. */
export function liveEffects(ev: ThemedEvent | null, calm: boolean): Set<EffectId> {
  if (!ev) return new Set();
  return new Set(ev.effects.filter((e) => e in EFFECTS && (!calm || !EFFECTS[e].motion)));
}

/** O evento que está na tela agora (o shell escolhe; os efeitos leem daqui). */
export const useActiveEvent = create<{ event: ThemedEvent | null; effects: Set<EffectId>; dates: string[] }>(() => ({ event: null, effects: new Set(), dates: [] }));

/** Noite das Três Portas: a porta que a pessoa abriu manda na cara do app naquele dia. */
export const DOORS = ["anel", "caco", "sotao"] as const;
export type DoorId = (typeof DOORS)[number];
const DOOR_KEY = "cdg:porta";
export const useDoor = create<{ door: DoorId | null; choose: (d: DoorId) => void }>((set) => ({
  door: (() => {
    try {
      const v = localStorage.getItem(DOOR_KEY);
      return DOORS.find((d) => d === v) ?? null;
    } catch {
      return null;
    }
  })(),
  choose: (door) => {
    set({ door });
    try {
      localStorage.setItem(DOOR_KEY, door);
    } catch {
      /* vale só até fechar */
    }
  },
}));
/** O evento como a pessoa vê: na noite das portas, com as cores, a cena e os efeitos da porta aberta. */
export function throughDoor(ev: ThemedEvent | null, list: ThemedEvent[], door: DoorId | null): ThemedEvent | null {
  if (ev?.scene !== "portas" || !door) return ev;
  const to = list.find((e) => e.scene === door);
  return to ? { ...ev, colors: to.colors, effects: to.effects, scene: to.scene, tagline: to.tagline } : ev;
}

/** Datas do calendário valendo hoje para esta pessoa ("natal", "mentira"…), mesmo que um evento de servidor esteja na frente. */
export function liveDates(list: ThemedEvent[], prefs: Pick<EventPrefs, "app" | "hidden">, today = todayBR()): string[] {
  if (!prefs.app) return [];
  return list.flatMap((e) => {
    const id = e.scope === "app" && isLive(e, today) && !prefs.hidden.includes(e.id) ? /^app:(.+)-\d{4}$/.exec(e.id)?.[1] : undefined;
    return id ? [id] : [];
  });
}
export const useDateLive = (id: string) => useActiveEvent((s) => s.dates.includes(id));
