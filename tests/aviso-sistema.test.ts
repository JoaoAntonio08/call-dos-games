import assert from "node:assert/strict";
import test from "node:test";

import { systemAlert } from "../lib/aviso-sistema.ts";

const alert = { title: "Ana", body: "oi", tag: "msg-1", path: "/app/dm/1" };

/** Navegador de mentira: `ctor` diz se `new Notification` funciona (no Android dá erro). */
function browser(permission: string, ctor: boolean, worker = true) {
  const log: string[] = [];
  class Fake {
    static permission = permission;
    onclick: (() => void) | null = null;
    constructor(title: string) {
      if (!ctor) throw new TypeError("Illegal constructor");
      log.push(`janela:${title}`);
    }
    close() {}
  }
  const reg = { showNotification: async (title: string, o: { data: { url: string } }) => void log.push(`worker:${title}:${o.data.url}`) };
  const nav = worker ? { serviceWorker: { register: async () => reg, ready: Promise.resolve(reg) } } : {};
  for (const [k, v] of Object.entries({ window: { Notification: Fake, focus() {} }, Notification: Fake, navigator: nav })) Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
  return log;
}

test("celular: o aviso sai pelo service worker, com o caminho para abrir", async () => {
  const log = browser("granted", false);
  assert.equal(await systemAlert(alert, true, () => {}), true);
  assert.deepEqual(log, ["worker:Ana:/app/dm/1"]);
});

test("PC: aviso direto; se o navegador não aceitar, vai pelo service worker", async () => {
  let log = browser("granted", true);
  assert.equal(await systemAlert(alert, false, () => {}), true);
  assert.deepEqual(log, ["janela:Ana"]);
  log = browser("granted", false);
  assert.equal(await systemAlert(alert, false, () => {}), true);
  assert.deepEqual(log, ["worker:Ana:/app/dm/1"]);
});

test("sem permissão ou sem suporte: devolve false e não tenta mostrar", async () => {
  const log = browser("default", true);
  assert.equal(await systemAlert(alert, true, () => {}), false);
  assert.deepEqual(log, []);
  browser("granted", false, false);
  assert.equal(await systemAlert(alert, true, () => {}), false);
});
