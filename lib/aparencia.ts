// Aparência do app, escolhida por cada pessoa (fica no navegador). É um objeto só:
// o que a pessoa ajusta em Configurações › Aparência é o mesmo que a Loja publica e aplica como "tema".
// - estilo "estilizado" (padrão): vidro translúcido tingido, fundo com brilho suave e animação de entrada
// - estilo "normal": o visual sólido de sempre, entrada rápida
// - cor do vidro: a do servidor aberto, a do seu perfil ou uma escolhida
// - densidade: compacto, padrão ou espaçoso (mensagens, canais e membros)
// - destaque: a cor dos botões e links (vazio = a de sempre)
// - fundos do chat: um para os servidores e outro para as conversas privadas
// - o app inteiro: cor de fundo, da barra lateral e do chat, letra, cantos, balões e imagem de fundo com desfoque
// A animação de abertura (intro) é do aparelho, não entra no tema.
import { create } from "zustand";
import { API_URL } from "./api";
import { cleanDim, isWallImage, WALL_DIM_DEFAULT } from "./fundo-imagem";

export type LookStyle = "estilizado" | "normal";
export type LookTint = "servidor" | "perfil" | `#${string}`;
export type LookDensity = "compacto" | "padrao" | "espacoso";

/** Letras do app. Só fontes do próprio app ou do sistema (nada baixado de fora). Nomes iguais aos do servidor (loja.py: FONTS). */
export const FONTS = {
  padrao: { name: "Padrão", css: "var(--font-figtree), system-ui, sans-serif" },
  titulo: { name: "Marcante", css: "var(--font-bricolage), var(--font-figtree), system-ui, sans-serif" },
  arredondada: { name: "Arredondada", css: "ui-rounded, 'SF Pro Rounded', 'Segoe UI Variable Display', 'Segoe UI', system-ui, sans-serif" },
  classica: { name: "Clássica", css: "Georgia, Cambria, 'Times New Roman', serif" },
  codigo: { name: "Código", css: "ui-monospace, 'Cascadia Code', Consolas, 'Courier New', monospace" },
} as const;
export type LookFont = keyof typeof FONTS;
export type LookRadius = "padrao" | "reto" | "redondo";
export const MAX_BLUR = 24;

/** Paletas prontas (fundo, barra lateral, chat): todas escuras, porque o texto do app é claro. */
export const PALETTES: { name: string; bg: `#${string}`; panel: `#${string}`; chat: `#${string}` }[] = [
  { name: "Grafite", bg: "#121316", panel: "#1a1b1f", chat: "#212227" },
  { name: "Meia-noite", bg: "#0c0f1d", panel: "#121628", chat: "#181d33" },
  { name: "Floresta", bg: "#0b120e", panel: "#111a14", chat: "#16211a" },
  { name: "Vinho", bg: "#150b0e", panel: "#1e1015", chat: "#26141b" },
  { name: "Oceano", bg: "#08131a", panel: "#0d1b24", chat: "#12232e" },
  { name: "Café", bg: "#14100c", panel: "#1c1611", chat: "#241c16" },
  { name: "Ameixa", bg: "#120d18", panel: "#1a1222", chat: "#22182c" },
  { name: "Breu", bg: "#050506", panel: "#0b0b0d", chat: "#111114" },
];

