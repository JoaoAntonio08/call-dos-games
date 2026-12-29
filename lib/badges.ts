import { HUNTS, type HuntId } from "./cacadas.ts";
import type { Flair, Rarity, ShowItem, User } from "./types";

/** Insígnias que cada pessoa escolhe para o perfil (a API aceita só estes ids, até 4).
 *  Cada uma tem um ícone de traço (components/app/badges.tsx) e um tom próprio; o emoji fica só para texto. */
export type BadgeIconName =
  | "gamepad" | "sparkles" | "headphones" | "palette" | "video" | "moon" | "coffee" | "pizza"
  | "skull" | "bed" | "trophy" | "egg" | "pot" | "clapper" | "book" | "paw";
export const BADGES: { id: string; emoji: string; label: string; icon: BadgeIconName; tone: string }[] = [
  { id: "gamer", emoji: "🎮", label: "Gamer", icon: "gamepad", tone: "#8b98ff" },
  { id: "otaku", emoji: "🍙", label: "Otaku", icon: "sparkles", tone: "#ff8fb4" },
  { id: "dj", emoji: "🎧", label: "DJ da call", icon: "headphones", tone: "#b98cff" },
  { id: "artista", emoji: "🎨", label: "Artista", icon: "palette", tone: "#ffb85c" },
  { id: "streamer", emoji: "📺", label: "Streamer", icon: "video", tone: "#ff6b78" },
  { id: "coruja", emoji: "🌙", label: "Coruja", icon: "moon", tone: "#9fb0ff" },
  { id: "cafe", emoji: "☕", label: "Movido a café", icon: "coffee", tone: "#d6a27a" },
  { id: "pizza", emoji: "🍕", label: "Fã de pizza", icon: "pizza", tone: "#ffa25a" },
  { id: "boss", emoji: "💀", label: "Mata boss", icon: "skull", tone: "#d7dbe3" },
  { id: "sono", emoji: "😴", label: "Dorme na call", icon: "bed", tone: "#9cc3e6" },
  { id: "carry", emoji: "🏆", label: "Carrega o time", icon: "trophy", tone: "#f4c84a" },
  { id: "noob", emoji: "🐣", label: "Café com leite", icon: "egg", tone: "#ffe07a" },
  { id: "cozinha", emoji: "🍳", label: "Na cozinha", icon: "pot", tone: "#ff9374" },
  { id: "cinema", emoji: "🎬", label: "Maratona de filme", icon: "clapper", tone: "#f27aa0" },
  { id: "leitura", emoji: "📚", label: "Leitura em dia", icon: "book", tone: "#6fd0ad" },
  { id: "pet", emoji: "🐶", label: "Tutor de pet", icon: "paw", tone: "#dcae7e" },
];
export const MAX_BADGES = 4;

/** Só as que a pessoa escolheu. O Pioneiro da turma virou conquista: aparece se a pessoa quiser (Perfil → Enfeites). */
export function badgesOf(u: Pick<User, "badges">) {
  return (u.badges ?? []).map((id) => BADGES.find((b) => b.id === id)).filter((b): b is (typeof BADGES)[number] => !!b);
}

/** Cor do nome no chat e na lista: a escolhida, ou um tom da cor do perfil. */
export function nameColorOf(u: Pick<User, "name_color" | "accent"> | null | undefined, mix = 70) {
  if (!u) return undefined;
  if (u.name_color) return u.name_color;
  return `color-mix(in srgb, ${u.accent || "#5865f2"} ${mix}%, var(--color-oat))`;
}

/** Fundo do cartão de perfil: degradê das duas cores do tema, ou nada (cartão padrão). */
export function themeBgOf(u: Pick<User, "theme">) {
  const t = u.theme ?? [];
  if (t.length !== 2) return undefined;
  return `linear-gradient(180deg, ${t[0]} 0%, ${t[1]} 100%)`;
}

