import assert from "node:assert/strict";
import test from "node:test";

import { deviceName } from "../lib/aparelho.ts";

const WIN = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36";

test("aparelho: navegador e sistema em palavras", () => {
  const name = (ua: string, client = "web") => deviceName(ua, client).name;
  assert.equal(name(WIN), "Chrome no Windows");
  assert.equal(name(`${WIN} Edg/143.0.0.0`), "Edge no Windows");
  assert.equal(name(`${WIN} OPR/120.0.0.0`), "Opera no Windows");
  assert.equal(name(`${WIN} Edg/143.0.0.0`, "desktop"), "App de PC no Windows");
  assert.equal(name("Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0"), "Firefox no Linux");
  assert.equal(name("python-httpx/0.28"), "Aparelho desconhecido");
});

test("aparelho: celular", () => {
  assert.deepEqual(deviceName("Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/143.0 Mobile Safari/537.36", "mobile"), { name: "Chrome no Android", kind: "celular" });
  assert.deepEqual(deviceName("Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 Version/19.0 Mobile/15E148 Safari/604.1", ""), { name: "Safari no iPhone", kind: "celular" });
});
