import assert from "node:assert/strict";
import test from "node:test";

import { joinNames, serverEvents } from "../lib/eventos-servidor.ts";

const base = { id: "9", name: "Turma", created_at: "2025-12-26T20:00:00Z", theme_events: [], birthdays_on: true, anniversary_on: true, birthdays_today: [] };

test("nomes juntos do jeito que a gente fala", () => {
  assert.equal(joinNames(["Ana"]), "Ana");
  assert.equal(joinNames(["Ana", "Beto"]), "Ana e Beto");
  assert.equal(joinNames(["Ana", "Beto", "Caio"]), "Ana, Beto e Caio");
});

test("aniversariante do dia vira evento com a faixa de parabéns; desligado, some", () => {
  const s = { ...base, birthdays_today: [{ id: "1", display_name: "Ana" }] };
  const [ev] = serverEvents(s, "2026-06-01");
  assert.equal(ev.name, "Aniversário de Ana");
  assert.equal(ev.tagline, "Hoje é aniversário de Ana. Deseje parabéns!");
  assert.ok(ev.effects.includes("confete"));
  assert.equal(serverEvents({ ...s, birthdays_on: false }, "2026-06-01").length, 0);
});

test("aniversário do servidor só a partir do primeiro ano, no dia certo", () => {
  assert.equal(serverEvents(base, "2026-12-26")[0]?.name, "1 ano de Turma");
  assert.equal(serverEvents(base, "2025-12-26").length, 0);
  assert.equal(serverEvents(base, "2026-12-27").length, 0);
  assert.equal(serverEvents({ ...base, anniversary_on: false }, "2026-12-26").length, 0);
});

test("evento do dono entra com id do servidor", () => {
  const s = { ...base, theme_events: [{ id: "abc", name: "Noite", tagline: "", start: "2026-10-30", end: "2026-10-31", accent: "#f97316" as const, tint: "#7c3aed" as const, effects: ["nevoa"] }] };
  const ev = serverEvents(s, "2026-10-30").find((e) => e.name === "Noite");
  assert.equal(ev?.id, "srv:9:abc");
  assert.equal(ev?.scope, "server");
});

test("lista de aniversariantes de ontem não vale hoje", () => {
  const s = { ...base, birthdays_today: [{ id: "1", display_name: "Ana" }], birthdays_day: "2026-06-01" };
  assert.equal(serverEvents(s, "2026-06-01").length, 1);
  assert.equal(serverEvents(s, "2026-06-02").length, 0);
});

test("servidor criado à noite faz aniversário no dia de Brasília", () => {
  const s = { ...base, created_at: "2025-03-11T01:00:00Z" }; // 22h do dia 10 em Brasília
  assert.equal(serverEvents(s, "2026-03-10").length, 1);
  assert.equal(serverEvents(s, "2026-03-11").length, 0);
});
