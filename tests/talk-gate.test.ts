import assert from "node:assert/strict";
import test from "node:test";

import { COOLDOWN_MS, TALK_RMS, feedGate, newGate } from "../lib/talk-gate.ts";

const STEP = 60;
/** Manda `ms` de leituras com esse volume e diz se avisou em algum momento. */
function run(g: ReturnType<typeof newGate>, from: number, ms: number, rms: number) {
  let fired = false;
  for (let t = from; t < from + ms; t += STEP) fired = feedGate(g, rms, t, STEP) || fired;
  return fired;
}

test("silêncio e ruído baixo não avisam", () => {
  const g = newGate();
  assert.equal(run(g, 0, 5000, TALK_RMS / 3), false);
});

test("um barulho curto (tosse, batida) não avisa", () => {
  const g = newGate();
  assert.equal(run(g, 0, 180, TALK_RMS * 3), false);
  assert.equal(run(g, 180, 3000, 0), false);
});

test("falar de verdade avisa uma vez e espera antes de avisar de novo", () => {
  const g = newGate();
  assert.equal(run(g, 0, 1000, TALK_RMS * 2), true);
  assert.equal(run(g, 1000, 3000, TALK_RMS * 2), false, "não fica repetindo");
  assert.equal(run(g, COOLDOWN_MS + 1000, 1000, TALK_RMS * 2), true, "depois da pausa avisa de novo");
});
