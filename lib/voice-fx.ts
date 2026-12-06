"use client";

/*
 * Efeitos na voz, dentro da call: o microfone passa por um filtro (Web Audio) antes de sair para a turma.
 * Tudo roda no seu aparelho; quem ouve não precisa de nada. Vale até sair da call (a próxima começa normal).
 *
 * Grave/fino usam o mudador de tom por linha de atraso do "Jungle" (Chris Wilson, MIT): duas linhas de atraso
 * com o tempo variando em rampa, trocando de uma para a outra num cross-fade. Atrasa a voz em ~0,1 s.
 */

import { Track, type AudioProcessorOptions, type LocalAudioTrack, type Room, type TrackProcessor } from "livekit-client";

export type VoiceFx = "normal" | "robo" | "grave" | "fino" | "radio" | "caverna";

export const VOICE_FX: { id: VoiceFx; label: string; hint: string }[] = [
  { id: "normal", label: "Normal", hint: "Sua voz de sempre" },
  { id: "robo", label: "Robô", hint: "Voz metálica de robô" },
  { id: "grave", label: "Grave", hint: "Voz mais grossa" },
  { id: "fino", label: "Fino", hint: "Voz de esquilo" },
  { id: "radio", label: "Rádio", hint: "Rádio antigo / walkie-talkie" },
  { id: "caverna", label: "Caverna", hint: "Eco de caverna" },
];

/* ---------------- mudador de tom ---------------- */

const BUFFER_TIME = 0.1;
const FADE_TIME = 0.05;

function fadeBuffer(ctx: BaseAudioContext) {
  const sr = ctx.sampleRate;
  const len1 = Math.round(BUFFER_TIME * sr);
  const len2 = Math.round((BUFFER_TIME - 2 * FADE_TIME) * sr);
  const buf = ctx.createBuffer(1, len1 + len2, sr);
  const p = buf.getChannelData(0);
  const fadeLen = FADE_TIME * sr;
  const in1 = fadeLen;
  const in2 = len1 - fadeLen;
  for (let i = 0; i < len1; i++) p[i] = i < in1 ? Math.sqrt(i / fadeLen) : i >= in2 ? Math.sqrt(1 - (i - in2) / fadeLen) : 1;
  return buf;
}

function rampBuffer(ctx: BaseAudioContext, up: boolean) {
  const sr = ctx.sampleRate;
  const len1 = Math.round(BUFFER_TIME * sr);
  const len2 = Math.round((BUFFER_TIME - 2 * FADE_TIME) * sr);
  const len = len1 + len2;
  const buf = ctx.createBuffer(1, len, sr);
  const p = buf.getChannelData(0);
  for (let i = 0; i < len1; i++) p[i] = up ? (len1 - i) / len : i / len1;
  return buf;
}

/** Liga input → output mudando o tom: `shift` > 0 sobe (fino), < 0 desce (grave). Devolve o que precisa parar. */
function pitchShift(ctx: AudioContext, input: AudioNode, output: AudioNode, shift: number): AudioScheduledSourceNode[] {
  const loop = (b: AudioBuffer) => {
    const s = ctx.createBufferSource();
    s.buffer = b;
    s.loop = true;
    return s;
  };
  const down = rampBuffer(ctx, false);
  const upB = rampBuffer(ctx, true);
  const fade = fadeBuffer(ctx);
  const [m1, m2, m3, m4] = [loop(down), loop(down), loop(upB), loop(upB)];
  const [g1, g2, g3, g4] = [ctx.createGain(), ctx.createGain(), ctx.createGain(), ctx.createGain()];
  const up = shift > 0;
  g1.gain.value = g2.gain.value = up ? 0 : 1;
  g3.gain.value = g4.gain.value = up ? 1 : 0;
  const mg1 = ctx.createGain();
  const mg2 = ctx.createGain();
  mg1.gain.value = mg2.gain.value = 0.5 * BUFFER_TIME * Math.abs(shift);
  m1.connect(g1).connect(mg1);
  m2.connect(g2).connect(mg2);
  m3.connect(g3).connect(mg1);
  m4.connect(g4).connect(mg2);
  const d1 = ctx.createDelay(1);
  const d2 = ctx.createDelay(1);
  mg1.connect(d1.delayTime);
  mg2.connect(d2.delayTime);
  const [f1, f2] = [loop(fade), loop(fade)];
  const x1 = ctx.createGain();
  const x2 = ctx.createGain();
  x1.gain.value = x2.gain.value = 0;
  f1.connect(x1.gain);
  f2.connect(x2.gain);
  input.connect(d1).connect(x1).connect(output);
  input.connect(d2).connect(x2).connect(output);
  const t = ctx.currentTime + 0.05;
  const t2 = t + BUFFER_TIME - FADE_TIME;
  for (const s of [m1, m3, f1]) s.start(t);
  for (const s of [m2, m4, f2]) s.start(t2);
  return [m1, m2, m3, m4, f1, f2];
}

