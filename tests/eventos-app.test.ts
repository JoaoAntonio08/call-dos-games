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

test("do Natal ao Ano-Novo não sobra dia sem tema, em qualquer ano", () => {
  for (const y of [2026, 2027, 2031, 2040]) {
    for (let d = 20; d <= 26; d++) assert.equal(on(`${y}-12-${d}`), "Natal da turma");
    for (let d = 27; d <= 31; d++) assert.equal(on(`${y}-12-${d}`), `Virada para ${y + 1}`);
    assert.equal(on(`${y + 1}-01-01`), `Virada para ${y + 1}`);
    assert.equal(on(`${y + 1}-01-02`), null);
  }
});

test("feriados fixos e os que mudam de dia caem certo, sem depender do ano", () => {
  assert.equal(on("2027-03-28"), "Páscoa da turma");
  assert.equal(on("2027-05-09"), "Dia das Mães"); // 2º domingo de maio de 2027
  assert.equal(on("2027-08-08"), "Dia dos Pais"); // 2º domingo de agosto de 2027
  assert.equal(on("2033-05-08"), "Dia das Mães"); // 1º de maio de 2033 é domingo
  assert.equal(on("2027-04-21"), "Tiradentes");
  assert.equal(on("2027-06-24"), "Arraiá da turma");
  assert.equal(on("2027-09-07"), "Independência do Brasil");
  assert.equal(on("2027-10-12"), "Dia das Crianças");
  assert.equal(on("2027-11-20"), "Dia da Consciência Negra");
});

test("duas datas no mesmo dia: ganha a mais curta", () => {
  // 1º de abril de 2029 é domingo de Páscoa
  assert.equal(on("2029-04-01"), "Dia da mentira");
  assert.equal(on("2029-03-31"), "Páscoa da turma");
});

test("texto branco dá para ler nos botões de todo tema", () => {
  const lum = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  for (const e of appEventsFor(at("2027-06-01"))) assert.ok(1.05 / (lum(e.colors.accent) + 0.05) >= 4.5, `${e.name} ${e.colors.accent}`);
});
