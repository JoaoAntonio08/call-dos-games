import assert from "node:assert/strict";
import test from "node:test";
import { boundsOf, buildPoints, edgeDistance, hasCutout, headOf, removeBackground, roundCut, STRIDE, winnerOf, type Pixels } from "../lib/mascote-pontos.ts";

/** Bola laranja no meio, com fundo liso azul (ou transparente). */
function ball(bg: [number, number, number, number], w = 60, h = 60, r = 20): Pixels {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) data.set(Math.hypot(x - w / 2, y - h / 2) < r ? [240, 140, 30, 255] : bg, (y * w + x) * 4);
  return { data, width: w, height: h };
}

test("pontos: quantidade certa, dentro do desenho, com a cor dele e o meio mais alto que a beirada", () => {
  const p = buildPoints(ball([0, 0, 0, 0]), 2000);
  assert.equal(p.length, 2000 * STRIDE);
  let mid = 0;
  let rim = 1;
  for (let i = 0; i < p.length; i += STRIDE) {
    const d = Math.hypot(p[i], p[i + 1]);
    assert.ok(d < 0.72, "ponto fora da bola");
    assert.ok(Math.abs(p[i + 3] - 240 / 255) < 0.01);
    if (d < 0.1) mid = Math.max(mid, p[i + 2]);
    if (d > 0.62) rim = Math.min(rim, p[i + 2]);
  }
  assert.ok(mid > 0.3 && rim < 0.15, `meio ${mid}, beirada ${rim}`);
  assert.ok(p.every(Number.isFinite));
  assert.deepEqual(buildPoints(ball([0, 0, 0, 0]), 2000), p, "a mesma imagem dá sempre os mesmos pontos");
});

test("pontos: poucos pixels ainda enchem a quantidade; imagem vazia não quebra", () => {
  assert.equal(buildPoints(ball([0, 0, 0, 0], 8, 8, 2), 500).length, 500 * STRIDE);
  assert.equal(buildPoints(ball([0, 0, 0, 0], 8, 8, 0), 500).length, 0);
  assert.ok(headOf(new Float32Array(0)).w > 0);
});

test("fiapo solto não vira ponto; detalhe que destoa fica na frente", () => {
  const px = ball([0, 0, 0, 0]);
  for (let x = 50; x < 60; x++) px.data.set([255, 255, 255, 255], (30 * 60 + x) * 4);
  for (let y = 28; y < 33; y++) for (let x = 28; x < 33; x++) px.data.set([0, 0, 0, 255], (y * 60 + x) * 4);
  const p = buildPoints(px, 4000);
  let eye = 0;
  let around = 0;
  for (let i = 0; i < p.length; i += STRIDE) {
    const d = Math.hypot(p[i], p[i + 1]);
    assert.ok(d < 0.82, "ponto no fiapo");
    if (p[i + 3] === 0) eye = Math.max(eye, p[i + 2]);
    else if (d < 0.2) around = Math.max(around, p[i + 2]);
  }
  assert.ok(eye > around, `${eye} ${around}`);
});

test("distância até a borda conta a beirada da imagem como borda", () => {
  const d = edgeDistance(new Uint8Array(25).fill(1), 5, 5);
  assert.equal(d[0], 1);
  assert.equal(d[12], 3);
});

test("chapéu senta no topo e no centro da cabeça", () => {
  const h = headOf(buildPoints(ball([0, 0, 0, 0]), 3000));
  assert.ok(Math.abs(h.x) < 0.06 && h.y > 0.55 && h.y < 0.7, JSON.stringify(h));
});

test("tirar o fundo liso deixa só o desenho; recorte pronto é reconhecido", () => {
  const photo = ball([40, 80, 200, 255]);
  assert.equal(hasCutout(photo), false);
  const cut = removeBackground(photo, 20);
  assert.equal(hasCutout(cut), true);
  assert.equal(cut.data[3], 0);
  assert.equal(cut.data[(30 * 60 + 30) * 4 + 3], 255);
  assert.equal(photo.data[3], 255, "a original não muda");
  const b = boundsOf(cut)!;
  assert.ok(b.w >= 38 && b.w <= 41 && b.x >= 10);
});

test("recorte que apaga tudo é avisado", () => {
  assert.equal(boundsOf(removeBackground(ball([240, 140, 30, 255]), 50)), null);
  assert.equal(roundCut(ball([1, 2, 3, 255])).data[3], 0);
});

test("vencedor: só quando dá para ter certeza", () => {
  const g = { phase: "end", players: ["1", "2"], score: { "1": 5, "2": 3 } };
  assert.equal(winnerOf({ ...g, kind: "stop" }), "1");
  assert.equal(winnerOf({ ...g, kind: "stop", score: { "1": 5, "2": 5 } }), null);
  assert.equal(winnerOf({ ...g, kind: "stop", score: { "1": 0 } }), null);
  assert.equal(winnerOf({ ...g, kind: "poker", winner: "2" }), "2");
  assert.equal(winnerOf({ ...g, kind: "impostor", winner: "turma" }), null);
  assert.equal(winnerOf({ ...g, kind: "forca" }), null, "placar da forca acumula entre rodadas");
});
