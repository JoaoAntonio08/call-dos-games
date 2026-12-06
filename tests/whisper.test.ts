import assert from "node:assert/strict";
import test from "node:test";

import { resetWhisperForTests, startWhisper, type WhisperRoom } from "../lib/whisper-core.ts";

/** LocalParticipant de mentira: guarda as permissões e deixa o mute falhar quando a gente quiser. */
function fakeRoom(opts: { micOn?: boolean; muteFails?: boolean; unpublishFails?: boolean } = {}) {
  const pubs = new Map<string, { source: string; trackSid: string; track?: unknown }>([["cam", { source: "camera", trackSid: "cam" }]]);
  let micOn = !!opts.micOn;
  const perms: boolean[] = [];
  const lp = {
    get isMicrophoneEnabled() {
      return micOn;
    },
    trackPublications: pubs,
    setTrackSubscriptionPermissions(all: boolean) {
      perms.push(all);
    },
    publishData: async () => {},
    async setMicrophoneEnabled(on: boolean) {
      if (!on && opts.muteFails) throw new Error("falhou");
      micOn = on;
    },
    getTrackPublication: () => (micOn ? { source: "microphone", trackSid: "mic", track: {} } : undefined),
    async unpublishTrack() {
      if (opts.unpublishFails) throw new Error("falhou");
      micOn = false;
    },
  };
  const room = { localParticipant: lp, remoteParticipants: new Map([["alvo", {}], ["outro", {}]]) } as unknown as WhisperRoom;
  /** true = todo mundo ouve o microfone; false = só o alvo */
  const publico = () => (perms.length ? perms[perms.length - 1] : true);
  return { room, publico, mic: () => micOn };
}

test("normal: segura, fala só para o alvo, solta e volta para todos com o microfone desligado", async () => {
  resetWhisperForTests();
  const f = fakeRoom();
  const stop = startWhisper(f.room, "alvo");
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(f.publico(), false);
  assert.equal(f.mic(), true);
  await stop();
  assert.equal(f.publico(), true);
  assert.equal(f.mic(), false);
});

test("apertar → soltar → apertar rápido: o segundo sussurro continua só para o alvo", async () => {
  resetWhisperForTests();
  const f = fakeRoom();
  const stop1 = startWhisper(f.room, "alvo");
  void stop1();
  const stop2 = startWhisper(f.room, "alvo");
  await stop1();
  await new Promise((r) => setTimeout(r, 400));
  assert.equal(f.mic(), true);
  assert.equal(f.publico(), false, "microfone ligado não pode voltar para todos no meio do segundo sussurro");
  await stop2();
  assert.equal(f.publico(), true);
  assert.equal(f.mic(), false);
});

test("mute falhou: tira a faixa do ar e só então volta para todos", async () => {
  resetWhisperForTests();
  const f = fakeRoom({ muteFails: true });
  const stop = startWhisper(f.room, "alvo");
  await stop();
  assert.equal(f.mic(), false);
  assert.equal(f.publico(), true);
});

test("mute e retirada falharam: continua só para o alvo (ninguém mais ouve sem querer)", async () => {
  resetWhisperForTests();
  const f = fakeRoom({ muteFails: true, unpublishFails: true });
  const stop = startWhisper(f.room, "alvo");
  await stop();
  assert.equal(f.mic(), true);
  assert.equal(f.publico(), false);
});

test("quem já estava com o microfone ligado continua ligado e volta a ser ouvido por todos", async () => {
  resetWhisperForTests();
  const f = fakeRoom({ micOn: true });
  const stop = startWhisper(f.room, "alvo");
  await stop();
  assert.equal(f.mic(), true);
  assert.equal(f.publico(), true);
});
