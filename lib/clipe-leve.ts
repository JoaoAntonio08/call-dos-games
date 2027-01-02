// Clipe sem pesar: em vez de gravar a live de novo (dois gravadores 1080p o tempo todo, que custavam mais que
// assistir), guarda o vídeo que já chega comprimido pela rede e só monta o .mp4 na hora de clipar.
// O áudio (vozes + tela) é o único que passa por um codificador, e áudio é barato.
import type { Track } from "livekit-client";
import { buildMp4, timesOf, type AudioInfo, type AudioSample } from "./clipe-mp4";

type Side = "receiver" | "sender";
type Pipe = RTCRtpReceiver | RTCRtpSender;
interface Taken {
  list: { data: ArrayBuffer; key: boolean; at: number; rtp: number | null }[];
  at: number;
}
interface TrackProcessor {
  readable: ReadableStream<AudioData>;
}
const w = globalThis as unknown as {
  RTCRtpScriptTransform?: new (worker: Worker, options: { side: Side }) => RTCRtpScriptTransform;
  MediaStreamTrackProcessor?: new (o: { track: MediaStreamTrack }) => TrackProcessor;
};

const AUDIO_KEEP = 50_000;
/** de quanto em quanto tempo confere se o vídeo está mesmo passando por aqui, enquanto não deu para clipar */
const CHECK_MS = 2500;
/** tantas conferências com a live andando e nada que sirva: esta vai para o gravador (se nem quadro passa, mais cedo) */
const MAX_MISSES = 4;
const MAX_BLIND = 2;
/** navegadores mais antigos não entregam quadro nenhum quando a live já começou: depois de duas assim, nem tenta mais */
let blind = 0;
/** som que já estava no caminho quando recomeçou não conta como novo */
const AUDIO_LAG = 250;
const now = () => performance.timeOrigin + performance.now();

/** Por onde a tela passa: quem assiste recebe, quem transmite manda. */
export function pipeOf(track: Track | undefined): { pipe: Pipe; side: Side } | null {
  const t = track as unknown as { receiver?: Pipe; sender?: Pipe } | undefined;
  if (t?.receiver) return { pipe: t.receiver, side: "receiver" };
  if (t?.sender) return { pipe: t.sender, side: "sender" };
  return null;
}

export const lightSupported = () => !!w.RTCRtpScriptTransform && !!w.MediaStreamTrackProcessor && typeof AudioEncoder !== "undefined";

export interface LightClip {
  /** o .mp4 dos últimos segundos, ou null */
  take(): Promise<{ blob: Blob; seconds: number } | null>;
  /** joga fora o que estava guardado e continua */
  reset(): void;
  stop(): void;
}

/** Quantos quadros a conexão já recebeu (ou mandou), pela conta do navegador. null = ele não diz. */
async function framesOf(pipe: Pipe, side: Side): Promise<number | null> {
  const kind = side === "receiver" ? "inbound-rtp" : "outbound-rtp";
  let n: number | null = null;
  (await pipe.getStats().catch(() => null))?.forEach((r: { type: string; framesReceived?: number; framesEncoded?: number }) => {
    const v = side === "receiver" ? r.framesReceived : r.framesEncoded;
    if (r.type === kind && typeof v === "number") n = (n ?? 0) + v;
  });
  return n;
}

/**
 * `onReady`: já tem vídeo guardado que dá um clipe (ou deixou de ter).
 * `onFail`: esta live não dá para guardar assim (outro formato, ou os quadros não passam por aqui); quem chamou volta para o gravador.
 */