/** Como o cartão de perfil se pinta (cartão e prévia usam a mesma conta). */
export interface CardLook {
  /** fundo do cartão inteiro */
  bg?: string;
  /** banner inteiro no alto, sumindo no fundo, com `overlay` por cima */
  fullImage: boolean;
  /** o fundo é a própria imagem, desfocada */
  ambient?: boolean;
  overlay?: string;
  /** a faixa do banner no topo (quando não é o cartão todo) */
  bannerBg?: string;
  /** cartão só de cor: a imagem do banner não aparece */
  hideBanner?: boolean;
  /** cor do anel em volta da foto */
  ring?: string;
  /** caixa do nome e da bio */
  panel: string;
}

export function cardLookOf(u: Pick<User, "theme" | "theme_style" | "banner" | "accent">): CardLook {
  const t = u.theme?.length === 2 ? u.theme : null;
  const accent = u.accent || "#5865f2";
  const style = u.theme_style || "";
  const top = t?.[0] ?? `color-mix(in srgb, ${accent} 70%, #111214)`;
  const bottom = t?.[1] ?? `color-mix(in srgb, ${accent} 30%, #111214)`;
  if (u.banner && (style === "imagem" || style === "transparente")) {
    return {
      bg: bottom,
      fullImage: true,
      // a imagem entra inteira no alto e some no fundo: na cor do tema ("imagem") ou nela mesma desfocada ("transparente").
      // o desfoque usa o quadro parado, então é feito uma vez só; por cima do banner animado não vai nenhum
      ambient: style === "transparente",
      overlay:
        style === "imagem"
          ? `linear-gradient(180deg, transparent 40%, color-mix(in srgb, ${bottom} 55%, transparent) 100%)`
          : "linear-gradient(180deg, transparent 25%, rgba(0,0,0,.45) 100%)",
      ring: style === "imagem" ? bottom : "rgba(0,0,0,.45)",
      panel: style === "imagem" ? "bg-black/50" : "bg-black/30 [text-shadow:0_1px_3px_rgba(0,0,0,.85)]",
    };
  }
  if (style === "cheio" || ((style === "imagem" || style === "transparente") && !u.banner)) {
    // cartão inteiro na cor, forte embaixo (como o perfil das contas pagas do Discord)
    return {
      bg: `radial-gradient(120% 60% at 50% 0%, color-mix(in srgb, ${top} 80%, white) 0%, transparent 70%), linear-gradient(180deg, ${top} 0%, color-mix(in srgb, ${top} 50%, ${bottom}) 55%, ${bottom} 100%)`,
      fullImage: false,
      bannerBg: "transparent",
      hideBanner: true,
      ring: top,
      panel: "bg-black/25",
    };
  }
  const themeBg = themeBgOf(u);
  return {
    bg: themeBg,
    fullImage: false,
    bannerBg: themeBg ? "transparent" : `color-mix(in srgb, ${accent} 65%, #18191c)`,
    ring: themeBg ? t![0] : undefined,
    panel: themeBg ? "bg-black/40" : "bg-cocoa-2",
  };
}

/* ------------------------------------------------------------------ */
/* Enfeites de conquista                                                */
/* ------------------------------------------------------------------ */