/** Fundos prontos do chat. Os nomes são os mesmos que o servidor aceita (backend/app/routes/loja.py: WALLS). */
export const WALLS = {
  "": { name: "Nenhum", css: "" },
  pontos: { name: "Pontinhos", css: "radial-gradient(color-mix(in srgb, var(--wall-tint) 22%, transparent) 1px, transparent 1.6px) 0 0 / 18px 18px" },
  ondas: {
    name: "Ondas",
    css: "repeating-radial-gradient(circle at 0 100%, transparent 0 22px, color-mix(in srgb, var(--wall-tint) 10%, transparent) 22px 24px)",
  },
  grade: {
    name: "Grade",
    css: "linear-gradient(color-mix(in srgb, var(--wall-tint) 9%, transparent) 1px, transparent 1px) 0 0 / 28px 28px, linear-gradient(90deg, color-mix(in srgb, var(--wall-tint) 9%, transparent) 1px, transparent 1px) 0 0 / 28px 28px",
  },
  aurora: {
    name: "Aurora",
    css: "radial-gradient(60% 50% at 15% 0%, color-mix(in srgb, var(--wall-tint) 26%, transparent), transparent 70%), radial-gradient(50% 45% at 95% 100%, color-mix(in srgb, #22d3ee 16%, transparent), transparent 70%)",
  },
  estrelas: {
    name: "Estrelas",
    css: "radial-gradient(1px 1px at 12% 22%, #fff9, transparent) 0 0 / 260px 260px, radial-gradient(1px 1px at 68% 14%, #fff7, transparent) 0 0 / 260px 260px, radial-gradient(1.5px 1.5px at 40% 64%, #fff8, transparent) 0 0 / 260px 260px, radial-gradient(1px 1px at 86% 76%, #fff6, transparent) 0 0 / 260px 260px, linear-gradient(180deg, color-mix(in srgb, var(--wall-tint) 12%, transparent), transparent)",
  },
  listras: {
    name: "Listras",
    css: "repeating-linear-gradient(135deg, color-mix(in srgb, var(--wall-tint) 7%, transparent) 0 14px, transparent 14px 28px)",
  },
  bolhas: {
    name: "Bolhas",
    css: "radial-gradient(circle at 20% 30%, color-mix(in srgb, var(--wall-tint) 14%, transparent) 0 40px, transparent 41px) 0 0 / 180px 180px, radial-gradient(circle at 70% 70%, color-mix(in srgb, var(--wall-tint) 9%, transparent) 0 26px, transparent 27px) 0 0 / 140px 140px",
  },
  noite: {
    name: "Noite",
    css: "linear-gradient(180deg, color-mix(in srgb, var(--wall-tint) 18%, #0b0c22) 0%, transparent 85%)",
  },
} as const;
export type LookWall = keyof typeof WALLS;

/** O que um tema carrega (o que a Loja publica e aplica). */
export interface Theme {
  style: LookStyle;
  tint: LookTint;
  density: LookDensity;
  /** cor de destaque (botões, links); "" = a padrão do app */
  accent: "" | `#${string}`;
  wall_server: LookWall;
  wall_dm: LookWall;
  /** cores do app ("" = as de sempre) */
  bg: "" | `#${string}`;
  panel: "" | `#${string}`;
  chat: "" | `#${string}`;
  font: LookFont;
  radius: LookRadius;
  /** mensagens dentro de balões */
  bubbles: boolean;
  /** id da imagem de fundo do app (pública, subida pela Loja); "" = sem imagem */
  image: string;
  /** desfoque da imagem, em px */
  blur: number;
}

export interface Look extends Theme {
  /** animação de entrada ao abrir o app (só deste aparelho) */
  intro: boolean;
  /** usar a imagem da pessoa como fundo (só deste aparelho; não entra no tema da Loja) */
  img_server: boolean;
  img_dm: boolean;
  /** quanto a imagem é escurecida (0.2 a 0.85) */
  img_dim: number;
}

const KEY = "cdg:aparencia";
const HEX = /^#[0-9a-f]{6}$/i;
export const DEFAULT_THEME: Theme = {
  style: "estilizado",
  tint: "servidor",
  density: "padrao",
  accent: "",
  wall_server: "",
  wall_dm: "",
  bg: "",
  panel: "",
  chat: "",
  font: "padrao",
  radius: "padrao",
  bubbles: false,
  image: "",
  blur: 8,
};
export const DEFAULT_LOOK: Look = { ...DEFAULT_THEME, intro: true, img_server: false, img_dm: false, img_dim: WALL_DIM_DEFAULT };

