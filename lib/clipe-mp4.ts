// Monta um .mp4 com vídeo H.264 e áudio que já estão comprimidos. Só escreve o "índice" em volta dos
// pedaços: não recodifica nada, por isso o clipe quase não custa CPU (lib/clipe-leve.ts explica o porquê).

export interface VideoSample {
  /** quadro inteiro como chega do WebRTC (Annex B: unidades separadas por 00 00 01) */
  data: Uint8Array;
  key: boolean;
  /** milissegundos */
  t: number;
}
export interface AudioSample {
  data: Uint8Array;
  t: number;
}
export interface AudioInfo {
  codec: "aac" | "opus";
  rate: number;
  channels: number;
  /** AudioSpecificConfig (AAC) ou cabeçalho OpusHead, como o AudioEncoder entrega */
  description?: Uint8Array;
}

const SCALE_V = 90_000;

function cat(parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
const u8 = (...n: number[]) => Uint8Array.from(n);
const u16 = (n: number) => u8((n >>> 8) & 255, n & 255);
const u32 = (n: number) => u8((n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255);
const u32s = (list: number[]) => {
  const out = new Uint8Array(list.length * 4);
  const v = new DataView(out.buffer);
  list.forEach((n, i) => v.setUint32(i * 4, n));
  return out;
};
const text = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
const zeros = (n: number) => new Uint8Array(n);
const box = (type: string, ...parts: Uint8Array[]) => {
  const body = cat(parts);
  return cat([u32(body.length + 8), text(type), body]);
};
const full = (type: string, version: number, flags: number, ...parts: Uint8Array[]) => box(type, u32((version << 24) | flags), ...parts);

/** Separa as unidades (NAL) de um quadro Annex B. */
export function nals(d: Uint8Array): Uint8Array[] {
  const out: Uint8Array[] = [];
  let start = -1;
  for (let i = 0; i + 2 < d.length; i++) {
    if (d[i + 2] > 1) {
      i += 2;
      continue;
    }
    if (d[i] === 0 && d[i + 1] === 0 && d[i + 2] === 1) {
      if (start >= 0) out.push(d.subarray(start, i > start && d[i - 1] === 0 ? i - 1 : i));
      start = i + 3;
      i += 2;
    }
  }
  if (start >= 0) out.push(d.subarray(start));
  return out.filter((n) => n.length > 0);
}
const typeOf = (n: Uint8Array) => n[0] & 31;

/** Largura e altura escritas no SPS (o cabeçalho do H.264). */
export function sizeOf(sps: Uint8Array): { width: number; height: number } {
  // tira os bytes "03" de proteção
  const raw: number[] = [];
  for (let i = 1; i < sps.length; i++) {
    if (i > 2 && sps[i] === 3 && sps[i - 1] === 0 && sps[i - 2] === 0) continue;
    raw.push(sps[i]);
  }
  let bit = 0;
  const read = (n: number) => {
    let v = 0;
    for (let i = 0; i < n; i++, bit++) v = v * 2 + (((raw[bit >> 3] ?? 0) >> (7 - (bit & 7))) & 1);
    return v;
  };
  const ue = () => {
    let z = 0;
    while (!read(1) && z < 32) z++;
    return 2 ** z - 1 + read(z);
  };
  const se = () => {
    const v = ue();
    return v & 1 ? (v + 1) / 2 : -v / 2;
  };
  const profile = read(8);
  read(16);
  ue();
  let chroma = 1;
  if ([100, 110, 122, 244, 44, 83, 86, 118, 128].includes(profile)) {
    chroma = ue();
    if (chroma === 3) read(1);
    ue();
    ue();
    read(1);
    if (read(1))
      for (let i = 0; i < (chroma === 3 ? 12 : 8); i++)
        if (read(1)) {
          let last = 8;
          let next = 8;
          for (let j = 0; j < (i < 6 ? 16 : 64); j++) {
            if (next) next = (last + se() + 256) % 256;
            last = next || last;
          }
        }
  }
  ue();
  const poc = ue();
  if (poc === 0) ue();
  else if (poc === 1) {
    read(1);
    se();
    se();
    for (let i = ue(); i > 0; i--) se();
  }
  ue();
  read(1);
  const w = (ue() + 1) * 16;
  const mapH = ue() + 1;
  const frameOnly = read(1);
  if (!frameOnly) read(1);
  read(1);
  let [l, r, t, b] = [0, 0, 0, 0];
  if (read(1)) [l, r, t, b] = [ue(), ue(), ue(), ue()];
  const cx = chroma === 1 || chroma === 2 ? 2 : 1;
  const cy = (chroma === 1 ? 2 : 1) * (2 - frameOnly);
  return { width: w - (l + r) * cx, height: (2 - frameOnly) * mapH * 16 - (t + b) * cy };
}

/** Hora (ms) de cada quadro. A chegada treme com a rede; o relógio do vídeo (90 kHz) não, então vale ele,
 * encostado na chegada mais rápida. Se ele pular (trocou de codificador), volta a valer a chegada. */
export function timesOf(list: { at: number; rtp: number | null }[]): number[] {
  const out: number[] = [];
  let seg = 0;
  const close = (end: number) => {
    const part = list.slice(seg, end);
    if (!part.length) return;
    const r0 = part[0].rtp ?? 0;
    const rel = part.map((k) => (((k.rtp ?? 0) - r0) | 0) / 90);
    const base = part[0].rtp === null ? 0 : part.reduce((m, k, i) => Math.min(m, k.at - rel[i]), Infinity);
    part.forEach((k, i) => {
      const t = k.rtp === null ? k.at : base + rel[i];
      out.push(Math.max(t, (out[out.length - 1] ?? -Infinity) + 1));
    });
    seg = end;
  };
  for (let i = 1; i < list.length; i++) {
    const a = list[i - 1];
    const b = list[i];
    const jump = a.rtp === null || b.rtp === null ? a.rtp !== b.rtp : Math.abs((((b.rtp - a.rtp) | 0) / 90) - (b.at - a.at)) > 2000;
    if (jump) close(i);
  }
  close(list.length);
  return out;
}

/** Durações iguais seguidas viram um par só. */
function runs(list: number[]): Uint8Array {
  const pairs: number[] = [];
  for (const d of list) {
    if (pairs.length && pairs[pairs.length - 1] === d) pairs[pairs.length - 2]++;
    else pairs.push(1, d);
  }
  return cat([u32(pairs.length / 2), u32s(pairs)]);
}

interface TrackBox {
  id: number;
  kind: "vide" | "soun";
  scale: number;
  durations: number[];
  sizes: number[];
  keys?: number[];
  entry: Uint8Array;
  width: number;
  height: number;
  /** atraso do começo, em ms */
  delay: number;
}

function trak(t: TrackBox, offset: number): Uint8Array {
  const total = t.durations.reduce((a, b) => a + b, 0);
  const ms = Math.round((total / t.scale) * 1000);
  const matrix = u32s([0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000]);
  const edit = t.delay > 0 ? [box("edts", full("elst", 0, 0, u32(2), u32(t.delay), u32(0xffffffff), u32(0x10000), u32(ms), u32(0), u32(0x10000)))] : [];
  return box(
    "trak",
    full("tkhd", 0, 3, u32(0), u32(0), u32(t.id), u32(0), u32(ms + t.delay), zeros(8), u16(0), u16(t.kind === "soun" ? 1 : 0), u16(t.kind === "soun" ? 0x100 : 0), u16(0), matrix, u32(t.width * 65536), u32(t.height * 65536)),
    ...edit,
    box(
      "mdia",
      full("mdhd", 0, 0, u32(0), u32(0), u32(t.scale), u32(total), u16(0x55c4), u16(0)),
      full("hdlr", 0, 0, u32(0), text(t.kind), zeros(12), text("CdG\0")),
      box(
        "minf",
        t.kind === "vide" ? full("vmhd", 0, 1, zeros(8)) : full("smhd", 0, 0, zeros(4)),
        box("dinf", full("dref", 0, 0, u32(1), full("url ", 0, 1))),
        box(
          "stbl",
          full("stsd", 0, 0, u32(1), t.entry),
          full("stts", 0, 0, runs(t.durations)),
          ...(t.keys ? [full("stss", 0, 0, u32(t.keys.length), u32s(t.keys))] : []),
          full("stsc", 0, 0, u32(1), u32s([1, t.sizes.length, 1])),
          full("stsz", 0, 0, u32(0), u32(t.sizes.length), u32s(t.sizes)),
          full("stco", 0, 0, u32(1), u32(offset)),
        ),
      ),
    ),
  );
}

function audioEntry(a: AudioInfo): Uint8Array {
  const head = [zeros(6), u16(1), zeros(8), u16(a.channels), u16(16), u32(0), u32(a.rate * 65536)];
  if (a.codec === "opus") {
    const d = a.description;
    // OpusHead: 8 letras, versão, canais, pré-pulo (2), taxa (4), ganho (2), mapa. No mp4 é big-endian
    const skip = d && d.length >= 12 ? d[10] | (d[11] << 8) : 312;
    return box("Opus", ...head, box("dOps", u8(0, a.channels), u16(skip), u32(a.rate), u16(0), u8(0)));
  }
  const rates = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000];
  const ri = Math.max(0, rates.indexOf(a.rate));
  const asc = a.description ?? u8((2 << 3) | (ri >> 1), ((ri & 1) << 7) | (a.channels << 3));
  const d = (tag: number, ...p: Uint8Array[]) => {
    const b = cat(p);
    return cat([u8(tag, b.length), b]);
  };
  return box("mp4a", ...head, full("esds", 0, 0, d(3, u16(1), u8(0), d(4, u8(0x40, 0x15), zeros(3), u32(128000), u32(128000), d(5, asc)), d(6, u8(2)))));
}

/** O .mp4 pronto. `video` tem que começar num quadro inteiro (key). null se não deu para montar. */
export function buildMp4(video: VideoSample[], audio: AudioSample[], info: AudioInfo | null, endAt: number): Uint8Array<ArrayBuffer> | null {
  if (!video.length || !video[0].key) return null;
  const units = video.map((s) => nals(s.data));
  const sps = units[0].find((n) => typeOf(n) === 7);
  const pps = units[0].find((n) => typeOf(n) === 8);
  if (!sps || !pps) return null;
  const { width, height } = sizeOf(sps);
  if (!(width > 0 && height > 0 && width <= 8192 && height <= 8192)) return null;

  // cada unidade ganha o tamanho na frente, no lugar do separador (9 = separador de quadro, não serve no mp4)
  const frames = units.map((list) => cat(list.filter((n) => typeOf(n) !== 9).flatMap((n) => [u32(n.length), n])));
  const t0 = video[0].t;
  const ends = [...video.slice(1).map((s) => s.t), Math.max(endAt, video[video.length - 1].t + 33)];
  let acc = 0;
  const durations = ends.map((e) => {
    // soma sempre a partir do começo, para o arredondamento não acumular
    const d = Math.max(1, Math.round(((e - t0) / 1000) * SCALE_V) - acc);
    acc += d;
    return d;
  });
  const avcC = box("avcC", u8(1, sps[1], sps[2], sps[3], 0xff, 0xe1), u16(sps.length), sps, u8(1), u16(pps.length), pps);
  const changes = units.some((list) => list.some((n) => typeOf(n) === 7 && (n.length !== sps.length || n.some((b, i) => b !== sps[i]))));
  // avc3: avisa que o tamanho da imagem pode mudar no meio (quem transmite baixa a resolução quando a internet aperta)
  const vEntry = box(changes ? "avc3" : "avc1", zeros(6), u16(1), zeros(16), u16(width), u16(height), u32(0x480000), u32(0x480000), u32(0), u16(1), zeros(32), u16(24), u16(0xffff), avcC);
  const tracks: TrackBox[] = [
    { id: 1, kind: "vide", scale: SCALE_V, durations, sizes: frames.map((f) => f.length), keys: video.flatMap((s, i) => (s.key ? [i + 1] : [])), entry: vEntry, width, height, delay: 0 },
  ];
  const sound = info ? audio.filter((a) => a.t >= t0 && a.t < endAt) : [];
  if (info && sound.length) {
    const step = info.codec === "aac" ? 1024 : Math.round(info.rate / 50);
    tracks.push({ id: 2, kind: "soun", scale: info.rate, durations: sound.map(() => step), sizes: sound.map((a) => a.data.length), entry: audioEntry(info), width: 0, height: 0, delay: Math.round(sound[0].t - t0) });
  }
  const vData = cat(frames);
  const aData = cat(tracks.length > 1 ? sound.map((s) => s.data) : []);
  const ftyp = box("ftyp", text("isom"), u32(512), text("isomiso2avc1mp41"));
  const ms = Math.round(acc / 90);
  const moov = (base: number) =>
    box(
      "moov",
      full("mvhd", 0, 0, u32(0), u32(0), u32(1000), u32(ms), u32(0x10000), u16(0x100), zeros(10), u32s([0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000]), zeros(24), u32(3)),
      ...tracks.map((t, i) => trak(t, base + (i ? vData.length : 0))),
    );
  const head = ftyp.length + moov(0).length + 8;
  return cat([ftyp, moov(head), u32(vData.length + aData.length + 8), text("mdat"), vData, aData]);
}