/* Raridade: cada enfeite tem uma (backend/app/conquistas.py, REWARD_INFO). Muda a cor, o brilho e a carta ao liberar. */
export const RARITY: Record<Rarity, { label: string; color: string }> = {
  comum: { label: "Comum", color: "#b5bac1" },
  raro: { label: "Rara", color: "#4fa3ff" },
  epico: { label: "Épica", color: "#b46cff" },
  lendario: { label: "Lendária", color: "#ffb648" },
};
export const REWARD_RARITY: Record<string, Rarity> = {
  "ring:pulse": "comum",
  "name:gradient": "comum",
  "banner:shine": "raro",
  "name:rgb": "epico",
  "effect:aurora": "lendario",
  "plate:live": "comum",
  "ring:live": "raro",
  "plate:streamer": "epico",
  "deco:live": "lendario",
  "plate:crowd": "comum",
  "nameplate:cinema": "raro",
  "plate:crowd_holo": "epico",
  "plate:founder": "raro",
  "plate:founder_gold": "epico",
  "deco:coroa": "epico",
  "plate:vitoria": "comum",
  "nameplate:arena": "raro",
  "plate:veterano": "epico",
  "deco:louros": "lendario",
  "plate:coruja": "lendario",
  "deco:lua": "lendario",
  "effect:vagalumes": "lendario",
  "plate:maratona": "lendario",
  "nameplate:brasa": "lendario",
  "plate:impostor": "lendario",
  "name:glitch": "lendario",
  "plate:ouvido": "lendario",
  "deco:notas": "lendario",
  "name:neon": "lendario",
  "plate:globo": "lendario",
  "deco:orbita": "lendario",
  "plate:truco": "lendario",
  "plate:allin": "lendario",
  "plate:sempiedade": "lendario",
  "plate:stop": "lendario",
  "plate:telepata": "lendario",
  "plate:mito": "lendario",
  "plate:campeao": "lendario",
  "nameplate:gramado": "lendario",
  "plate:notivago": "lendario",
  "plate:ecletico": "lendario",
  "plate:rabisco": "lendario",
  "plate:soquenao": "lendario",
  "plate:pioneiro": "epico",
  "nameplate:pioneiro": "epico",
  "plate:caca_carnaval": "lendario",
  "plate:caca_pascoa": "lendario",
  "plate:caca_mentira": "lendario",
  "plate:caca_tiradentes": "lendario",
  "plate:caca_trabalho": "lendario",
  "plate:caca_maes": "lendario",
  "plate:caca_namorados": "lendario",
  "plate:caca_junina": "lendario",
  "plate:caca_amigo": "lendario",
  "plate:caca_pais": "lendario",
  "plate:caca_dia_gamer": "lendario",
  "plate:caca_independencia": "lendario",
  "plate:caca_criancas": "lendario",
  "plate:caca_terror": "lendario",
  "plate:caca_republica": "lendario",
  "plate:caca_natal": "lendario",
  "plate:caca_virada": "lendario",
};
/** Só aparecem no seletor depois de liberadas (secretas e especiais). */
const HIDDEN_UNTIL_UNLOCKED = new Set([
  "plate:coruja", "deco:lua", "effect:vagalumes", "plate:maratona", "nameplate:brasa", "plate:impostor", "name:glitch",
  "plate:ouvido", "deco:notas", "name:neon", "plate:globo", "deco:orbita", "plate:pioneiro", "nameplate:pioneiro",
  "plate:truco", "plate:allin", "plate:sempiedade", "plate:stop", "plate:telepata", "plate:mito", "plate:campeao", "nameplate:gramado",
  "plate:notivago", "plate:ecletico", "plate:rabisco", "plate:soquenao",
  "plate:caca_carnaval",
  "plate:caca_pascoa",
  "plate:caca_mentira",
  "plate:caca_tiradentes",
  "plate:caca_trabalho",
  "plate:caca_maes",
  "plate:caca_namorados",
  "plate:caca_junina",
  "plate:caca_amigo",
  "plate:caca_pais",
  "plate:caca_dia_gamer",
  "plate:caca_independencia",
  "plate:caca_criancas",
  "plate:caca_terror",
  "plate:caca_republica",
  "plate:caca_natal",
  "plate:caca_virada",
]);
export const rarityOf = (reward: string): Rarity => REWARD_RARITY[reward] ?? "comum";

/** Placas da vitrine do perfil. "holo" brilha e muda de cor com o mouse; "lenda" é das secretas. */
export type PlateIcon =
  | "crown" | "radio" | "users" | "moon" | "timer" | "mask" | "music" | "globe" | "rocket"
  | "trophy" | "spade" | "coins" | "flame" | "pencil" | "brain" | "star";
