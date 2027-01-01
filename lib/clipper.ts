"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Track } from "livekit-client";
import { lightSupported, pipeOf, startLight, type LightClip } from "./clipe-leve";

/* ------------------------------------------------------------------ */
/* Clipar momento: guarda sempre os últimos ~40 s da call para salvar   */
/* depois do lance. Com tela (a live de alguém ou a sua tela só para     */
/* clipes) vira vídeo; sem tela nenhuma, vira áudio com as vozes.        */
/*                                                                      */
/* Um arquivo de vídeo só pode começar num ponto de cabeçalho, então     */
/* rodam dois gravadores defasados em meia janela: na hora de clipar,    */
/* o mais antigo tem entre 20 e 40 s e vira o clipe.                     */
/*                                                                      */
/* Gravar vídeo assim custa caro. Quando a tela vem pela call em H.264,  */
/* lib/clipe-leve.ts guarda o que já chega comprimido e os gravadores    */
/* nem ligam; eles ficam para o resto (só voz, tela só para clipes).     */
/* ------------------------------------------------------------------ */

const WINDOW_MS = 40_000;
const BITRATE = 4_000_000;

export type ClipExt = "mp4" | "webm" | "m4a" | "weba";

function pickMime(kind: "video" | "audio"): { mime: string; ext: ClipExt } | null {
  if (typeof MediaRecorder === "undefined") return null;
  if (kind === "audio") {
    const audio: [string, ClipExt][] = [
      ["audio/webm;codecs=opus", "weba"],
      ["audio/mp4;codecs=mp4a.40.2", "m4a"],
      ["audio/mp4", "m4a"],
      ["audio/webm", "weba"],
    ];
    for (const [mime, ext] of audio) if (MediaRecorder.isTypeSupported(mime)) return { mime, ext };
    return null;
  }
  const options: [string, ClipExt][] = [
    ["video/mp4;codecs=avc1.640028,mp4a.40.2", "mp4"],
    ["video/mp4;codecs=avc1,mp4a.40.2", "mp4"],
    ["video/mp4", "mp4"],
    ["video/webm;codecs=vp9,opus", "webm"],
    ["video/webm;codecs=vp8,opus", "webm"],
    ["video/webm", "webm"],
  ];
  for (const [mime, ext] of options) if (MediaRecorder.isTypeSupported(mime)) return { mime, ext };
  return null;
}

interface Slot {
  rec: MediaRecorder | null;
  chunks: Blob[];
  startedAt: number;
  timer: number;
  /** quando alguém pediu o clipe, o próximo onstop entrega o vídeo aqui */
  take: ((b: Blob | null) => void) | null;
}

export interface ClipResult {
  blob: Blob;
  ext: ClipExt;
  seconds: number;
  /** "audio" quando não tinha tela nenhuma para gravar */
  kind: "video" | "audio";
}

