import assert from "node:assert/strict";
import test from "node:test";

import { readTeams, splitTeams } from "../lib/times.ts";

const people = (n: number) => Array.from({ length: n }, (_, i) => ({ identity: `u${i}`, name: `Pessoa ${i}` }));

test("times ficam equilibrados e ninguém some nem repete", () => {
  for (const [total, n] of [[7, 2], [7, 3], [10, 4], [3, 2], [1, 2]] as const) {
    const teams = splitTeams(people(total), n);
    assert.equal(teams.length, n);
    const sizes = teams.map((t) => t.members.length);
    assert.ok(Math.max(...sizes) - Math.min(...sizes) <= 1, `${total}/${n}: ${sizes}`);
    const ids = teams.flatMap((t) => t.members.map((m) => m.identity)).sort();
    assert.deepEqual(ids, people(total).map((p) => p.identity).sort());
  }
});

test("quantidade de times fica entre 2 e 4 e a mesma pessoa duas vezes conta uma", () => {
  assert.equal(splitTeams(people(5), 9).length, 4);
  assert.equal(splitTeams(people(5), 0).length, 2);
  const dup = [...people(3), { identity: "u0", name: "De novo" }];
  assert.equal(splitTeams(dup, 2).flatMap((t) => t.members).length, 3);
});

test("o sorteio usa o acaso que recebe", () => {
  let s = 1;
  const rng = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
  const a = splitTeams(people(8), 2, rng);
  s = 1;
  const b = splitTeams(people(8), 2, rng);
  assert.deepEqual(a, b);
});

test("o que chega pela call é conferido", () => {
  assert.equal(readTeams(null), null);
  assert.equal(readTeams({ id: "x", teams: [{ members: [] }] }), null);
  const ok = readTeams({ id: "x", by: "Ana", at: 5, teams: [{ name: "Hack", color: "red", members: [{ identity: "a", name: "A" }, 3] }, { members: [] }] });
  assert.ok(ok);
  assert.equal(ok.teams[0].name, "Azul");
  assert.equal(ok.teams[0].color, "#5865f2");
  assert.deepEqual(ok.teams[0].members, [{ identity: "a", name: "A" }]);
});
