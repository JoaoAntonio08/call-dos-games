import assert from "node:assert/strict";
import test from "node:test";
import { clock, left, refused, sent, SLOW } from "../lib/modo-lento.ts";

test("depois de mandar, espera o tempo do canal", () => {
  assert.equal(left("a", 30, 0), 0);
  sent("a", 30, 1_000);
  assert.equal(left("a", 30, 1_000), 30);
  assert.equal(left("a", 30, 30_500), 1);
  assert.equal(left("a", 30, 31_000), 0);
  assert.equal(left("b", 30, 1_000), 0, "cada canal tem o seu");
});

test("afrouxou ou desligou: a espera encolhe", () => {
  sent("c", 600, 0);
  assert.equal(left("c", 5, 0), 5);
  assert.equal(left("c", 0, 0), 0);
});

test("recusa do servidor acerta o relógio; outro erro não é com ele", () => {
  assert.equal(refused("d", "Modo lento: espere 12 s para mandar outra.", 0), true);
  assert.equal(left("d", 30, 0), 12);
  assert.equal(refused("d", "Mensagem vazia."), false);
});

test("tempos da lista e relógio", () => {
  assert.deepEqual(SLOW.map(([v]) => v), [0, 5, 10, 15, 30, 60, 120, 300, 600]);
  assert.equal(clock(9), "9 s");
  assert.equal(clock(75), "1:15");
});
