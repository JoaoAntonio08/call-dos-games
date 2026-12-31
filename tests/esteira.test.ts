import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { at, FRAMES, frameOf, H, layout, toFront, W } from "../lib/esteira.ts";

test("a volta fecha e os pratos ficam dentro do quadro", () => {
  assert.deepEqual(at(0), at(1));
  assert.deepEqual(at(-0.25), at(0.75));
  for (let u = 0; u < 1; u += 0.01) {
    const p = at(u);
    assert.ok(p.x > 0 && p.x < W && p.y > 0 && p.y < H && p.k > 0.3 && p.k < 1.5);
  }
  assert.ok(at(0).y > at(0.5).y, "o começo da volta é na frente");
});

test("quadro da esteira sempre existe, também girando ao contrário", () => {
  for (const t of [0, 0.3, 7.77, -0.4, -3.001]) assert.ok(frameOf(t) >= 0 && frameOf(t) < FRAMES);
});

test("vai pelo caminho mais curto e a frente é a frente", () => {
  assert.equal(toFront(0, 0, 8), 0);
  assert.equal(toFront(0, 1, 8), 0.125);
  assert.equal(toFront(0, 7, 8), -0.125);
  assert.ok(layout(12).size < layout(8).size && layout(3).slots === 8);
});

test("todo jogo tem prato", () => {
  for (const g of ["impostor", "forca", "quina", "musica", "mundo", "telepatia", "sempiedade", "stop", "truco", "poker", "rabisco", "soquenao"]) assert.ok(existsSync(`public/esteira/${g}.webp`), g);
});
