import assert from "node:assert/strict";
import test from "node:test";

import { isLive, liveEffects, pickEvent, todayBR, type ThemedEvent } from "../lib/efeitos.ts";

const ev = (id: string, scope: "app" | "server", start: string, end: string, effects: ThemedEvent["effects"] = ["cores", "po", "neve"]): ThemedEvent => ({
  id,
  scope,
  name: id,
  start,
  end,
  colors: { accent: "#7a9b3a", tint: "#c9b26b" },
  effects,
});
const all = { app: true, servers: true, hidden: [] as string[] };

test("evento vale do primeiro ao último dia, inclusive a virada do ano", () => {
  assert.ok(isLive(ev("a", "app", "2026-12-20", "2026-12-26"), "2026-12-26"));
  assert.ok(!isLive(ev("a", "app", "2026-12-20", "2026-12-26"), "2026-12-27"));
  const virada = ev("v", "app", "2026-12-31", "2027-01-01");
  assert.ok(isLive({ ...virada, start: "12-31", end: "01-01" }, "12-31"));
  assert.ok(isLive({ ...virada, start: "12-31", end: "01-01" }, "01-01"));
  assert.ok(!isLive({ ...virada, start: "12-31", end: "01-01" }, "06-15"));
});

test("data de hoje é a de Brasília", () => {
  // 02:00 UTC do dia 27 ainda é dia 26 em Brasília
  assert.equal(todayBR(Date.parse("2026-12-27T02:00:00Z")), "2026-12-26");
  assert.equal(todayBR(Date.parse("2026-12-27T04:00:00Z")), "2026-12-27");
});

test("quem desligou não vê; o do servidor vem na frente do do app", () => {
  const list = [ev("app:natal", "app", "2026-12-20", "2026-12-26"), ev("srv:1:niver", "server", "2026-12-26", "2026-12-26")];
  assert.equal(pickEvent(list, all, "2026-12-26")?.id, "srv:1:niver");
  assert.equal(pickEvent(list, { ...all, servers: false }, "2026-12-26")?.id, "app:natal");
  assert.equal(pickEvent(list, { ...all, servers: false, app: false }, "2026-12-26"), null);
  assert.equal(pickEvent(list, { ...all, hidden: ["srv:1:niver"] }, "2026-12-26")?.id, "app:natal");
  assert.equal(pickEvent(list, all, "2027-02-01"), null);
});

test("modo só cores tira tudo que se mexe", () => {
  const e = ev("x", "app", "2026-01-01", "2026-12-31", ["cores", "faixa", "po", "neve", "faiscas"]);
  assert.deepEqual([...liveEffects(e, true)].sort(), ["cores", "faixa"]);
  assert.equal(liveEffects(e, false).size, 5);
  assert.equal(liveEffects(null, false).size, 0);
});
