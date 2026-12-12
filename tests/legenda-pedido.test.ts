import assert from "node:assert/strict";
import test from "node:test";

import { WANT_TTL, captionWanted } from "../lib/legenda-pedido.ts";

test("sem pedido não liga a transcrição, nem com o relógio ainda em zero", () => {
  assert.equal(captionWanted(0, null), false, "estado inicial: ninguém pediu");
  assert.equal(captionWanted(Date.now(), null), false, "relógio andou, mas ninguém pediu");
  assert.equal(captionWanted(0, 0), false, "zero não é um pedido");
});

test("pedido vigente liga e expira", () => {
  const t = 1_000_000;
  assert.equal(captionWanted(t, t), true);
  assert.equal(captionWanted(t + WANT_TTL - 1, t), true);
  assert.equal(captionWanted(t + WANT_TTL, t), false, "venceu");
  assert.equal(captionWanted(0, t), false, "relógio ainda parado: não decide");
});