export function startLight(pipe: Pipe, side: Side, audio: MediaStreamTrack, onReady: (ok: boolean) => void, onFail: () => void): LightClip | null {
  if (!lightSupported() || blind >= 2) return null;
  let alive = true;
  let worker: Worker;
  try {
    worker = new Worker(new URL("./clipe.worker.ts", import.meta.url), { type: "module" });
  } catch {
    return null;
  }
  const waiting = new Map<number, (t: Taken | null) => void>();
  let ids = 0;
  // geração do que está guardado: cada recomeço abre outra, e resposta de geração passada é jogada fora
  let gen = 0;
  let since = 0;
  const fail = () => {
    if (alive) onFail();
  };
  worker.onerror = fail;
  worker.onmessage = (e: MessageEvent) => {
    const m = e.data as { kind: "codec"; mime: string } | { kind: "no" } | { kind: "ready"; gen: number; ok: boolean } | { kind: "count"; seen: number } | ({ kind: "taken"; id: number; gen: number } & Taken);
    if (!alive) return;
    if (m.kind === "ready") {
      if (m.gen !== gen) return;
      ready = m.ok;
      if (!m.ok) watch();
      onReady(m.ok);
      return;
    }
    if (m.kind === "no") {
      fail();
      return;
    }
    if (m.kind === "count") {
      void judge(m.seen);
      return;
    }
    if (m.kind === "codec") {
      if (!/h264/i.test(m.mime)) fail();
      return;
    }
    if (m.gen === gen) waiting.get(m.id)?.(m);
    waiting.delete(m.id);
  };

  /* ---- está passando vídeo de verdade? ---- */
  let ready = false;
  let timer = 0;
  let misses = 0;
  let last: number | null = null;
  const watch = () => {
    window.clearTimeout(timer);
    misses = 0;
    last = null;
    timer = window.setTimeout(ask, CHECK_MS);
  };
  const ask = () => worker.postMessage({ kind: "count" });
  const judge = async (seen: number) => {
    const n = await framesOf(pipe, side);
    if (!alive || ready) return;
    // live parada (janela escondida, tela pausada) não é defeito: só conta quando a conexão recebeu quadros novos
    const moving = n === null ? seen > 0 : last !== null && n > last;
    last = n;
    if (moving && ++misses >= (seen ? MAX_MISSES : MAX_BLIND)) {
      if (!seen) blind++;
      fail();
      return;
    }
    window.clearTimeout(timer);
    timer = window.setTimeout(ask, CHECK_MS);
  };
  try {
    pipe.transform = new w.RTCRtpScriptTransform!(worker, { side });
  } catch {
    worker.terminate();
    return null;
  }
  watch();

  /* ---- áudio ---- */
  let sound: AudioSample[] = [];
  let info: AudioInfo | null = null;
  let enc: AudioEncoder | null = null;
  let reader: ReadableStreamDefaultReader<AudioData> | null = null;
  void (async () => {
    try {
      reader = new w.MediaStreamTrackProcessor!({ track: audio }).readable.getReader();
      let offset: number | null = null;
      for (;;) {
        const { value: data, done } = await reader.read();
        if (done || !data) break;
        if (!alive) {
          data.close();
          break;
        }
        const lag = now() - data.timestamp / 1000;
        // o relógio do áudio e o do PC andam quase iguais; a diferença entra aos poucos
        offset = offset === null || Math.abs(lag - offset) > 1000 ? lag : offset + (lag - offset) * 0.002;
        if (!enc) {
          const base = { sampleRate: data.sampleRate, numberOfChannels: data.numberOfChannels, bitrate: 128_000 };
          const aac = { ...base, codec: "mp4a.40.2" };
          const codec = (await AudioEncoder.isConfigSupported(aac).catch(() => null))?.supported ? ("aac" as const) : ("opus" as const);
          info = { codec, rate: base.sampleRate, channels: base.numberOfChannels };
          enc = new AudioEncoder({
            output: (chunk, meta) => {
              const d = meta?.decoderConfig?.description;
              if (d && info) info.description = ArrayBuffer.isView(d) ? new Uint8Array(d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength) as ArrayBuffer) : new Uint8Array(d as ArrayBuffer);
              const bytes = new Uint8Array(chunk.byteLength);
              chunk.copyTo(bytes);
              const t = chunk.timestamp / 1000 + (offset ?? 0);
              if (t < since) return; // entrou no codificador antes do recomeço
              sound.push({ data: bytes, t });
              if (sound.length > 200 && sound[100].t < t - AUDIO_KEEP) sound = sound.slice(100);
            },
            // sem áudio o clipe ainda vale: sai só a imagem
            error: () => (enc = null),
          });
          enc.configure(codec === "aac" ? aac : { ...base, codec: "opus" });
        }
        if (enc.state === "configured" && enc.encodeQueueSize < 50) enc.encode(data);
        data.close();
      }
    } catch {
      /* idem */
    }
  })();

  return {
    async take() {
      if (!alive) return null;
      const id = ++ids;
      const mine = gen;
      const got = await new Promise<Taken | null>((resolve) => {
        waiting.set(id, resolve);
        window.setTimeout(() => resolve(null), 4000);
        worker.postMessage({ kind: "take", id });
      });
      waiting.delete(id);
      if (!alive || mine !== gen || !got?.list.length) return null;
      const times = timesOf(got.list);
      const video = got.list.map((k, i) => ({ data: new Uint8Array(k.data), key: k.key, t: times[i] }));
      const file = buildMp4(video, sound, info, got.at);
      return file ? { blob: new Blob([file], { type: "video/mp4" }), seconds: Math.max(1, Math.round((got.at - times[0]) / 1000)) } : null;
    },
    reset() {
      gen++;
      ready = false;
      since = now() + AUDIO_LAG;
      sound = [];
      // quem já tinha pedido um clipe fica sem ele: era do que acabou de ser jogado fora
      for (const r of waiting.values()) r(null);
      waiting.clear();
      worker.postMessage({ kind: "reset", gen });
      watch();
    },
    stop() {
      if (!alive) return;
      alive = false;
      window.clearTimeout(timer);
      sound = [];
      for (const r of waiting.values()) r(null);
      waiting.clear();
      void reader?.cancel().catch(() => {});
      try {
        if (enc && enc.state !== "closed") enc.close();
      } catch {
        /* já fechou */
      }
      try {
        pipe.transform = null;
      } catch {
        /* a call já acabou */
      }
      // o vídeo ainda pode ter quadros no caminho: só depois o trabalhador vai embora
      window.setTimeout(() => worker.terminate(), 1500);
    },
  };
}
