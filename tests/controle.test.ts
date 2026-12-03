import assert from "node:assert/strict";
import test from "node:test";

import { NEUTRAL_PAD, cancelApplies, grantStillValid, padState, pointInVideo } from "../lib/controle.ts";

test("cancelamento de quem não pediu não atrapalha o pedido dos outros", () => {
  assert.equal(cancelApplies("ana", ["ana"], null), true);
  assert.equal(cancelApplies("beto", ["ana"], null), false);
  assert.equal(cancelApplies("beto", [], "beto"), true, "quem está jogando pode desistir");
  assert.equal(cancelApplies("beto", [], "ana"), false);
});

test("liberação que chega depois do pedido perder a validade é desfeita", () => {
  const ok = { gen: 3, genNow: 3, sameRoom: true, sharing: true, present: true, stillAsked: true };
  assert.equal(grantStillValid(ok), true);
  assert.equal(grantStillValid({ ...ok, genNow: 4 }), false, "cancelou, saiu ou parou durante a confirmação");
  assert.equal(grantStillValid({ ...ok, sharing: false }), false, "transmissão acabou");
  assert.equal(grantStillValid({ ...ok, present: false }), false, "a pessoa saiu da call");
  assert.equal(grantStillValid({ ...ok, sameRoom: false }), false, "trocou de call");
  assert.equal(grantStillValid({ ...ok, stillAsked: false }), false, "pedido cancelado");
});

const video = (w: number, h: number, vw: number, vh: number) => ({
  getBoundingClientRect: () => ({ left: 100, top: 50, width: w, height: h }),
  videoWidth: vw,
  videoHeight: vh,
});

test("posição desconta as faixas pretas do vídeo", () => {
  // caixa 1000x1000 com vídeo 16:9: imagem de 1000x562.5, centrada (faixas de 218.75 em cima e embaixo)
  const v = video(1000, 1000, 1920, 1080);
  const corner = pointInVideo(v, 100, 50 + 218.75);
  assert.ok(Math.abs(corner.x) < 1e-9 && Math.abs(corner.y) < 1e-9);
  assert.deepEqual(pointInVideo(v, 600, 550), { x: 0.5, y: 0.5 });
  const end = pointInVideo(v, 1100, 1050 - 218.75);
  assert.ok(Math.abs(end.x - 1) < 1e-9 && Math.abs(end.y - 1) < 1e-9);
  // clicar na faixa preta fica na borda da imagem
  assert.deepEqual(pointInVideo(v, 600, 60), { x: 0.5, y: 0 });
  // vídeo ainda sem tamanho: usa a caixa
  assert.deepEqual(pointInVideo(video(400, 200, 0, 0), 300, 150), { x: 0.5, y: 0.5 });
});

const pad = (pressed: number[], axes: number[] = [0, 0, 0, 0], triggers: [number, number] = [0, 0]) => ({
  buttons: Array.from({ length: 17 }, (_, i) => ({
    pressed: pressed.includes(i),
    value: i === 6 ? triggers[0] : i === 7 ? triggers[1] : pressed.includes(i) ? 1 : 0,
  })),
  axes,
});

test("controle do navegador vira XInput", () => {
  assert.deepEqual(padState(pad([])), NEUTRAL_PAD);
  assert.equal(padState(pad([0])).b, 0x1000, "A");
  assert.equal(padState(pad([3, 12])).b, 0x8000 | 0x0001, "Y + cima");
  assert.equal(padState(pad([16])).b, 0, "botão central não passa (abre a Game Bar)");
  const s = padState(pad([], [1, -1, -0.5, 0.05], [0.5, 1]));
  assert.equal(s.lx, 32767);
  assert.equal(s.ly, 32767, "empurrar para cima no navegador é -1; no XInput é positivo");
  assert.equal(s.rx, -16383);
  assert.equal(s.ry, 0, "zona morta");
  assert.equal(s.lt, 128);
  assert.equal(s.rt, 255);
});