/** Lê qualquer coisa (do navegador ou de um tema da loja, inclusive dos antigos só com estilo e cor) com segurança. */
export function cleanTheme(v: Partial<Record<keyof Theme, unknown>> | null | undefined): Theme {
  const x = v ?? {};
  const wall = (w: unknown): LookWall => (typeof w === "string" && Object.prototype.hasOwnProperty.call(WALLS, w) ? (w as LookWall) : "");
  return {
    style: x.style === "normal" ? "normal" : "estilizado",
    tint: x.tint === "perfil" || (typeof x.tint === "string" && HEX.test(x.tint)) ? (x.tint as LookTint) : "servidor",
    density: x.density === "compacto" || x.density === "espacoso" ? x.density : "padrao",
    accent: typeof x.accent === "string" && HEX.test(x.accent) ? (x.accent as `#${string}`) : "",
    wall_server: wall(x.wall_server),
    wall_dm: wall(x.wall_dm),
    bg: darkHex(x.bg),
    panel: darkHex(x.panel),
    chat: darkHex(x.chat),
    font: typeof x.font === "string" && Object.prototype.hasOwnProperty.call(FONTS, x.font) ? (x.font as LookFont) : "padrao",
    radius: x.radius === "reto" || x.radius === "redondo" ? x.radius : "padrao",
    bubbles: x.bubbles === true,
    image: typeof x.image === "string" && /^\d{1,20}$/.test(x.image) ? x.image : "",
    blur: typeof x.blur === "number" && Number.isFinite(x.blur) ? Math.max(0, Math.min(MAX_BLUR, Math.round(x.blur))) : 8,
  };
}

/** Luminância relativa (0 preto, 1 branco); a mesma conta do servidor (loja.py: _light). */
export function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  const ch = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * ch((n >> 16) & 255) + 0.7152 * ch((n >> 8) & 255) + 0.0722 * ch(n & 255);
}

/** Cor de fundo aceita: hex escuro (o texto do app é claro); o resto vira "a de sempre". */
function darkHex(v: unknown): "" | `#${string}` {
  return typeof v === "string" && HEX.test(v) && luminance(v) <= 0.32 ? (v.toLowerCase() as `#${string}`) : "";
}

/** Endereço da imagem de fundo do tema (só id numérico: seguro dentro de url()). */
export function themeImageUrl(id: string): string {
  return /^\d{1,20}$/.test(id) ? `${API_URL}/files/${id}` : "";
}

/** As variáveis de cor que o tema troca no <html>: fundo (trilho e base), barra lateral e chat, e os tons derivados. */
export function paletteVars(t: Pick<Theme, "bg" | "panel" | "chat">): Record<string, string> {
  const v: Record<string, string> = {};
  if (t.bg) {
    v["--color-cocoa-0"] = `color-mix(in srgb, ${t.bg} 70%, #000)`;
    v["--color-cocoa-1"] = t.bg;
  }
  const panel = t.panel || (t.bg ? `color-mix(in srgb, ${t.bg} 94%, #fff)` : "");
  const chat = t.chat || (t.bg ? `color-mix(in srgb, ${t.bg} 89%, #fff)` : "");
  if (panel) v["--color-cocoa-2"] = panel;
  if (chat) {
    v["--color-cocoa-3"] = chat;
    v["--color-cocoa-4"] = `color-mix(in srgb, ${chat} 90%, #fff)`;
    v["--color-cocoa-5"] = `color-mix(in srgb, ${chat} 80%, #fff)`;
  }
  return v;
}

function read(): Look {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return DEFAULT_LOOK;
    const v = JSON.parse(raw) as Partial<Look>;
    return { ...cleanTheme(v), intro: v.intro !== false, img_server: v.img_server === true, img_dm: v.img_dm === true, img_dim: cleanDim(v.img_dim) };
  } catch {
    return DEFAULT_LOOK;
  }
}

type LookStore = Look & { set: (p: Partial<Look>) => void; replay: number; playIntro: () => void };

