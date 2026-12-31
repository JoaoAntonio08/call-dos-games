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

/** `onFail`: esta live não dá para guardar assim (outro formato de vídeo); quem chamou volta para o gravador. */
export function startLight(pipe: Pipe, side: Side, audio: MediaStreamTrack, onFail: () => void): LightClip | null {
  if (!lightSupported()) return null;
  let alive = true;
  let worker: Worker;
  try {
    worker = new Worker(new URL("./clipe.worker.ts", import.meta.url), { type: "module" });
  } catch {
    return null;
  }
  const waiting = new Map<number, (t: Taken | null) => void>();
  let ids = 0;
  const fail = () => {
    if (alive) onFail();
  };
  worker.onerror = fail;
  worker.onmessage = (e: MessageEvent) => {
    const m = e.data as { kind: "codec"; mime: string } | ({ kind: "taken"; id: number } & Taken);
    if (m.kind === "codec") {
      if (!/h264/i.test(m.mime)) fail();
      return;
    }
    waiting.get(m.id)?.(m);
    waiting.delete(m.id);
  };
  try {
    pipe.transform = new w.RTCRtpScriptTransform!(worker, { side });
  } catch {
    worker.terminate();
    return null;
  }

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
      const got = await new Promise<Taken | null>((resolve) => {
        waiting.set(id, resolve);
        window.setTimeout(() => resolve(null), 4000);
        worker.postMessage({ kind: "take", id });
      });
      waiting.delete(id);
      if (!alive || !got?.list.length) return null;
      const times = timesOf(got.list);
      const video = got.list.map((k, i) => ({ data: new Uint8Array(k.data), key: k.key, t: times[i] }));
      const file = buildMp4(video, sound, info, got.at);
      return file ? { blob: new Blob([file], { type: "video/mp4" }), seconds: Math.max(1, Math.round((got.at - times[0]) / 1000)) } : null;
    },
    reset() {
      sound = [];
      worker.postMessage({ kind: "reset" });
    },
    stop() {
      if (!alive) return;
      alive = false;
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
