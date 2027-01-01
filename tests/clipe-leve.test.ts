import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import ts from "typescript";

// O trabalhador de verdade e o lado do app de verdade, ligados por um carteiro que dá para segurar
const compile = (name: string) =>
  ts.transpileModule(readFileSync(new URL(`../lib/${name}.ts`, import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;

interface Msg {
  kind: string;
  [k: string]: unknown;
}
function setup() {
  const held: Msg[] = [];
  let hold = false;
  let back: ((e: { data: Msg }) => void) | null = null;
  const give = (data: Msg) => queueMicrotask(() => back?.({ data }));
  const scope: { onmessage?: (e: { data: Msg }) => void; onrtctransform?: (e: unknown) => void; postMessage: (m: Msg) => void } = {
    postMessage: (m) => (hold ? held.push(m) : give(m)),
  };
  new Function("self", "exports", compile("clipe.worker"))(scope, {});
  class FakeWorker {
    set onmessage(f: (e: { data: Msg }) => void) {
      back = f;
    }
    postMessage(data: Msg) {
      queueMicrotask(() => scope.onmessage!({ data }));
    }
    terminate() {}
  }
  let frames!: ReadableStreamDefaultController;
  const start = (side: string) =>
    scope.onrtctransform!({ transformer: { readable: new ReadableStream({ start: (c) => void (frames = c) }), writable: new WritableStream(), options: { side }, sendKeyFrameRequest: async () => {} } });
  const g = globalThis as Record<string, unknown>;
  g.window = globalThis;
  g.AudioEncoder = class {};
  g.MediaStreamTrackProcessor = class {
    readable = new ReadableStream();
  };
  g.RTCRtpScriptTransform = class {
    constructor(_w: unknown, o: { side: string }) {
      start(o.side);
    }
  };
  const mod: { exports: Record<string, unknown> } = { exports: {} };
  const code = compile("clipe-leve").replace(/new URL\([^)]*\)/, '""');
  const mp4 = { timesOf: (l: { at: number }[]) => l.map((k) => k.at), buildMp4: (v: { data: Uint8Array }[]) => Uint8Array.from(v.map((x) => x.data[0])) };
  new Function("exports", "require", "Worker", code)(mod.exports, () => mp4, FakeWorker);
  const send = (mark: number, type = "delta") => frames.enqueue({ type, data: Uint8Array.from([mark]).buffer, getMetadata: () => ({ mimeType: "video/H264" }) });
  return {
    light: mod.exports as unknown as typeof import("../lib/clipe-leve"),
    send,
    hold: () => void (hold = true),
    release: () => {
      hold = false;
      held.splice(0).forEach(give);
    },
    fill: async (mark: number) => {
      send(mark, "key");
      await wait(1050);
      send(mark);
      await wait(20);
    },
  };
}
const pipe = (frames: () => number) => ({ transform: null, getStats: async () => new Map([["a", { type: "inbound-rtp", framesReceived: frames() }]]) }) as never;
const marks = async (r: { blob: Blob } | null) => r && [...new Set(new Uint8Array(await r.blob.arrayBuffer()))];

test("pedido de clipe que cruza com uma mudança na call não entrega o vídeo de antes", async () => {
  const x = setup();
  const ready: boolean[] = [];
  const l = x.light.startLight(pipe(() => 0), "receiver", {} as never, (ok) => ready.push(ok), () => assert.fail("não era para desistir"))!;
  assert.equal(await l.take(), null, "vazio não é clipe");
  assert.deepEqual(ready, [], "sem quadro, não está pronto");
  await x.fill(1);
  assert.deepEqual(ready, [true]);
  assert.deepEqual(await marks(await l.take()), [1]);

  // o trabalhador já respondeu com o vídeo antigo, mas a resposta ainda está no caminho quando a turma muda
  x.hold();
  const asked = l.take();
  await wait(20);
  l.reset();
  assert.equal(await asked, null);
  const after = l.take();
  x.release();
  assert.equal(await after, null, "a resposta atrasada não serve para o pedido novo");

  await x.fill(2);
  assert.deepEqual(await marks(await l.take()), [2], "depois de recomeçar, só o novo");
  l.stop();
});

test("live andando sem passar quadro nenhum por aqui: desiste e chama o gravador", async () => {
  const x = setup();
  let n = 0;
  let failed = false;
  const l = x.light.startLight(pipe(() => (n += 30)), "receiver", {} as never, () => assert.fail("não está pronto"), () => void (failed = true))!;
  const parada = setup();
  const p = parada.light.startLight(pipe(() => 30), "receiver", {} as never, () => {}, () => assert.fail("live parada não é defeito"))!;
  await wait(8200);
  assert.ok(failed);
  l.stop();
  p.stop();
});

test("quem transmite e não consegue pedir quadro inteiro vai direto para o gravador", async () => {
  const x = setup();
  let failed = false;
  const l = x.light.startLight(pipe(() => 0), "sender", {} as never, () => {}, () => void (failed = true))!;
  await wait(20);
  assert.ok(failed);
  l.stop();
});