export const useLook = create<LookStore>((set, get) => ({
  ...(typeof window === "undefined" ? DEFAULT_LOOK : read()),
  set: (p) => {
    set(p);
    const s = get();
    try {
      localStorage.setItem(KEY, JSON.stringify({ ...cleanTheme(s), intro: s.intro, img_server: s.img_server, img_dm: s.img_dm, img_dim: cleanDim(s.img_dim) }));
    } catch {
      /* sem armazenamento: vale só até fechar */
    }
  },
  /** muda quando alguém pede "ver a animação de novo" nas configurações */
  replay: 0,
  playIntro: () => set((s) => ({ replay: s.replay + 1 })),
}));

const UNDO_KEY = "cdg:tema-anterior";

/** Antes de aplicar um tema da Loja, guarda o visual de agora para dar para voltar. */
export function saveUndo(t: Theme) {
  try {
    localStorage.setItem(UNDO_KEY, JSON.stringify(t));
  } catch {
    /* sem armazenamento: não dá para voltar, mas o tema aplica */
  }
}

/** O visual de antes do último tema aplicado (null se não tiver). Lido uma vez e apagado ao voltar. */
export function takeUndo(peek = false): Theme | null {
  try {
    const raw = localStorage.getItem(UNDO_KEY);
    if (!raw) return null;
    if (!peek) localStorage.removeItem(UNDO_KEY);
    return cleanTheme(JSON.parse(raw));
  } catch {
    return null;
  }
}

const IMG_KEY = "cdg:fundo-imagem";

function readImage(): string {
  try {
    const v = localStorage.getItem(IMG_KEY);
    return isWallImage(v) ? v : "";
  } catch {
    return "";
  }
}

/** A imagem de fundo escolhida pela pessoa (já reduzida; "" = nenhuma). Guardada à parte do resto da aparência. */
export const useWallImage = create<{ src: string; save: (src: string) => string; clear: () => void }>((set) => ({
  src: typeof window === "undefined" ? "" : readImage(),
  /** guarda e devolve "" ou o motivo de não ter dado certo */
  save: (src) => {
    if (!isWallImage(src)) return "Não deu para usar essa imagem.";
    try {
      localStorage.setItem(IMG_KEY, src);
    } catch {
      return "Não coube no armazenamento do navegador. Tente uma imagem menor.";
    }
    set({ src });
    return "";
  },
  clear: () => {
    try {
      localStorage.removeItem(IMG_KEY);
    } catch {
      /* nada a fazer */
    }
    set({ src: "" });
  },
}));

const BLURPLE = "#5865f2";

/** A cor que tinge o vidro: a escolhida, a do perfil ou a do servidor aberto. */
export function tintColor(tint: LookTint, serverAccent?: string, profileAccent?: string): string {
  const ok = (c?: string) => (c && HEX.test(c) ? c : undefined);
  if (tint === "perfil") return ok(profileAccent) ?? BLURPLE;
  if (tint === "servidor") return ok(serverAccent) ?? BLURPLE;
  return ok(tint) ?? BLURPLE;
}

/** O CSS do fundo do chat (vazio = sem fundo). */
export function wallCss(w: LookWall): string {
  return WALLS[w]?.css ?? "";
}

/** Clareia uma cor (#rrggbb) para o tom de "hover" do destaque. */
export function lighter(hex: string, amount = 0.18): string {
  const n = parseInt(hex.slice(1), 16);
  const mix = (c: number) => Math.round(c + (255 - c) * amount);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(mix);
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, "0")}`;
}

/** Celular (tela de toque, sem mouse): o próprio sistema já mostra o ícone ao abrir o app, então a nossa
 *  animação de entrada não toca sozinha, para não ter duas aberturas seguidas. */
export function isPhone(): boolean {
  try {
    return window.matchMedia("(pointer: coarse) and (hover: none)").matches;
  } catch {
    return false;
  }
}

/** Quem pediu ao sistema menos movimento não vê animação de entrada. */
export function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}