export function useClipper({
  enabled,
  video,
  source,
  audio,
  extraAudio = [],
  resetKey = "",
}: {
  enabled: boolean;
  video?: MediaStreamTrack;
  /** a tela que passa pela call (sem ela, ou se não der, `video` é gravado) */
  source?: Track;
  audio: Track[];
  extraAudio?: MediaStreamTrack[];
  /** quando muda (entrou/saiu gente, alguém mudou o consentimento), o que estava gravado é jogado fora */
  resetKey?: string;
}) {
  const [ready, setReady] = useState(false);
  // qual buffer está rodando: muda a cada recomeço, para quem pediu o clipe saber se ainda é o mesmo
  const bufferRef = useRef<{ epoch: number; key: string | null }>({ epoch: 0, key: null });
  const [busy, setBusy] = useState(false);
  const ctxRef = useRef<AudioContext | null>(null);
  const destRef = useRef<MediaStreamAudioDestinationNode | null>(null);
  const sourcesRef = useRef(new Map<string, MediaStreamAudioSourceNode>());
  const slotsRef = useRef<Slot[]>([]);
  const [formats] = useState(() => ({ video: pickMime("video"), audio: pickMime("audio") }));
  const streamRef = useRef<MediaStream | null>(null);

  const videoTrack = enabled && video?.readyState !== "ended" ? video : undefined;
  const kind: "video" | "audio" = videoTrack ? "video" : "audio";
  const format = formats[kind];
  // telas que não deram para guardar como chegam (outro formato de vídeo): ficam com os gravadores
  const [heavy, setHeavy] = useState<string | null>(null);
  const lightRef = useRef<LightClip | null>(null);
  const canLight = !!videoTrack && !!source && heavy !== videoTrack.id && lightSupported() && !!pipeOf(source);
  const lightSource = canLight ? source : undefined;

  /* ---------------- mixer de áudio (tela + vozes) ---------------- */
  // os efeitos rodam na ordem em que aparecem: este cria o mixer antes dos de baixo usarem
  useEffect(() => {
    if (!enabled) return;
    const ctx = ctxRef.current ?? new AudioContext();
    ctxRef.current = ctx;
    destRef.current ??= ctx.createMediaStreamDestination();
    // um tom mudo mantém a trilha de áudio viva mesmo com todo mundo calado
    const keep = ctx.createConstantSource();
    const g = ctx.createGain();
    g.gain.value = 0;
    keep.connect(g).connect(destRef.current);
    keep.start();
    return () => {
      keep.stop();
      keep.disconnect();
    };
  }, [enabled]);

  const allAudio = [...audio.map((t) => t.mediaStreamTrack).filter((t): t is MediaStreamTrack => !!t), ...extraAudio];
  const audioKey = allAudio.map((t) => t.id).join(",");
  useEffect(() => {
    const ctx = ctxRef.current;
    const dest = destRef.current;
    if (!enabled || !ctx || !dest) return;
    const want = new Map(allAudio.map((t) => [t.id, t]));
    for (const [id, node] of sourcesRef.current) {
      if (!want.has(id)) {
        node.disconnect();
        sourcesRef.current.delete(id);
      }
    }
    for (const [id, track] of want) {
      if (sourcesRef.current.has(id)) continue;
      try {
        const node = ctx.createMediaStreamSource(new MediaStream([track]));
        node.connect(dest);
        sourcesRef.current.set(id, node);
      } catch {
        /* trilha sem áudio de verdade */
      }
    }
    if (ctx.state === "suspended") void ctx.resume().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [audioKey, enabled]);

  /* ---------------- o vídeo como chega ---------------- */
  const lightKey = useRef(resetKey);
  useEffect(() => {
    const dest = destRef.current;
    const p = pipeOf(lightSource);
    const sound = dest?.stream.getAudioTracks()[0];
    if (!enabled || !videoTrack || !p || !sound) return;
    const giveUp = () => setHeavy(videoTrack.id);
    // o botão de clipar só aparece quando já tem vídeo guardado que preste
    const l = startLight(p.pipe, p.side, sound, setReady, giveUp);
    if (!l) {
      giveUp();
      return;
    }
    lightRef.current = l;
    bufferRef.current = { epoch: bufferRef.current.epoch + 1, key: lightKey.current };
    setReady(false);
    return () => {
      l.stop();
      lightRef.current = null;
      bufferRef.current = { epoch: bufferRef.current.epoch + 1, key: null };
      setReady(false);
    };
  }, [enabled, videoTrack, lightSource]);
  useEffect(() => {
    if (lightKey.current === resetKey) return;
    lightKey.current = resetKey;
    if (!lightRef.current) return;
    lightRef.current.reset();
    setReady(false);
    bufferRef.current = { epoch: bufferRef.current.epoch + 1, key: resetKey };
  }, [resetKey]);

  /* ---------------- gravadores defasados ---------------- */
  useEffect(() => {
    if (canLight) return;
    const fmt = format;
    const dest = destRef.current;
    if (!enabled || !fmt || !dest) {
      setReady(false);
      return;
    }
    const stream = new MediaStream([...(videoTrack ? [videoTrack] : []), ...dest.stream.getAudioTracks()]);
    streamRef.current = stream;
    let alive = true;

    const start = (slot: Slot) => {
      if (!alive) return;
      let rec: MediaRecorder;
      try {
        rec = new MediaRecorder(stream, videoTrack ? { mimeType: fmt.mime, videoBitsPerSecond: BITRATE, audioBitsPerSecond: 128_000 } : { mimeType: fmt.mime, audioBitsPerSecond: 128_000 });
      } catch {
        setReady(false);
        return;
      }
      slot.rec = rec;
      slot.chunks = [];
      slot.startedAt = Date.now();
      rec.ondataavailable = (e) => e.data.size && slot.chunks.push(e.data);
      rec.onstop = () => {
        const take = slot.take;
        slot.take = null;
        if (take) take(slot.chunks.length ? new Blob(slot.chunks, { type: fmt.mime.split(";")[0] }) : null);
        slot.chunks = [];
        start(slot); // recomeça na hora
      };
      rec.start(1000);
      window.clearTimeout(slot.timer);
      slot.timer = window.setTimeout(() => slot.rec?.state === "recording" && slot.rec.stop(), WINDOW_MS);
    };

    const slots: Slot[] = [0, 1].map(() => ({ rec: null, chunks: [], startedAt: 0, timer: 0, take: null }));
    slotsRef.current = slots;
    bufferRef.current = { epoch: bufferRef.current.epoch + 1, key: resetKey };
    start(slots[0]);
    const offset = window.setTimeout(() => start(slots[1]), WINDOW_MS / 2);
    setReady(true);

    return () => {
      alive = false;
      window.clearTimeout(offset);
      for (const s of slots) {
        window.clearTimeout(s.timer);
        s.take?.(null);
        s.take = null;
        if (s.rec && s.rec.state !== "inactive") {
          s.rec.onstop = null;
          s.rec.stop();
        }
      }
      // o que foi gravado aqui não sai mais em clipe nenhum
      slotsRef.current = [];
      bufferRef.current = { epoch: bufferRef.current.epoch + 1, key: null };
      setReady(false);
    };
  }, [enabled, videoTrack, format, resetKey, canLight]);

  // sai da call / desliga: fecha o mixer
  useEffect(() => {
    if (enabled) return;
    for (const n of sourcesRef.current.values()) n.disconnect();
    sourcesRef.current.clear();
    void ctxRef.current?.close().catch(() => {});
    ctxRef.current = null;
    destRef.current = null;
  }, [enabled]);

  const clip = useCallback(async (): Promise<ClipResult | null> => {
    const light = lightRef.current;
    const { epoch } = bufferRef.current;
    // recomeçou no meio (alguém entrou, saiu ou mudou de ideia): o que foi pedido não vale mais
    const same = () => bufferRef.current.epoch === epoch;
    if (light) {
      setBusy(true);
      const r = await light.take().catch(() => null);
      setBusy(false);
      return r && same() ? { ...r, ext: "mp4", kind: "video" } : null;
    }
    const fmt = format;
    const slot = slotsRef.current.filter((s) => s.rec?.state === "recording").sort((a, b) => a.startedAt - b.startedAt)[0];
    if (!slot || !fmt || slot.take) return null;
    setBusy(true);
    const seconds = Math.round((Date.now() - slot.startedAt) / 1000);
    const blob = await new Promise<Blob | null>((resolve) => {
      slot.take = resolve;
      window.clearTimeout(slot.timer);
      slot.rec!.stop();
    });
    setBusy(false);
    return blob && blob.size > 0 && same() ? { blob, ext: fmt.ext, seconds, kind } : null;
  }, [format, kind]);

  /** o buffer que está gravando agora: `key` é o resetKey com que ele começou (null se parado) */
  const buffer = useCallback(() => ({ ...bufferRef.current }), []);

  return { supported: !!format || canLight, ready, busy, clip, kind, buffer };
}
