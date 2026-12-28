import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { liveDates } from "../lib/efeitos.ts";
import { appEventsFor, dateInfo } from "../lib/eventos-app.ts";
import { swapNames } from "../lib/trote.ts";

test("nomes trocados: cada nome sai uma vez, ninguém fica com o próprio e a troca é estável", () => {
  for (const n of [2, 3, 7, 50]) {
    const ids = Array.from({ length: n }, (_, i) => String(1000 + i));
    const m = swapNames(ids, "eu|srv|2027");
    assert.deepEqual([...m.keys()].sort(), ids);
    assert.deepEqual([...m.values()].sort(), ids);
    for (const [a, b] of m) assert.notEqual(a, b);
    assert.deepEqual(swapNames([...ids].reverse(), "eu|srv|2027").get("1000"), m.get("1000"));
  }
  assert.equal(swapNames(["1"], "x").size, 0);
  assert.equal(swapNames(["1", "1"], "x").size, 0);
});

test("as brincadeiras só valem na data e para quem não desligou os eventos", () => {
  const evs = appEventsFor(Date.parse("2027-06-01T15:00:00Z"));
  const on = { app: true, hidden: [] as string[] };
  assert.deepEqual(liveDates(evs, on, "2027-04-01"), ["mentira"]);
  assert.deepEqual(liveDates(evs, on, "2027-04-02"), []);
  assert.deepEqual(liveDates(evs, on, "2027-12-25"), ["natal"]);
  assert.deepEqual(liveDates(evs, { app: false, hidden: [] }, "2027-12-25"), []);
  assert.deepEqual(liveDates(evs, { app: true, hidden: ["app:natal-2027"] }, "2027-12-25"), []);
  // evento de servidor com id parecido não liga a brincadeira
  assert.deepEqual(liveDates([{ ...evs[0], id: "app:mentira-2027", scope: "server", start: "2027-05-05", end: "2027-05-05" }], on, "2027-05-05"), []);
});

test("nome e ícone do selo de cada data", () => {
  assert.deepEqual(dateInfo("virada", 2026), { name: "Virada para 2027", icon: "🎆" });
  assert.equal(dateInfo("nada", 2026), null);
});

test("menu da pessoa, membros e moderação nunca usam o nome trocado", () => {
  for (const f of ["user-menu", "members", "moderacao", "profile", "modals"]) {
    const src = readFileSync(new URL(`../components/app/${f}.tsx`, import.meta.url), "utf8");
    assert.ok(!src.includes("useShownName") && !src.includes("swapNames"), f);
  }
});
