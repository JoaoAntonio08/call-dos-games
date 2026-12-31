// A esteira de minijogos: por onde os pratos andam (tirado da mesma cena das imagens em public/esteira).
import CAMINHO from "./esteira-caminho.json" with { type: "json" };

export const W = 956;
export const H = 566;
/** Quantas ripas a esteira tem na volta inteira e quantos quadros fazem uma ripa andar até a próxima. */
const SLATS = 52;
export const FRAMES = 8;
const PATH = CAMINHO as [number, number, number][];

/** Posição `u` da volta (0 = na frente, no meio): x, y e o tamanho pela distância. */
export function at(u: number): { x: number; y: number; k: number } {
  const p = (((u % 1) + 1) % 1) * PATH.length;
  const i = Math.floor(p) % PATH.length;
  const f = p - Math.floor(p);
  const a = PATH[i];
  const b = PATH[(i + 1) % PATH.length];
  return { x: a[0] + (b[0] - a[0]) * f, y: a[1] + (b[1] - a[1]) * f, k: (a[2] + (b[2] - a[2]) * f) / 100 };
}

/** O quadro da esteira para a volta `turn` (com fração: mistura com o seguinte). */
export function frameOf(turn: number): number {
  return ((((turn * SLATS) % 1) + 1) % 1) * FRAMES;
}

/** Pelo menos 8 lugares na volta: com poucos jogos sobra espaço, com muitos os pratos encolhem. */
export function layout(count: number): { slots: number; size: number } {
  const slots = Math.max(8, count);
  return { slots, size: Math.min(1, 8.8 / slots) };
}

/** Quanto falta girar (o caminho mais curto) para o prato `i` chegar na frente. */
export function toFront(turn: number, i: number, slots: number): number {
  const d = (((i / slots - turn) % 1) + 1) % 1;
  return d > 0.5 ? d - 1 : d;
}
