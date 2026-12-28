import assert from "node:assert/strict";
import test from "node:test";
import { oneAtATime, refreshSub, turnOnSub } from "../lib/push-conta.ts";

function fake(name: string) {
  const s = { name, dead: false, unsubscribe: async () => (s.dead = true) };
  return s;
}

test("abrir o app só atualiza a inscrição da própria conta", async () => {
  const mine = fake("minha");
  assert.equal(await refreshSub(mine, async (_, optIn) => (assert.equal(optIn, false), true)), true);
  assert.equal(mine.dead, false);
  assert.equal(await refreshSub(null, async () => assert.fail("nada para mandar")), false);
});

test("inscrição de outra conta é desfeita, sem consentir por ela", async () => {
  const other = fake("outra");
  assert.equal(await refreshSub(other, async () => false), false);
  assert.equal(other.dead, true);
});

test("servidor fora do ar não desliga ninguém", async () => {
  const mine = fake("minha");
  await assert.rejects(refreshSub(mine, async () => { throw new Error("sem conexão"); }));
  assert.equal(mine.dead, false);
});

test("ligar troca o endereço antigo por um novo e autoriza só o novo", async () => {
  const old = fake("antiga"), fresh = fake("nova"), sent: [string, boolean][] = [];
  await turnOnSub(old, async () => fresh, async (s, optIn) => { sent.push([s.name, optIn]); return optIn; });
  assert.deepEqual(sent, [["antiga", false], ["nova", true]]);
  assert.deepEqual([old.dead, fresh.dead], [true, false]);
});

test("falhou ao autorizar: não deixa inscrição solta", async () => {
  const fresh = fake("nova");
  await assert.rejects(turnOnSub(null, async () => fresh, async () => { throw new Error("503"); }));
  assert.equal(fresh.dead, true);
});

test("uma operação por vez, e um erro não trava a fila", async () => {
  const log: string[] = [];
  const a = oneAtATime(async () => { log.push("a1"); await new Promise((ok) => setTimeout(ok, 10)); log.push("a2"); throw new Error("x"); });
  const b = oneAtATime(async () => { log.push("b"); return 1; });
  await assert.rejects(a);
  assert.equal(await b, 1);
  assert.deepEqual(log, ["a1", "a2", "b"]);
});
