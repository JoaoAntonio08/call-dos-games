// Mascote do servidor: a conta que transforma uma imagem em pontos com relevo. Só números, sem tela (tests/mascote.test.ts).

export interface Pixels {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

/** Cada ponto: x, y, z, r, g, b, inclinação x, inclinação y. */
export const STRIDE = 8;

const SOLID = 110;

/** Distância de cada pixel até a borda do desenho (duas passadas, chanfro 3-4). Fora do desenho é 0. */
export function edgeDistance(alpha: Uint8Array, w: number, h: number): Float32Array {
  const d = new Float32Array(w * h);
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : d[y * w + x]);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (alpha[y * w + x]) d[y * w + x] = Math.min(at(x - 1, y) + 1, at(x, y - 1) + 1, at(x - 1, y - 1) + 1.4, at(x + 1, y - 1) + 1.4);
  for (let y = h - 1; y >= 0; y--)
    for (let x = w - 1; x >= 0; x--)
      if (alpha[y * w + x]) d[y * w + x] = Math.min(d[y * w + x], at(x + 1, y) + 1, at(x, y + 1) + 1, at(x + 1, y + 1) + 1.4, at(x - 1, y + 1) + 1.4);
  return d;
}

/** Tira fiapos soltos (bigode, ponta de pelo): viram pontinhos voando em volta da figura. Desenho todo fino fica como está. */
export function dropThreads(solid: number[], dist: Float32Array, w: number, h: number, top: number): number[] {
  if (top < 8) return solid;
  return solid.filter((i) => {
    if (dist[i] >= 3) return true;
    const x = i % w;
    const y = (i / w) | 0;
    for (let v = Math.max(0, y - 2); v <= Math.min(h - 1, y + 2); v++)
      for (let u = Math.max(0, x - 2); u <= Math.min(w - 1, x + 2); u++) if (dist[v * w + u] >= 3) return true;
    return false;
  });
}

/** Quanto cada pixel destoa do que está em volta (0..1): olho, nariz, coleira. Média da vizinhança por soma acumulada. */
export function detailOf(px: Pixels, alpha: Uint8Array): Float32Array {
  const { data, width: w, height: h } = px;
  const lum = (i: number) => (data[i * 4] * 0.3 + data[i * 4 + 1] * 0.59 + data[i * 4 + 2] * 0.11) / 255;
  const sum = new Float64Array((w + 1) * (h + 1));
  const cnt = new Uint32Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const o = (y + 1) * (w + 1) + x + 1;
      sum[o] = sum[o - 1] + sum[o - w - 1] - sum[o - w - 2] + (alpha[i] ? lum(i) : 0);
      cnt[o] = cnt[o - 1] + cnt[o - w - 1] - cnt[o - w - 2] + alpha[i];
    }
  const rad = Math.max(2, Math.round(Math.max(w, h) / 22));
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!alpha[i]) continue;
      const a = Math.max(0, y - rad) * (w + 1);
      const b = Math.min(h, y + rad + 1) * (w + 1);
      const l = Math.max(0, x - rad);
      const m = Math.min(w, x + rad + 1);
      out[i] = Math.min(1, Math.abs(lum(i) - (sum[b + m] - sum[a + m] - sum[b + l] + sum[a + l]) / (cnt[b + m] - cnt[a + m] - cnt[b + l] + cnt[a + l])) * 3);
    }
  return out;
}

/** Sorteio fixo: a mesma imagem dá sempre os mesmos pontos. */
export function seeded(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * `count` pontos espalhados por igual no desenho, com a cor da imagem. O relevo vem da distância até a borda
 * (o meio estufa, a beirada afina), então o desenho ganha volume mesmo sendo uma foto só de frente.
 * Coordenadas em -1..1, y para cima.
 */
export function buildPoints(px: Pixels, count: number, relief = 0.34): Float32Array {
  const { data, width: w, height: h } = px;
  const alpha = new Uint8Array(w * h);
  let solid: number[] = [];
  for (let i = 0; i < w * h; i++)
    if (data[i * 4 + 3] > SOLID) {
      alpha[i] = 1;
      solid.push(i);
    }
  if (!solid.length || count <= 0) return new Float32Array(0);
  const dist = edgeDistance(alpha, w, h);
  let top = 0;
  for (const i of solid) if (dist[i] > top) top = dist[i];
  solid = dropThreads(solid, dist, w, h, top);
  const detail = detailOf(px, alpha);
  const z = new Float32Array(w * h);
  for (const i of solid) {
    const t = 1 - Math.min(1, dist[i] / top);
    z[i] = Math.sqrt(1 - t * t) * relief;
  }
  const half = Math.max(w, h) / 2;
  const rnd = seeded(solid.length * 31 + w);
  const out = new Float32Array(count * STRIDE);
  const depth = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : z[y * w + x]);
  for (let k = 0; k < count; k++) {
    // um ponto por fatia: cobre o desenho sem buracos e sem listras
    const i = solid[Math.min(solid.length - 1, Math.floor(((k + rnd()) / count) * solid.length))];
    const x = i % w;
    const y = (i / w) | 0;
    out.set(
      [
        (x + rnd() - w / 2) / half,
        (h / 2 - y - rnd()) / half,
        z[i] + Math.max(0, detail[i] - 0.5) * 0.09, // só contraste forte vem para a frente; sombra do pelo fica onde está
        data[i * 4] / 255,
        data[i * 4 + 1] / 255,
        data[i * 4 + 2] / 255,
        (depth(x - 2, y) - depth(x + 2, y)) * half * 0.25,
        (depth(x, y + 2) - depth(x, y - 2)) * half * 0.25,
      ],
      k * STRIDE,
    );
  }
  // embaralha: na troca de forma os pontos cruzam a figura toda em vez de descer em linhas
  for (let k = count - 1; k > 0; k--) {
    const j = Math.floor(rnd() * (k + 1));
    for (let c = 0; c < STRIDE; c++) {
      const a = k * STRIDE + c;
      const b = j * STRIDE + c;
      [out[a], out[b]] = [out[b], out[a]];
    }
  }
  return out;
}

