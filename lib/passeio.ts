// O passeio pela casa na página de entrada: a rolagem anda pelos quadros de public/casa (g = tela grande, p = celular).

/** Quadros da cena original; no site vai um a cada dois. */
export const LAST = 390;
export const FILES = 196;

export interface Stop {
  nav: string;
  /** entre quais quadros o texto aparece */
  from: number;
  to: number;
  title: string;
  text: string;
}
export const STOPS: Stop[] = [
  { nav: "Entrada", from: -9, to: 16, title: "A casa da turma", text: "Chat, call, filme e jogo num lugar só. Role para entrar." },
  { nav: "Call", from: 74, to: 122, title: "Sala da call", text: "Voz, câmera e tela. Todo mundo aparece na parede." },
  { nav: "Cinema", from: 142, to: 196, title: "Cinema", text: "Alguém dá o play e o vídeo anda junto para todos." },
  { nav: "Jogos", from: 206, to: 262, title: "Salão de jogos", text: "Truco, poker, rabisco e mais, sem sair da call." },
  { nav: "Fantasy", from: 284, to: 336, title: "Fantasy", text: "Escale seu time e brigue pelo troféu da casa." },
  { nav: "Varanda", from: 364, to: 999, title: "A casa é sua", text: "Crie a conta, chame a turma e puxe uma cadeira." },
];

const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));

/** Quanto o texto aparece (0 a 1) no quadro `f`. */
export function shows(stop: Stop, f: number): number {
  return clamp((f - stop.from) / 8) * (1 - clamp((f - stop.to + 8) / 8));
}

/** Em qual cômodo se está. */
export function roomAt(f: number): number {
  const ends = [40, 132, 201, 273, 350];
  const i = ends.findIndex((e) => f < e);
  return i < 0 ? STOPS.length - 1 : i;
}

/** Para onde a câmera olha numa tela em pé, onde a cena não cabe inteira (0 = esquerda, 1 = direita). */
const LOOK: [number, number][] = [
  [0, 0.5], [70, 0.5], [104, 0.76], [130, 0.5], [156, 0.82], [184, 0.5], [214, 0.42], [246, 0.86], [272, 0.5], [306, 0.84], [340, 0.5], [372, 0.74], [390, 0.74],
];
export function lookAt(f: number): number {
  for (let i = 1; i < LOOK.length; i++) {
    const [b, y] = LOOK[i];
    const [a, x] = LOOK[i - 1];
    if (f <= b) {
      const t = clamp((f - a) / (b - a));
      return x + (y - x) * t * t * (3 - 2 * t);
    }
  }
  return LOOK[LOOK.length - 1][1];
}

/** Ordem de baixar: primeiro um quadro a cada 16, depois os do meio, até completar. Assim a rolagem já funciona cedo. */
export function loadOrder(files = FILES): number[] {
  const out: number[] = [];
  const seen = new Set<number>();
  for (let step = 16; step >= 1; step /= 2)
    for (let i = 0; i < files; i += step)
      if (!seen.has(i)) {
        seen.add(i);
        out.push(i);
      }
  return out;
}

/** O arquivo já baixado mais perto do pedido. */
export function nearestLoaded(i: number, has: (i: number) => boolean, files = FILES): number {
  for (let d = 0; d < files; d++) {
    if (i - d >= 0 && has(i - d)) return i - d;
    if (i + d < files && has(i + d)) return i + d;
  }
  return -1;
}
