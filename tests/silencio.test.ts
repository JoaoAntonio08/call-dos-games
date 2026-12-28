import assert from "node:assert/strict";
import test from "node:test";
import { cleanUntil, mutedAt, nextExpiry, pruneMutes, untilOf, untilText, withMute, withoutMute, type Mutes } from "../lib/silencio.ts";

const NONE: Mutes = { servers: [], channels: [], until: {} };
const at = (h: number, m = 0) => new Date(2026, 11, 28, h, m).getTime();

test("quanto dura cada escolha", () => {
  assert.equal(untilOf("1h", at(10)), at(11));
  assert.equal(untilOf("8h", at(10)), at(18));
  assert.equal(untilOf("sempre", at(10)), null);
  assert.equal(untilOf("amanha", at(22)), new Date(2026, 11, 29, 8).getTime());
  // de madrugada, "amanhã" é quando a pessoa acordar
  assert.equal(untilOf("amanha", at(2)), at(8));
  // virada de mês e de ano
  assert.equal(untilOf("amanha", new Date(2026, 11, 31, 20).getTime()), new Date(2027, 0, 1, 8).getTime());
});

test("silêncio com hora acaba; sem hora fica", () => {
  let s = withMute(NONE, "channels", "10", at(11));
  s = withMute(s, "servers", "1", null);
  assert.ok(mutedAt(s, "2", "10", at(10)));
  assert.ok(!mutedAt(s, "2", "10", at(11)));
  assert.ok(mutedAt(s, "1", "99", at(23)));
  assert.equal(nextExpiry(s), at(11));
  assert.equal(pruneMutes(s, at(10)), null);
  assert.deepEqual(pruneMutes(s, at(12)), { servers: ["1"], channels: [], until: {} });
});

test("mudar o tempo troca, não duplica; tirar limpa a hora", () => {
  let s = withMute(NONE, "channels", "10", at(11));
  s = withMute(s, "channels", "10", at(18));
  assert.deepEqual(s, { servers: [], channels: ["10"], until: { "10": at(18) } });
  s = withMute(s, "channels", "10", null);
  assert.deepEqual(s, { servers: [], channels: ["10"], until: {} });
  assert.deepEqual(withoutMute(withMute(s, "channels", "10", at(11)), "channels", "10"), NONE);
});

test("texto e leitura do que estava guardado", () => {
  assert.equal(untilText(undefined, at(10)), "");
  assert.equal(untilText(at(18, 5), at(10)), "até 18:05");
  assert.equal(untilText(untilOf("amanha", at(22))!, at(22)), "até amanhã, 08:00");
  assert.deepEqual(cleanUntil({ a: 5, b: "x", c: -1, d: NaN }), { a: 5 });
  assert.deepEqual(cleanUntil("lixo"), {});
});
