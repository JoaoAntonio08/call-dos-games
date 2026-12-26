import assert from "node:assert/strict";
import test from "node:test";

import { EFFECTS, isLive, pickEvent } from "../lib/efeitos.ts";
import { appEventsFor, easter } from "../lib/eventos-app.ts";

const all = { app: true, servers: true, hidden: [] as string[] };
const at = (d: string) => Date.parse(`${d}T15:00:00Z`);
const on = (d: string) => pickEvent(appEventsFor(at(d)), all, d)?.name ?? null;

test("Páscoa e Carnaval caem nos dias certos", () => {
  assert.equal(easter(2027).toISOString().slice(0, 10), "2027-03-28");
  assert.equal(easter(2028).toISOString().slice(0, 10), "2028-04-16");
  assert.equal(on("2027-02-09"), "Carnaval da turma"); // terça de Carnaval de 2027
  assert.equal(on("2027-02-20"), null);
});

test("cada data mostra o evento dela e os dias comuns ficam como sempre", () => {
  assert.equal(on("2026-12-16"), "Era do Trono de Ferro");
  assert.equal(on("2026-12-24"), "Natal da turma");
  assert.equal(on("2026-12-31"), "Virada para 2027");
  assert.equal(on("2027-01-01"), "Virada para 2027");
  assert.equal(on("2027-04-01"), "Dia da mentira");
  assert.equal(on("2027-06-12"), "Semana dos namorados");
  assert.equal(on("2027-10-31"), "Noite do medo");
  assert.equal(on("2027-03-15"), null);
  assert.equal(on("2027-09-10"), null);
});

test("todo evento do app é válido: id único, datas em ordem, só efeitos que existem e cores hex", () => {
  const list = appEventsFor(at("2027-06-01"));
  assert.equal(new Set(list.map((e) => e.id)).size, list.length);
  for (const e of list) {
    assert.ok(e.start <= e.end, e.id);
    assert.ok(e.effects.every((x) => x in EFFECTS), e.id);
    assert.ok(/^#[0-9a-f]{6}$/.test(e.colors.accent) && /^#[0-9a-f]{6}$/.test(e.colors.tint), e.id);
    assert.ok(isLive(e, e.start) && isLive(e, e.end), e.id);
  }
});
