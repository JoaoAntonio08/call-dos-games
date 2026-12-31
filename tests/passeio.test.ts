import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import test from "node:test";
import { FILES, LAST, loadOrder, lookAt, nearestLoaded, roomAt, shows, STOPS } from "../lib/passeio.ts";

test("os quadros existem nos dois tamanhos", () => {
  assert.equal(FILES, LAST / 2 + 1);
  for (const d of ["g", "p"]) assert.equal(readdirSync(`public/casa/${d}`).length, FILES);
});

test("baixa cada quadro uma vez, do rascunho ao detalhe", () => {
  const o = loadOrder();
  assert.equal(new Set(o).size, FILES);
  assert.equal(o.length, FILES);
  assert.deepEqual(o.slice(0, 3), [0, 16, 32]);
});

test("enquanto falta quadro, vale o mais perto", () => {
  const got = new Set([0, 16]);
  assert.equal(nearestLoaded(5, (i) => got.has(i)), 0);
  assert.equal(nearestLoaded(12, (i) => got.has(i)), 16);
  assert.equal(nearestLoaded(5, () => false), -1);
});

test("um texto por vez, e cada cômodo tem o seu", () => {
  for (let f = 0; f <= LAST; f++) assert.ok(STOPS.filter((s) => shows(s, f) > 0).length <= 1, `quadro ${f}`);
  STOPS.forEach((s, i) => assert.equal(roomAt(Math.min(LAST, Math.max(0, (s.from + Math.min(s.to, LAST)) / 2))), i));
  assert.equal(shows(STOPS[0], 0), 1);
  assert.equal(shows(STOPS[5], LAST), 1);
  for (let f = 0; f <= LAST; f += 5) assert.ok(lookAt(f) >= 0 && lookAt(f) <= 1);
});
