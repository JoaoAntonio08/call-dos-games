// Mascote do servidor: preferência de cada pessoa, leitura da imagem e as formas em que ele se transforma.
import { create } from "zustand";
import { buildPoints, type Pixels } from "./mascote-pontos";

const KEY = "cdg:mascote";
const WEAK = "cdg:mascote-parado";

/** Cada pessoa pode esconder o mascote (vale para todos os servidores, só neste aparelho). */
export const useMascotPrefs = create<{ show: boolean; weak: boolean; setShow: (v: boolean) => void; setWeak: () => void }>((set) => {
  const read = (s: () => Storage, k: string) => {
    try {
      return s().getItem(k);
    } catch {
      return null;
    }
  };
  return {
    show: typeof window === "undefined" || read(() => localStorage, KEY) !== "0",
    weak: typeof window !== "undefined" && read(() => sessionStorage, WEAK) === "1",
    setShow: (show) => {
      set({ show });
      try {
        localStorage.setItem(KEY, show ? "1" : "0");
      } catch {
        /* sem armazenamento, vale até recarregar */
      }
    },
    setWeak: () => {
      set({ weak: true });
      try {
        sessionStorage.setItem(WEAK, "1");
      } catch {
        /* idem */
      }
    },
  };
});

/** Quantos pontos: mais que isto o olho não vê diferença naquele tamanho. */
export const pointsFor = (size: number) => (size >= 200 ? 9000 : size >= 100 ? 5000 : 3000);

const GRID = 176;

export function readPixels(img: CanvasImageSource & { width: number; height: number }, max: number): Pixels {
  const k = Math.min(1, max / Math.max(img.width, img.height));
  const w = Math.max(1, Math.round(img.width * k));
  const h = Math.max(1, Math.round(img.height * k));
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d", { willReadFrequently: true })!;
  g.imageSmoothingQuality = "high";
  g.drawImage(img, 0, 0, w, h);
  return g.getImageData(0, 0, w, h);
}

export function toCanvas(px: Pixels): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = px.width;
  c.height = px.height;
  c.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(px.data), px.width, px.height), 0, 0);
  return c;
}

export const pointsOfPixels = (px: Pixels, count: number) => buildPoints(readPixels(toCanvas(px), GRID), count);

const images = new Map<string, Promise<Pixels>>();

/** Lê a imagem uma vez só por endereço (guarda as últimas seis). */
export function loadMascot(url: string): Promise<Pixels> {
  const hit = images.get(url);
  if (hit) return hit;
  const job = new Promise<Pixels>((ok, fail) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        ok(readPixels(img, GRID));
      } catch (e) {
        fail(e);
      }
    };
    img.onerror = () => fail(new Error("imagem do mascote não carregou"));
    img.src = url;
  });
  job.catch(() => images.delete(url));
  images.set(url, job);
  if (images.size > 6) images.delete(images.keys().next().value!);
  return job;
}

/* ------------------------------------------------------------------ formas desenhadas aqui (arte nossa) */

export type Form = "trofeu" | "3" | "2" | "1";
export type HatKind = "festa" | "gorro";

function draw(paint: (g: CanvasRenderingContext2D) => void): Pixels {
  const c = document.createElement("canvas");
  c.width = c.height = GRID;
  const g = c.getContext("2d", { willReadFrequently: true })!;
  g.scale(GRID / 100, GRID / 100);
  g.lineJoin = g.lineCap = "round";
  paint(g);
  return g.getImageData(0, 0, GRID, GRID);
}

