import assert from "node:assert/strict";
import test from "node:test";
import { buildMp4, nals, sizeOf, timesOf } from "../lib/clipe-mp4.ts";

// SPS de verdade, tirado de um vídeo 1920x1080 (High) feito com x264
const SPS = Uint8Array.from("67640028acb200f0044fcb8088000003000800000301e078c19240".match(/../g)!.map((h) => parseInt(h, 16)));
const PPS = Uint8Array.from([0x68, 0xeb, 0xe3, 0xcb, 0x22, 0xc0]);
const IDR = Uint8Array.from([0x65, 1, 2, 3, 4]);
const P = Uint8Array.from([0x41, 9, 8, 7]);
const annexb = (...n: Uint8Array[]) => Uint8Array.from(n.flatMap((x, i) => [...(i % 2 ? [0, 0, 1] : [0, 0, 0, 1]), ...x]));
const find = (d: Uint8Array, s: string) => Buffer.from(d).indexOf(s);

test("separa as unidades com separador de 3 e de 4 bytes", () => {
  assert.deepEqual(nals(annexb(SPS, PPS, IDR)).map((n) => [...n]), [[...SPS], [...PPS], [...IDR]]);
  assert.deepEqual(nals(annexb(P, SPS)).map((n) => n.length), [P.length, SPS.length]);
  assert.deepEqual(nals(new Uint8Array(3)), []);
});

test("lê o tamanho da imagem do cabeçalho", () => {
  assert.deepEqual(sizeOf(SPS), { width: 1920, height: 1080 });
});

test("o relógio do vídeo tira o tremor da rede e aguenta a volta do contador", () => {
  const r0 = 2 ** 32 - 3000;
  const list = [0, 1, 2, 3].map((i) => ({ at: 1000 + i * 33 + [5, 20, 0, 9][i], rtp: (r0 + i * 2970) % 2 ** 32 }));
  const t = timesOf(list);
  assert.deepEqual(t.map((x) => Math.round(x - t[0])), [0, 33, 66, 99]);
  assert.equal(Math.round(t[2]), 1066);
});

test("se o relógio do vídeo pula, vale a chegada, sempre para a frente", () => {
  const t = timesOf([
    { at: 0, rtp: 0 },
    { at: 33, rtp: 2970 },
    { at: 66, rtp: 900_000_000 },
    { at: 99, rtp: 900_002_970 },
    { at: 99, rtp: null },
  ]);
  assert.deepEqual(t.map(Math.round), [0, 33, 66, 99, 100]);
});

test("monta o mp4 com os quadros no lugar certo", () => {
  const audio = [0, 21, 42].map((t) => ({ data: Uint8Array.from([0xaa, t]), t: 1010 + t }));
  const out = buildMp4(
    [
      { data: annexb(SPS, PPS, IDR), key: true, t: 1000 },
      { data: annexb(P), key: false, t: 1033 },
    ],
    audio,
    { codec: "aac", rate: 48000, channels: 2 },
    1066,
  )!;
  const v = new DataView(out.buffer);
  assert.equal(find(out, "ftyp"), 4);
  const offs = [...Buffer.from(out).toString("latin1").matchAll(/stco/g)].map((m) => v.getUint32(m.index + 12));
  assert.equal(offs.length, 2);
  assert.equal(v.getUint32(offs[0]), SPS.length); // tamanho na frente da 1ª unidade
  assert.deepEqual([...out.subarray(offs[1], offs[1] + 2)], [0xaa, 0]);
  // as caixas fecham exatamente no fim do arquivo
  let at = 0;
  while (at < out.length) at += v.getUint32(at);
  assert.equal(at, out.length);
});

test("sem quadro inteiro no começo não tem clipe", () => {
  assert.equal(buildMp4([{ data: annexb(P), key: false, t: 0 }], [], null, 33), null);
  assert.equal(buildMp4([{ data: annexb(IDR), key: true, t: 0 }], [], null, 33), null);
  assert.equal(buildMp4([], [], null, 0), null);
});