export const PLATES: Record<string, { title: string; sub: string; tone: "prata" | "ouro" | "holo" | "lenda" | "cosmos"; icon: PlateIcon; /** item da caçada: vai no lugar do ícone */ hunt?: HuntId }> = {
  live: { title: "Na tela", sub: "1 h transmitindo", tone: "prata", icon: "radio" },
  streamer: { title: "Streamer", sub: "25 h transmitindo", tone: "holo", icon: "radio" },
  crowd: { title: "Plateia", sub: "3 h assistindo a tela da turma", tone: "prata", icon: "users" },
  crowd_holo: { title: "Plateia fiel", sub: "25 h assistindo a tela da turma", tone: "holo", icon: "users" },
  founder: { title: "Fundador", sub: "Criou um servidor", tone: "ouro", icon: "crown" },
  founder_gold: { title: "Fundador", sub: "Criou três servidores", tone: "holo", icon: "crown" },
  coruja: { title: "Coruja", sub: "Call com a turma de madrugada", tone: "lenda", icon: "moon" },
  maratona: { title: "Maratonista", sub: "6 horas seguidas em call", tone: "lenda", icon: "timer" },
  impostor: { title: "Mestre do disfarce", sub: "Venceu 3 vezes como impostor", tone: "lenda", icon: "mask" },
  ouvido: { title: "Ouvido absoluto", sub: "Acertou 15 músicas", tone: "lenda", icon: "music" },
  globo: { title: "Globo na mão", sub: "Cravou o lugar da foto", tone: "lenda", icon: "globe" },
  pioneiro: { title: "Pioneiro da turma", sub: "Na turma desde o primeiro ano", tone: "cosmos", icon: "rocket" },
  vitoria: { title: "Vitoriosa", sub: "5 partidas vencidas", tone: "prata", icon: "trophy" },
  veterano: { title: "Veterano das mesas", sub: "50 partidas vencidas", tone: "holo", icon: "trophy" },
  truco: { title: "Zap na manga", sub: "Venceu 10 partidas de Truco", tone: "lenda", icon: "spade" },
  allin: { title: "Tudo ou nada", sub: "Foi de all-in e levou o pote", tone: "lenda", icon: "coins" },
  sempiedade: { title: "Sem dó", sub: "Jogou um +99", tone: "lenda", icon: "flame" },
  stop: { title: "Mão rápida", sub: "Venceu 5 partidas de Stop", tone: "lenda", icon: "pencil" },
  telepata: { title: "Mente aberta", sub: "Venceu 3 vezes como telepata", tone: "lenda", icon: "brain" },
  mito: { title: "Mito", sub: "Mito da rodada 3 vezes no Fantasy", tone: "lenda", icon: "star" },
  campeao: { title: "Campeão do Fantasy", sub: "Ganhou uma temporada da liga", tone: "lenda", icon: "trophy" },
  notivago: { title: "Notívago", sub: "5 madrugadas em call com a turma", tone: "lenda", icon: "moon" },
  ecletico: { title: "Eclético", sub: "Venceu em 8 jogos diferentes", tone: "lenda", icon: "star" },
  rabisco: { title: "Traço fino", sub: "Venceu 10 partidas de Rabisco", tone: "lenda", icon: "pencil" },
  soquenao: { title: "Cara de pau", sub: "Venceu 10 partidas de Só Que Não", tone: "lenda", icon: "mask" },
  ...Object.fromEntries(
    (Object.keys(HUNTS) as HuntId[]).map((id) => [`caca_${id.replace("-", "_")}`, { title: HUNTS[id].title, sub: HUNTS[id].how, tone: "lenda" as const, icon: "star" as const, hunt: id }]),
  ),
};

/** Molduras da foto (components/app/deco.tsx desenha cada uma). */
export const DECOS: Record<string, string> = { live: "No ar", coroa: "Coroa", lua: "Lua cheia", notas: "Notas musicais", orbita: "Órbita", louros: "Louros" };
/** Efeitos que passam por cima do cartão de perfil. */
export const EFFECTS: Record<string, string> = { aurora: "Aurora", vagalumes: "Vaga-lumes" };
/** Fundos do nome na lista de membros. */
export const NAMEPLATES: Record<string, string> = { cinema: "Sessão de cinema", brasa: "Brasa", pioneiro: "Pioneiro", arena: "Arena", gramado: "Gramado" };

type SlotOption = { value: string; label: string; rarity: Rarity; secret: boolean };
const opt = (slot: string, value: string, label: string): SlotOption => ({
  value,
  label,
  rarity: rarityOf(`${slot}:${value}`),
  secret: HIDDEN_UNTIL_UNLOCKED.has(`${slot}:${value}`),
});

