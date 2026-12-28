import assert from "node:assert/strict";
import test from "node:test";

import { hidingSpot, huntOf, HUNTS, PLACES } from "../lib/cacadas.ts";
import { isLive } from "../lib/efeitos.ts";
import { appEventsFor } from "../lib/eventos-app.ts";

test("toda caçada tem a data dela no calendário, e as duas datas sem piada ficam de fora", () => {
  const evs = appEventsFor(Date.parse("2027-06-01T15:00:00Z"));
  assert.deepEqual(new Set(evs.map(huntOf).filter(Boolean)), new Set(Object.keys(HUNTS)));
  assert.equal(huntOf({ id: "app:mulher-2027" }), null);
  assert.equal(huntOf({ id: "app:consciencia-negra-2027" }), null);
  assert.equal(huntOf({ id: "app:trono-de-ferro-2026" }), null);
  const live = (d: string) => evs.filter((e) => isLive(e, d)).map(huntOf);
  assert.deepEqual(live("2027-03-28"), ["pascoa"]);
  assert.deepEqual(live("2027-05-09"), ["maes"]);
  assert.deepEqual(live("2027-01-01"), ["virada"]);
});

test("o esconderijo é fixo para a pessoa, varia entre pessoas e não usa servidor de quem não tem", () => {
  const seen = new Map<string, number>();
  for (let i = 0; i < 1000; i++) {
    const s = hidingSpot(String(700000000000 + i), "app:pascoa-2027", true);
    assert.deepEqual(s, hidingSpot(String(700000000000 + i), "app:pascoa-2027", true));
    assert.ok(s.at >= 8 && s.at <= 78);
    seen.set(s.place, (seen.get(s.place) ?? 0) + 1);
    assert.notEqual(hidingSpot(String(i), "app:pascoa-2027", false).place, "canais");
  }
  assert.equal(seen.size, PLACES.length);
  for (const n of seen.values()) assert.ok(n > 120, `mal espalhado: ${n}`);
});
