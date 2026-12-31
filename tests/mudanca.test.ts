import assert from "node:assert/strict";
import test from "node:test";
import { firstPick, invitation, modeFor, type Chan } from "../lib/mudanca.ts";

const c = (id: string, name: string, type: "text" | "voice" = "text", priv = false): Chan => ({ id, name, type, private: priv });

test("marca os públicos, sem repetir nome do mesmo tipo", () => {
  assert.deepEqual(firstPick([c("1", "geral"), c("2", "Geral "), c("3", "geral", "voice"), c("4", "staff", "text", true)]), ["1", "3"]);
});
test("só troca os canais iniciais quando vem texto e voz", () => {
  const all = [c("1", "geral"), c("2", "Sala", "voice")];
  assert.equal(modeFor(all, ["1", "2"]), "replace");
  assert.equal(modeFor(all, ["1"]), "add");
});
test("recado com e sem noite marcada", () => {
  const t = invitation("Casa", "https://x/convite/abc", new Date(2027, 0, 8, 21, 0));
  assert.match(t, /sexta-feira, 8 de janeiro, às 21:00/);
  assert.match(t, /https:\/\/x\/convite\/abc$/);
  assert.doesNotMatch(invitation("Casa", "l", null), /Fundador/);
});
