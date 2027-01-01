import assert from "node:assert/strict";
import test from "node:test";
import { clipConsentKey } from "../lib/clipe-acordo.ts";

const s = (voice: [string, boolean?][], bridge: string[] = []) => ({
  voice: { c: voice.map(([user_id, laugh]) => ({ user_id, laugh })) },
  discordVoice: { c: bridge.map((id) => ({ id })) },
});

test("o acordo do clipe muda quando a turma ou a vontade de alguém muda", () => {
  const base = clipConsentKey(s([["1", true], ["2", true]]), "c");
  assert.equal(clipConsentKey(s([["2", true], ["1", true]]), "c"), base, "a ordem não importa");
  assert.notEqual(clipConsentKey(s([["1", true], ["2", false]]), "c"), base, "desligou");
  assert.notEqual(clipConsentKey(s([["1", true]]), "c"), base, "saiu");
  assert.notEqual(clipConsentKey(s([["1", true], ["2", true], ["3", true]]), "c"), base, "entrou");
  assert.notEqual(clipConsentKey(s([["1", true], ["2", true]], ["9"]), "c"), base, "veio pelo Discord");
  assert.notEqual(clipConsentKey({ voice: {}, discordVoice: {} }, "c"), base, "a call acabou");
  assert.equal(clipConsentKey(s([["1", true]]), null), "");
});
