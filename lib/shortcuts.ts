// Atalhos de teclado do app. Cada pessoa pode trocar a combinação de cada ação (fica no navegador).
// A combinação é guardada como "Ctrl+Shift+KeyM": modificadores na ordem Ctrl, Alt, Shift e o
// KeyboardEvent.code da tecla (assim funciona igual em teclado ABNT e americano).
import { create } from "zustand";

export type ShortcutAction = "mute" | "deafen" | "leave" | "prevChannel" | "nextChannel" | "settings" | "shortcuts" | "focus" | "clip";

export const SHORTCUTS: { id: ShortcutAction; label: string; hint?: string; def: string }[] = [
  { id: "mute", label: "Ligar ou desligar o microfone", def: "Ctrl+Shift+KeyM" },
  { id: "deafen", label: "Ligar ou desligar o som", def: "Ctrl+Shift+KeyD" },
  { id: "leave", label: "Sair da call", def: "Ctrl+Shift+KeyE" },
  { id: "prevChannel", label: "Canal de cima", def: "Alt+ArrowUp" },
  { id: "nextChannel", label: "Canal de baixo", def: "Alt+ArrowDown" },
  { id: "focus", label: "Modo foco na call", def: "Ctrl+Shift+KeyF" },
  { id: "clip", label: "Clipar o lance", hint: "Só no app de PC, com o clipe ligado", def: "Alt+KeyC" },
  { id: "settings", label: "Abrir as configurações", def: "Ctrl+Comma" },
  { id: "shortcuts", label: "Ver os atalhos", def: "Ctrl+Slash" },
];

const KEY = "cdg:atalhos";
const MODS = ["Ctrl", "Alt", "Shift"] as const;

function read(): Partial<Record<ShortcutAction, string>> {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || "{}") as Record<string, unknown>;
    const out: Partial<Record<ShortcutAction, string>> = {};
    for (const s of SHORTCUTS) if (typeof raw[s.id] === "string" && validCombo(raw[s.id] as string)) out[s.id] = raw[s.id] as string;
    return out;
  } catch {
    return {};
  }
}

export const useShortcuts = create<{ custom: Partial<Record<ShortcutAction, string>>; set: (id: ShortcutAction, combo: string | null) => void }>((set, get) => ({
  custom: typeof window === "undefined" ? {} : read(),
  set: (id, combo) => {
    const custom = { ...get().custom };
    if (combo === null) delete custom[id];
    else custom[id] = combo;
    set({ custom });
    try {
      localStorage.setItem(KEY, JSON.stringify(custom));
    } catch {
      /* sem armazenamento: vale até fechar */
    }
  },
}));

export function comboOf(id: ShortcutAction, custom = useShortcuts.getState().custom): string {
  return custom[id] ?? SHORTCUTS.find((s) => s.id === id)!.def;
}

/** Combinação de um evento de teclado, ou null se for só um modificador. */
export function comboFromEvent(e: KeyboardEvent | React.KeyboardEvent): string | null {
  if (["ControlLeft", "ControlRight", "AltLeft", "AltRight", "ShiftLeft", "ShiftRight", "MetaLeft", "MetaRight"].includes(e.code) || !e.code) return null;
  const mods = [e.ctrlKey || e.metaKey ? "Ctrl" : "", e.altKey ? "Alt" : "", e.shiftKey ? "Shift" : ""].filter(Boolean);
  return [...mods, e.code].join("+");
}

/** Atalho precisa de Ctrl ou Alt (senão roubaria letras de quem está digitando), ou ser uma tecla F. */
export function validCombo(combo: string): boolean {
  const parts = combo.split("+");
  const code = parts[parts.length - 1];
  if (!code || parts.slice(0, -1).some((m) => !(MODS as readonly string[]).includes(m))) return false;
  return parts.includes("Ctrl") || parts.includes("Alt") || /^F([1-9]|1[0-2])$/.test(code);
}

export function matches(id: ShortcutAction, e: KeyboardEvent): boolean {
  return !e.repeat && comboFromEvent(e) === comboOf(id);
}

/** Quem já usa essa combinação (para avisar antes de trocar). */
export function usedBy(combo: string, except: ShortcutAction): ShortcutAction | null {
  const custom = useShortcuts.getState().custom;
  return SHORTCUTS.find((s) => s.id !== except && comboOf(s.id, custom) === combo)?.id ?? null;
}

const NAMES: Record<string, string> = {
  ArrowUp: "↑",
  ArrowDown: "↓",
  ArrowLeft: "←",
  ArrowRight: "→",
  Comma: ",",
  Period: ".",
  Slash: "/",
  Backslash: "\\",
  Semicolon: ";",
  Quote: "'",
  BracketLeft: "[",
  BracketRight: "]",
  Minus: "-",
  Equal: "=",
  Backquote: "`",
  Space: "Espaço",
  Enter: "Enter",
  Escape: "Esc",
  Backspace: "Backspace",
  Tab: "Tab",
  IntlRo: "/",
};

/** "Ctrl+Shift+KeyM" vira ["Ctrl", "Shift", "M"], para desenhar as teclas. */
export function keysOf(combo: string): string[] {
  return combo.split("+").map((p) => NAMES[p] ?? p.replace(/^Key/, "").replace(/^Digit/, "").replace(/^Numpad/, "Num "));
}