function trophy(g: CanvasRenderingContext2D) {
  const gold = g.createLinearGradient(20, 0, 80, 0);
  for (const [at, c] of [
    [0, "#b56a08"],
    [0.3, "#ffd75a"],
    [0.45, "#fff3b8"],
    [0.65, "#f2ad1e"],
    [1, "#8f4e06"],
  ] as const)
    gold.addColorStop(at, c);
  g.strokeStyle = gold;
  g.lineWidth = 6;
  for (const s of [-1, 1]) {
    g.beginPath();
    g.moveTo(50 + s * 24, 18);
    g.bezierCurveTo(50 + s * 46, 14, 50 + s * 44, 44, 50 + s * 18, 48);
    g.stroke();
  }
  g.fillStyle = gold;
  g.beginPath();
  g.moveTo(23, 8);
  g.lineTo(77, 8);
  g.bezierCurveTo(77, 40, 68, 56, 56, 60);
  g.lineTo(56, 74);
  g.lineTo(44, 74);
  g.lineTo(44, 60);
  g.bezierCurveTo(32, 56, 23, 40, 23, 8);
  g.fill();
  g.fillRect(34, 73, 32, 7);
  g.fillStyle = "#4a2a12";
  g.fillRect(28, 80, 44, 13);
  g.fillStyle = "#ffe27a";
  g.fillRect(40, 84, 20, 5);
  g.fillStyle = "#fffbe6";
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? 4.6 : 11;
    const a = (i * Math.PI) / 5 - Math.PI / 2;
    g.lineTo(50 + Math.cos(a) * r, 31 + Math.sin(a) * r);
  }
  g.fill();
}

function digit(g: CanvasRenderingContext2D, n: string, accent: string) {
  const fill = g.createLinearGradient(0, 8, 0, 92);
  fill.addColorStop(0, "#ffffff");
  fill.addColorStop(1, accent);
  g.fillStyle = fill;
  g.strokeStyle = fill;
  g.lineWidth = 5;
  g.font = "800 104px system-ui, sans-serif";
  g.textAlign = "center";
  g.textBaseline = "alphabetic";
  g.fillText(n, 50, 87);
  g.strokeText(n, 50, 87);
}

function partyHat(g: CanvasRenderingContext2D, accent: string) {
  g.fillStyle = accent;
  g.beginPath();
  g.moveTo(50, 12);
  g.lineTo(80, 88);
  g.quadraticCurveTo(50, 98, 20, 88);
  g.fill();
  g.save();
  g.clip();
  g.strokeStyle = "#ffe27a";
  g.lineWidth = 7;
  for (const y of [34, 56, 78]) {
    g.beginPath();
    g.moveTo(10, y + 12);
    g.lineTo(90, y - 6);
    g.stroke();
  }
  g.restore();
  g.fillStyle = "#fff7dc";
  g.beginPath();
  g.arc(50, 13, 10, 0, 7);
  g.fill();
}

function santaHat(g: CanvasRenderingContext2D) {
  g.fillStyle = "#d42a2a";
  g.beginPath();
  g.moveTo(16, 80);
  g.bezierCurveTo(18, 36, 40, 12, 62, 14);
  g.bezierCurveTo(80, 16, 90, 32, 92, 50);
  g.bezierCurveTo(82, 42, 76, 42, 72, 44);
  g.bezierCurveTo(80, 56, 84, 68, 84, 80);
  g.fill();
  g.fillStyle = "#fbf7ef";
  g.beginPath();
  g.roundRect(8, 74, 84, 18, 9);
  g.fill();
  g.beginPath();
  g.arc(92, 53, 8, 0, 7);
  g.fill();
}

const drawn = new Map<string, Float32Array>();
function once(key: string, make: () => Float32Array): Float32Array {
  let p = drawn.get(key);
  if (!p) {
    p = make();
    drawn.set(key, p);
    if (drawn.size > 14) drawn.delete(drawn.keys().next().value!);
  }
  return p;
}

export const formPoints = (form: Form, count: number, accent: string) =>
  once(`${form}:${count}:${accent}`, () => buildPoints(draw((g) => (form === "trofeu" ? trophy(g) : digit(g, form, accent))), count, form === "trofeu" ? 0.34 : 0.2));

export const hatPoints = (kind: HatKind, count: number, accent: string) =>
  once(`${kind}:${count}:${accent}`, () => buildPoints(draw((g) => (kind === "gorro" ? santaHat(g) : partyHat(g, accent))), count, 0.3));

export function rgbOf(hex: string): [number, number, number] {
  const n = /^#[0-9a-f]{6}$/i.test(hex) ? parseInt(hex.slice(1), 16) : 0x5865f2;
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
