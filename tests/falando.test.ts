import assert from "node:assert/strict";
import test from "node:test";

import { samePeers, setFalando, useFalando } from "../lib/falando.ts";

test("falar não troca a lista de pessoas: só o conjunto de quem fala muda, e só quando muda mesmo", () => {
  let avisos = 0;
  const off = useFalando.subscribe(() => avisos++);
  setFalando(new Set(["a"]));
  setFalando(new Set(["a"]));
  setFalando(new Set(["a", "b"]));
  setFalando(new Set());
  off();
  assert.equal(avisos, 3);
});

test("duas fotos iguais da call contam como iguais; trilha, microfone ou metadado novo contam como mudança", () => {
  const tela = {};
  const p = () => ({ identity: "1", micOn: true, screen: tela, meta: { avatar: "x" }, net: { q: "boa" } });
  assert.ok(samePeers([p()], [p()]));
  assert.ok(!samePeers([p()], []));
  assert.ok(!samePeers([p()], [{ ...p(), micOn: false }]));
  assert.ok(!samePeers([p()], [{ ...p(), screen: {} }]));
  assert.ok(!samePeers([p()], [{ ...p(), meta: { avatar: "y" } }]));
  assert.ok(!samePeers([p()], [{ ...p(), net: { q: "ruim" } }]));
});
