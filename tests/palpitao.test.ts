import assert from "node:assert/strict";
import test from "node:test";
import { awardsSeason, closesIn, wouldReturn, type Palpite } from "../lib/palpitao.ts";

const p = (fichas: number[], me: Palpite["me"] = null) => ({ options: fichas.map((n, i) => ({ text: String(i), fichas: n, count: n ? 1 : 0, people: [] })), me }) as unknown as Palpite;

test("mostra o que voltaria, igual ao servidor", () => {
  assert.equal(wouldReturn(p([300, 100]), 1, 100), 250);
  assert.equal(wouldReturn(p([0, 0]), 0, 100), 110, "todo mundo na mesma: a casa garante 10%");
  assert.equal(wouldReturn(p([300, 100]), 1, 0), 0);
});

test("trocar de palpite não conta as próprias fichas duas vezes", () => {
  assert.equal(wouldReturn(p([200, 100], { option: 0, fichas: 100, back: 0 }), 1, 100), 150);
});

test("prazo em palavras", () => {
  const at = (m: number) => new Date(m * 60_000).toISOString();
  assert.equal(closesIn(at(5), 0), "fecha em 5 min");
  assert.equal(closesIn(at(180), 0), "fecha em 3 h");
  assert.equal(closesIn(at(4 * 1440), 0), "fecha em 4 dias");
  assert.equal(closesIn(at(0), 0), "fechado");
});

test("a premiação aparece no mês dela", () => {
  assert.deepEqual(awardsSeason(Date.parse("2027-11-25T15:00:00Z")), { year: 2027, pack: "premiacao:2027", night: "2027-12-09" });
  assert.equal(awardsSeason(Date.parse("2027-12-10T15:00:00Z")), null);
  assert.equal(awardsSeason(Date.parse("2027-06-01T15:00:00Z")), null);
});
