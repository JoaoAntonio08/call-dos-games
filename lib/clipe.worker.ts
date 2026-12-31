// Fica no caminho do vídeo que chega (ou sai) pelo WebRTC: deixa cada quadro passar na hora e guarda uma cópia
// dos últimos segundos, ainda comprimida. Nada é decodificado nem gravado de novo aqui.

interface Kept {
  data: ArrayBuffer;
  key: boolean;
  /** hora de chegada (ms), para casar com o áudio */
  at: number;
  /** relógio do vídeo (90 kHz), que não treme com a rede */
  rtp: number | null;
}
type Ctx = { onrtctransform: ((e: { transformer: Passage }) => void) | null; onmessage: ((e: MessageEvent) => void) | null; postMessage: (m: unknown, t?: Transferable[]) => void };
interface Frame {
  data: ArrayBuffer;
  type?: "key" | "delta" | "empty";
  getMetadata(): { rtpTimestamp?: number; mimeType?: string; spatialIndex?: number };
}
interface Passage {
  readable: ReadableStream<Frame>;
  writable: WritableStream<Frame>;
  options: { side: "receiver" | "sender" };
  sendKeyFrameRequest?: () => Promise<void>;
  generateKeyFrame?: () => Promise<unknown>;
}

/** o clipe tem de 20 a uns 44 s: isto e mais o tempo até o quadro inteiro anterior */
const KEEP_MS = 20_000;
/** sem quadro inteiro há tanto tempo, pede um (é onde o clipe pode começar) */
const KEY_EVERY = 20_000;
/** teto de memória, para uma live em 4K não crescer sem fim */
const MAX_BYTES = 60_000_000;

const ctx = self as unknown as Ctx;
let kept: Kept[] = [];
let bytes = 0;
let askKey: (() => void) | null = null;
let told = false;
const now = () => performance.timeOrigin + performance.now();

function trim(at: number) {
  // só dá para cortar em quadro inteiro: solta o primeiro grupo quando o seguinte já cobre a janela
  for (;;) {
    const next = kept.findIndex((k, i) => i > 0 && k.key);
    if (next < 0) {
      if (bytes > MAX_BYTES) clear();
      return;
    }
    if (kept[next].at > at - KEEP_MS && bytes <= MAX_BYTES) return;
    for (const k of kept.splice(0, next)) bytes -= k.data.byteLength;
  }
}
function clear() {
  kept = [];
  bytes = 0;
}

ctx.onrtctransform = ({ transformer }) => {
  clear();
  let lastKey = 0;
  let asked = 0;
  const wait = KEY_EVERY + Math.random() * 4000; // cada pessoa num instante: o primeiro pedido serve para todas
  askKey = () => {
    asked = now();
    const p = transformer.options.side === "receiver" ? transformer.sendKeyFrameRequest?.() : transformer.generateKeyFrame?.();
    void p?.catch(() => {});
  };
  void transformer.readable
    .pipeThrough(
      new TransformStream<Frame, Frame>({
        transform(f, out) {
          try {
            const meta = f.getMetadata();
            if (!told && meta.mimeType) {
              told = true;
              ctx.postMessage({ kind: "codec", mime: meta.mimeType });
            }
            const at = now();
            const key = f.type === "key";
            if (key) lastKey = at;
            if ((kept.length || key) && f.data.byteLength) {
              kept.push({ data: f.data.slice(0), key, at, rtp: meta.rtpTimestamp ?? null });
              bytes += f.data.byteLength;
              if (key || bytes > MAX_BYTES) trim(at);
            }
            if (at - lastKey > (kept.length ? wait : 1500) && at - asked > 3000) askKey?.();
          } catch {
            /* guardar é um extra: o vídeo passa de qualquer jeito */
          }
          out.enqueue(f);
        },
      }),
    )
    .pipeTo(transformer.writable)
    .catch(() => {});
};

ctx.onmessage = (e) => {
  const m = e.data as { kind: "reset" } | { kind: "take"; id: number };
  if (m.kind === "reset") {
    clear();
    askKey?.();
    return;
  }
  const list = kept.map((k) => ({ ...k, data: k.data.slice(0) }));
  ctx.postMessage({ kind: "taken", id: m.id, list, at: now() }, list.map((k) => k.data));
};
