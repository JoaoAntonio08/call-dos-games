import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PRIVACY_VERSION, clipStatus, needsConsent } from "../lib/consentimento.ts";
import { clipAccepted, clipConsentKey } from "../lib/clipe-acordo.ts";

test("a versão do site e a do servidor são a mesma", () => {
  const py = readFileSync(new URL("../backend/app/routes/users.py", import.meta.url), "utf8");
  assert.equal(Number(/^PRIVACY_VERSION = (\d+)/m.exec(py)?.[1]), PRIVACY_VERSION);
});

test("a tela aparece para quem não aceitou a versão de agora", () => {
  assert.equal(needsConsent({ privacy_version: 0 }), true);
  assert.equal(needsConsent({ privacy_version: PRIVACY_VERSION }), false);
  assert.equal(needsConsent({}), false);
  assert.equal(needsConsent(null), false);
});

test("a call diz quem entra nos clipes", () => {
  const st = (ok: string, bridged = 0) => clipStatus([..."abcd"].slice(0, ok.length).map((id, i) => ({ user_id: id, laugh: ok[i] === "1" })), bridged, "a", (id) => id.toUpperCase());
  assert.match(st("01"), /^você está fora/);
  assert.equal(st("1"), "você entra. A risada precisa de 2");
  assert.equal(st("10"), "fora: B. A risada precisa de 2");
  assert.equal(st("11"), "todo mundo entra");
  assert.equal(st("110"), "fora: C");
  assert.equal(st("1100"), "fora: C e D");
  assert.equal(st("1100", 3), "fora: C e mais 2");
  assert.equal(st("11", 1), "fora: quem está no Discord");
});

test("no clipe só entra quem aceitou", () => {
  const key = clipConsentKey({ voice: { c: [{ user_id: "11", laugh: true }, { user_id: "1", laugh: false }, { user_id: "2", laugh: true }, { user_id: "3" }] }, discordVoice: { c: [{ id: "9:1" }] } }, "c");
  assert.deepEqual(clipAccepted(key).sort(), ["11", "2"]);
  assert.deepEqual(clipAccepted(""), []);
  assert.deepEqual(clipAccepted("|"), []);
});
