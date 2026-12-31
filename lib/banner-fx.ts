// O banner em pontos ou letras: cada quadradinho da imagem vira um ponto (ou um caractere) do tamanho da luz dele.
import type { BannerFx } from "./types";

/** De quantos em quantos pixels da tela fica um ponto. */
export const STEP = 4.6;
const CHARS = " .:-=+*#%@";
const clamp = (v: number) => Math.max(0, Math.min(1, v));

export interface Cell {
  x: number;
  y: number;
  /** 0 a 1: o tamanho do ponto, ou quão cheio é o caractere */
  light: number;
  color: string;
  char: string;
}

/** `data` é a imagem reduzida a nx × ny (RGBA). `t` em segundos só importa com o pulso ligado. */
export function cellsOf(data: ArrayLike<number>, nx: number, ny: number, fx: BannerFx, t = 0): Cell[] {
  const tint = /^#[0-9a-f]{6}$/i.test(fx.tint) ? [1, 3, 5].map((i) => parseInt(fx.tint.slice(i, i + 2), 16)) : null;
  const luma = (i: number) => (0.35 * data[i] + 0.5 * data[i + 1] + 0.25 * data[i + 2]) / 280;
  // o claro e o escuro valem dentro da própria imagem: foto toda clara também precisa de ponto pequeno para dar para ver o desenho
  const all = Array.from({ length: nx * ny }, (_, i) => luma(i * 4)).sort((a, b) => a - b);
  const lo = all[Math.floor(all.length * 0.03)] ?? 0;
  const hi = all[Math.ceil(all.length * 0.97) - 1] ?? 1;
  const flat = hi - lo < 0.12;
  const out: Cell[] = [];
  for (let y = 0; y < ny; y++)
    for (let x = 0; x < nx; x++) {
      const i = (y * nx + x) * 4;
      const rgb = [data[i], data[i + 1], data[i + 2]];
      const abs = luma(i);
      let l = flat ? clamp(abs) : 0.07 + 0.93 * Math.pow(clamp((abs - lo) / (hi - lo)), 1.15);
      if (abs < 0.015) l = 0;
      if (fx.pulse) l = clamp(l * (1 + 0.24 * Math.sin(t * 2.2 - Math.hypot(x - nx * 0.42, y - ny * 0.4) * 0.28)));
      if (l < 0.05) continue;
      // cor cheia: o brilho já está no tamanho do ponto
      const lift = 255 / Math.max(...rgb, 60);
      const c = tint ? tint.map((v) => v * (0.4 + 0.75 * l)) : rgb.map((v) => v * (1 + (lift - 1) * 0.8) * (fx.style === "letras" ? 1.2 : 0.62 + 0.45 * l));
      out.push({ x, y, light: l, color: `rgb(${c.map((v) => Math.min(255, Math.round(v))).join(",")})`, char: CHARS[Math.min(9, 2 + Math.floor(l * 8))] });
    }
  return out;
}

/** O pedaço da imagem que cabe na caixa sem esticar, puxado para o alto (onde costuma estar o assunto). */
export function coverCrop(iw: number, ih: number, w: number, h: number) {
  const k = Math.max(w / iw, h / ih);
  const sw = w / k;
  const sh = h / k;
  return { sx: (iw - sw) / 2, sy: (ih - sh) * 0.35, sw, sh };
}
