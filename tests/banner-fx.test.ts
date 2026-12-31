import assert from "node:assert/strict";
import test from "node:test";
import { cellsOf, coverCrop } from "../lib/banner-fx.ts";

const px = (...c: number[][]) => c.flatMap((x) => [...x, 255]);

test("claro vira ponto grande, preto não vira nada", () => {
  const out = cellsOf(px([255, 255, 255], [90, 90, 90], [0, 0, 0]), 3, 1, { style: "pontos", tint: "", pulse: false });
  assert.deepEqual(out.map((c) => c.x), [0, 1]);
  assert.ok(out[0].light > out[1].light);
  assert.equal(out[0].char, "@");
});

test("tinta pinta tudo de uma cor só; cor estragada volta para as da imagem", () => {
  const red = px([200, 10, 10]);
  assert.match(cellsOf(red, 1, 1, { style: "pontos", tint: "#00ff00", pulse: false })[0].color, /^rgb\(0,\d+,0\)$/);
  assert.match(cellsOf(red, 1, 1, { style: "pontos", tint: "red;}", pulse: false })[0].color, /^rgb\(\d+,\d+,\d+\)$/);
});

test("sem pulso é sempre igual; com pulso muda com o tempo", () => {
  const d = px([120, 120, 120]);
  const at = (pulse: boolean, t: number) => cellsOf(d, 1, 1, { style: "pontos", tint: "", pulse }, t)[0].light;
  assert.equal(at(false, 0), at(false, 1));
  assert.notEqual(at(true, 0), at(true, 1));
});

test("o recorte cabe na caixa sem esticar", () => {
  const c = coverCrop(1600, 900, 320, 100);
  assert.equal(c.sw, 1600);
  assert.ok(Math.abs(c.sw / c.sh - 3.2) < 1e-9 && c.sy > 0 && c.sy + c.sh <= 900);
});