/** O que dá para escolher em cada lugar do perfil (o id da conquista é "lugar:valor"). */
export const FLAIR_SLOTS: { slot: keyof Flair; title: string; options: SlotOption[] }[] = [
  {
    slot: "name",
    title: "Nome",
    options: [opt("name", "gradient", "Degradê"), opt("name", "rgb", "RGB"), opt("name", "neon", "Neon"), opt("name", "glitch", "Com falha")],
  },
  { slot: "deco", title: "Moldura da foto", options: Object.entries(DECOS).map(([v, l]) => opt("deco", v, l)) },
  { slot: "effect", title: "Efeito do perfil", options: Object.entries(EFFECTS).map(([v, l]) => opt("effect", v, l)) },
  { slot: "nameplate", title: "Fundo na lista de membros", options: Object.entries(NAMEPLATES).map(([v, l]) => opt("nameplate", v, l)) },
  { slot: "ring", title: "Aro da foto", options: [opt("ring", "pulse", "Pulsando"), opt("ring", "live", "Ao vivo")] },
  { slot: "banner", title: "Banner", options: [opt("banner", "shine", "Brilho")] },
  {
    slot: "plate",
    title: "Placa",
    options: Object.entries(PLATES).map(([value, p]) => opt("plate", value, p.tone === "holo" ? `${p.title} holográfica` : p.title)),
  },
];

/** Nome legível de um enfeite ("deco:lua" → "Moldura Lua cheia"). */
export function rewardLabel(reward: string) {
  const [slot, value] = reward.split(":");
  const s = FLAIR_SLOTS.find((x) => x.slot === slot);
  const o = s?.options.find((x) => x.value === value);
  return o ? `${s!.title}: ${o.label}` : reward;
}

/** Classe e estilo do nome com o efeito escolhido (degradê usa a cor do nome ou do perfil). */
export function nameStyle(u: Pick<User, "name_color" | "accent" | "flair"> | null | undefined, mix = 70): { className: string; style: React.CSSProperties } {
  const fx = u?.flair?.name;
  const color = nameColorOf(u, mix);
  if (fx === "rgb") return { className: "fx-name-rgb", style: { color } };
  if (fx === "neon") return { className: "fx-name-neon", style: { color: "#fff", ["--neon" as string]: u?.name_color || u?.accent || "#ff5fd2" } };
  if (fx === "glitch") return { className: "fx-name-glitch", style: { color } };
  if (fx === "gradient") return { className: "fx-name-gradient", style: { color, ["--fx-a" as string]: u?.name_color || u?.accent || "#5865f2" } };
  return { className: "", style: { color } };
}

export function ringClass(u: Pick<User, "flair"> | null | undefined) {
  const fx = u?.flair?.ring;
  return fx === "pulse" ? "fx-ring-pulse" : fx === "live" ? "fx-ring-live" : "";
}

export function bannerClass(u: Pick<User, "flair"> | null | undefined) {
  return u?.flair?.banner === "shine" ? "fx-banner-shine" : "";
}

/** Fundo do nome na lista de membros (vazio = nenhum). */
export function nameplateOf(u: Pick<User, "flair"> | null | undefined): string {
  const v = u?.flair?.nameplate;
  return v && v in NAMEPLATES ? v : "";
}

/** A placa da conquista que está no selo ("ouvido" → "ouvido", "caca:dia-gamer" → "caca_dia_gamer"). */
export function plateOfSecret(code?: string): string | undefined {
  if (!code) return undefined;
  const id = code === "mais99" ? "sempiedade" : code.replace(/[:-]/g, "_");
  return PLATES[id] ? id : undefined;
}

export const SHOWCASE_MAX = 3;
/** Conquistas em destaque. Quem ainda não escolheu fica com o selo e a placa que já usava (a mesma não repete). */
export function showcaseOf(u: Pick<User, "flair" | "secret_badge" | "showcase">): ShowItem[] {
  if (u.showcase) return u.showcase.filter((x) => PLATES[x.plate]).slice(0, SHOWCASE_MAX);
  const badge = plateOfSecret(u.secret_badge?.code);
  const plate = u.flair?.plate;
  return [
    ...(badge ? [{ plate: badge, mode: "selo" as const, at: u.secret_badge?.at }] : []),
    ...(plate && PLATES[plate] && plate !== badge ? [{ plate, mode: "placa" as const }] : []),
  ];
}