/* ---------------- os efeitos ---------------- */

function build(ctx: AudioContext, fx: VoiceFx, input: AudioNode, output: AudioNode): AudioScheduledSourceNode[] {
  switch (fx) {
    case "robo": {
      // modulação em anel: a voz é multiplicada por uma senoide grave
      const ring = ctx.createGain();
      ring.gain.value = 0;
      const osc = ctx.createOscillator();
      osc.frequency.value = 55;
      osc.connect(ring.gain);
      const boost = ctx.createGain();
      boost.gain.value = 1.6;
      input.connect(ring).connect(boost).connect(output);
      osc.start();
      return [osc];
    }
    case "grave":
      return pitchShift(ctx, input, output, -0.5);
    case "fino":
      return pitchShift(ctx, input, output, 0.7);
    case "radio": {
      const hp = ctx.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.value = 450;
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = 3200;
      const shaper = ctx.createWaveShaper();
      const curve = new Float32Array(1024);
      for (let i = 0; i < curve.length; i++) {
        const x = (i / (curve.length - 1)) * 2 - 1;
        curve[i] = Math.tanh(2.2 * x);
      }
      shaper.curve = curve;
      const g = ctx.createGain();
      g.gain.value = 1.3;
      input.connect(hp).connect(lp).connect(shaper).connect(g).connect(output);
      return [];
    }
    case "caverna": {
      input.connect(output); // a voz seca continua
      const delay = ctx.createDelay(1);
      delay.delayTime.value = 0.22;
      const fb = ctx.createGain();
      fb.gain.value = 0.42;
      const wet = ctx.createGain();
      wet.gain.value = 0.55;
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = 2400;
      input.connect(delay);
      delay.connect(lp).connect(fb).connect(delay);
      delay.connect(wet).connect(output);
      return [];
    }
    default:
      input.connect(output);
      return [];
  }
}

class FxProcessor implements TrackProcessor<Track.Kind.Audio, AudioProcessorOptions> {
  name = "cdg-voz";
  processedTrack?: MediaStreamTrack;
  private fx: VoiceFx;
  private nodes: { src?: MediaStreamAudioSourceNode; dest?: MediaStreamAudioDestinationNode; sources: AudioScheduledSourceNode[] } = { sources: [] };

  constructor(fx: VoiceFx) {
    this.fx = fx;
  }

  async init(opts: AudioProcessorOptions) {
    const ctx = opts.audioContext;
    if (ctx.state === "suspended") await ctx.resume().catch(() => {});
    const src = ctx.createMediaStreamSource(new MediaStream([opts.track]));
    const dest = ctx.createMediaStreamDestination();
    const sources = build(ctx, this.fx, src, dest);
    this.nodes = { src, dest, sources };
    this.processedTrack = dest.stream.getAudioTracks()[0];
  }

  async restart(opts: AudioProcessorOptions) {
    await this.destroy();
    await this.init(opts);
  }

  async destroy() {
    for (const s of this.nodes.sources) {
      try {
        s.stop();
      } catch {
        /* já parou */
      }
    }
    this.nodes.src?.disconnect();
    this.processedTrack = undefined;
    this.nodes = { sources: [] };
  }
}

/* ---------------- ligar na call ---------------- */

let current: VoiceFx = "normal";
let ctx: AudioContext | null = null;

export const currentVoiceFx = () => current;

function micTrack(room: Room) {
  return room.localParticipant.getTrackPublication(Track.Source.Microphone)?.track as LocalAudioTrack | undefined;
}

async function apply(room: Room) {
  const track = micTrack(room);
  if (!track) return; // microfone ainda não abriu: aplica quando publicar (reapplyVoiceFx)
  if (current === "normal") {
    if (track.getProcessor()) await track.stopProcessor().catch(() => {});
    return;
  }
  ctx ??= new AudioContext();
  await track.setAudioContext(ctx);
  await track.setProcessor(new FxProcessor(current));
}

/** Troca o efeito da sua voz nesta call. */
export async function setVoiceFx(room: Room, fx: VoiceFx) {
  current = fx;
  await apply(room).catch(() => {
    current = "normal";
  });
}

/** O microfone foi (re)publicado: o efeito escolhido volta. */
export function reapplyVoiceFx(room: Room) {
  if (current !== "normal") void apply(room).catch(() => {});
}

/** Saiu da call: a próxima começa com a voz normal. */
export function resetVoiceFx() {
  current = "normal";
}
