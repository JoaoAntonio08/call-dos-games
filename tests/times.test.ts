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
  // nunca mais times que pessoas: 3 pessoas pedindo 4 times viram 3 times de 1
  assert.deepEqual(splitTeams(people(3), 4).map((t) => t.members.length), [1, 1, 1]);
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

const ctx = (ids: string[], sender = ids[0]) => ({
  sender,
  senderName: `Nome de ${sender}`,
  present: new Map(ids.map((id) => [id, `Nome de ${id}`])),
});
const draw = (...teams: string[][]) => ({ id: "x", by: "Falso", at: 5, teams: teams.map((t) => ({ members: t.map((identity) => ({ identity, name: "Inventado" })) })) });

test("o que chega pela call é conferido", () => {
  const c = ctx(["a", "b", "c", "d"]);
  assert.equal(readTeams(null, c), null);
  assert.equal(readTeams({ id: "x", teams: [{ members: [] }] }, c), null);
  const ok = readTeams({ id: "x", by: "Ana", at: 5, teams: [{ name: "Hack", color: "red", members: [{ identity: "a", name: "A" }, { identity: "b" }] }, { members: [{ identity: "c" }, { identity: "d" }] }] }, c);
  assert.ok(ok);
  assert.equal(ok.teams[0].name, "Azul");
  assert.equal(ok.teams[0].color, "#5865f2");
  // nomes e autor vêm do que a tela sabe, não da mensagem
  assert.deepEqual(ok.teams[0].members, [{ identity: "a", name: "Nome de a" }, { identity: "b", name: "Nome de b" }]);
  assert.equal(ok.by, "Nome de a");
});

test("sorteio com gente repetida, de fora da call ou desequilibrado é recusado", () => {
  const c = ctx(["a", "b", "c", "d"]);
  assert.equal(readTeams(draw(["a", "b"], ["b", "c"]), c), null, "repetido");
  assert.equal(readTeams(draw(["a", "b"], ["c", "zz"]), c), null, "fora da call");
  assert.equal(readTeams(draw(["a", "b", "c"], []), c), null, "desequilibrado");
  assert.equal(readTeams(draw(["a"], []), c), null, "uma pessoa só");
  assert.equal(readTeams(draw(["a", 3 as unknown as string], ["c"]), c), null, "membro inválido");
  assert.equal(readTeams(draw(["a", "b"], ["c", "d"]), ctx(["a", "b", "c", "d"], "intruso")), null, "quem mandou não está na call");
  assert.ok(readTeams(draw(["a", "b"], ["c"]), ctx(["a", "b", "c"])), "3 pessoas em 2 times vale");
  assert.equal(readTeams(draw(["a", "b"], ["c"]), c), null, "faltou alguém da call (d)");
  assert.ok(readTeams(draw(["a", "b"], ["c"]), { ...c, recent: new Set(["d"]) }), "d acabou de entrar: pode ter chegado depois do sorteio");
  assert.equal(readTeams(draw(["a"], ["b"], ["c"], []), c), null, "time vazio");
  assert.equal(readTeams(draw(["b"], ["c"]), ctx(["a", "b", "c"])), null, "quem sorteou ficou de fora do próprio sorteio");
  assert.equal(readTeams({ ...draw(["a", "b"], ["c", "d"]), id: "<script>" }, c), null, "id estranho");
  // o que a própria tela sorteia sempre passa na conferência de quem recebe
  for (const [total, n] of [[2, 2], [3, 4], [5, 3], [8, 4]] as const) {
    const ids = people(total).map((p) => p.identity);
    const mine = splitTeams(people(total), n);
    const got = readTeams({ id: "abc123", at: 1, teams: mine }, ctx(ids));
    assert.ok(got, `${total}/${n}`);
  }
});