/** O topo da figura (onde o chapéu senta): altura e centro da parte de cima. */
export function headOf(points: Float32Array): { x: number; y: number; w: number } {
  const n = points.length / STRIDE;
  if (!n) return { x: 0, y: 0.8, w: 0.4 };
  const ys = Array.from({ length: n }, (_, k) => points[k * STRIDE + 1]).sort((a, b) => b - a);
  const y = ys[Math.floor(n * 0.004)];
  let min = 1;
  let max = -1;
  for (let k = 0; k < n; k++) {
    if (points[k * STRIDE + 1] < y - 0.16) continue;
    min = Math.min(min, points[k * STRIDE]);
    max = Math.max(max, points[k * STRIDE]);
  }
  return { x: (min + max) / 2, y, w: Math.min(0.9, Math.max(0.3, max - min)) };
}

/** A imagem já veio recortada (com fundo transparente)? */
export function hasCutout(px: Pixels): boolean {
  let clear = 0;
  const n = px.width * px.height;
  for (let i = 0; i < n; i++) if (px.data[i * 4 + 3] < 40) clear++;
  return clear > n * 0.04;
}

/**
 * Tira o fundo a partir das bordas: apaga o que é parecido com a beirada e está ligado a ela. `tolerance` 0..100.
 * Funciona bem com fundo liso; foto com muita coisa atrás continua precisando de recorte.
 */
export function removeBackground(px: Pixels, tolerance: number): Pixels {
  const { width: w, height: h } = px;
  const data = new Uint8ClampedArray(px.data);
  const limit = 6 + tolerance * 1.5;
  const seen = new Uint8Array(w * h);
  const queue: number[] = [];
  const from: number[] = [];
  const push = (i: number, ref: number) => {
    if (seen[i]) return;
    const d = Math.hypot(data[i * 4] - data[ref * 4], data[i * 4 + 1] - data[ref * 4 + 1], data[i * 4 + 2] - data[ref * 4 + 2]);
    if (d > limit) return;
    seen[i] = 1;
    queue.push(i);
    from.push(ref);
  };
  for (let x = 0; x < w; x++) {
    push(x, x);
    push((h - 1) * w + x, (h - 1) * w + x);
  }
  for (let y = 0; y < h; y++) {
    push(y * w, y * w);
    push(y * w + w - 1, y * w + w - 1);
  }
  for (let q = 0; q < queue.length; q++) {
    const i = queue[q];
    const ref = from[q];
    const x = i % w;
    if (x > 0) push(i - 1, ref);
    if (x < w - 1) push(i + 1, ref);
    if (i >= w) push(i - w, ref);
    if (i < w * (h - 1)) push(i + w, ref);
  }
  for (let i = 0; i < w * h; i++) if (seen[i]) data[i * 4 + 3] = 0;
  return { data, width: w, height: h };
}

/** Recorte redondo com a borda macia, para quando o fundo não sai. */
export function roundCut(px: Pixels): Pixels {
  const { width: w, height: h } = px;
  const data = new Uint8ClampedArray(px.data);
  const r = Math.min(w, h) / 2;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const d = Math.hypot(x + 0.5 - w / 2, y + 0.5 - h / 2);
      const i = (y * w + x) * 4 + 3;
      data[i] = Math.round(data[i] * Math.min(1, Math.max(0, r - d)));
    }
  return { data, width: w, height: h };
}

/** Caixa do que sobrou depois do recorte (null: não sobrou quase nada). */
export function boundsOf(px: Pixels): { x: number; y: number; w: number; h: number } | null {
  let x0 = px.width;
  let y0 = px.height;
  let x1 = -1;
  let y1 = -1;
  let n = 0;
  for (let y = 0; y < px.height; y++)
    for (let x = 0; x < px.width; x++)
      if (px.data[(y * px.width + x) * 4 + 3] > SOLID) {
        n++;
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        y0 = Math.min(y0, y);
        y1 = Math.max(y1, y);
      }
  return n < px.width * px.height * 0.01 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

interface Match {
  kind: string;
  phase: string;
  players: string[];
  score: Record<string, number>;
  winner?: unknown;
}
/** jogos que zeram o placar a cada partida: quem tem mais pontos no fim ganhou */
const FRESH_SCORE = new Set(["stop", "rabisco", "soquenao"]);

/** Quem ganhou a partida, se der para dizer com certeza (empate, times e placar acumulado: null). */
export function winnerOf(g: Match): string | null {
  if (typeof g.winner === "string" && g.players.includes(g.winner)) return g.winner;
  if (!FRESH_SCORE.has(g.kind)) return null;
  const [a, b] = Object.entries(g.score).sort((x, y) => y[1] - x[1]);
  return a && a[1] > 0 && (!b || b[1] < a[1]) ? a[0] : null;
}
