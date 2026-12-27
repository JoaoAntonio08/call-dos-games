/* Contas dos seletores de data, hora e cor (components/app/seletores.tsx).
 * Datas são textos no mesmo formato dos campos do navegador ("2026-12-27", "21:00", "2026-12-27T21:00"):
 * sem fuso no meio, o dia escolhido nunca vira o anterior. */

export const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
export const two = (n: number) => String(n).padStart(2, "0");

export const dayKey = (y: number, m: number, d: number) => {
  // o dia pode passar do fim do mês (31 + 1): a conta acerta o mês e o ano
  const t = new Date(Date.UTC(y, m - 1, d));
  return `${t.getUTCFullYear()}-${two(t.getUTCMonth() + 1)}-${two(t.getUTCDate())}`;
};
export const todayKey = (now = new Date()) => dayKey(now.getFullYear(), now.getMonth() + 1, now.getDate());

/** [ano, mês, dia], ou null se não for uma data de verdade. */
export function parseDay(s: string): [number, number, number] | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  return dayKey(y, mo, d) === s ? [y, mo, d] : null;
}

export function addDays(s: string, n: number): string {
  const p = parseDay(s);
  return p ? dayKey(p[0], p[1], p[2] + n) : s;
}

/** Outro mês, no mesmo dia quando ele existe (31 de janeiro + 1 = 28 ou 29 de fevereiro). */
export function addMonths(s: string, n: number): string {
  const p = parseDay(s);
  if (!p) return s;
  const last = new Date(Date.UTC(p[0], p[1] + n, 0)).getUTCDate();
  return dayKey(p[0], p[1] + n, Math.min(p[2], last));
}

/** As 6 semanas que o calendário mostra, começando no domingo. */
export function monthGrid(y: number, m: number): string[] {
  const lead = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  return Array.from({ length: 42 }, (_, i) => dayKey(y, m, i + 1 - lead));
}

/** "9:5", "0905", "21h30" ou "21" viram "HH:MM"; o que não é hora vira null. */
export function parseTime(s: string): string | null {
  const t = s.trim();
  const m = /^(\d{1,2})(?:\s*[:h.]\s*(\d{1,2})?)?$/i.exec(t) ?? /^(\d{2})(\d{2})$/.exec(t);
  if (!m) return null;
  const [h, min] = [Number(m[1]), Number(m[2] ?? 0)];
  return h < 24 && min < 60 ? `${two(h)}:${two(min)}` : null;
}

export const splitDateTime = (s: string): [string, string] => {
  const [d = "", t = ""] = s.split("T");
  return [parseDay(d) ? d : "", parseTime(t.slice(0, 5)) ?? ""];
};

export const showDay = (s: string) => {
  const p = parseDay(s);
  return p ? `${two(p[2])}/${two(p[1])}/${p[0]}` : "";
};

/* ---- cor ---- */
export interface Hsv {
  h: number; // 0 a 360
  s: number; // 0 a 1
  v: number; // 0 a 1
}

/** "#ABC", "abc" e "#aabbcc" viram "#aabbcc"; o resto vira null. */
export function parseHex(s: string): string | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(s.trim());
  if (!m) return null;
  const x = m[1].toLowerCase();
  return `#${x.length === 3 ? [...x].map((c) => c + c).join("") : x}`;
}

export function hexToHsv(hex: string): Hsv {
  const n = parseInt((parseHex(hex) ?? "#000000").slice(1), 16);
  const [r, g, b] = [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  const h = d === 0 ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: h * 60, s: max === 0 ? 0 : d / max, v: max };
}

export function hsvToHex({ h, s, v }: Hsv): string {
  const f = (n: number) => {
    const k = (n + h / 60) % 6;
    return Math.round(255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1))))
      .toString(16)
      .padStart(2, "0");
  };
  return `#${f(5)}${f(3)}${f(1)}`;
}
