import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { DOWNLOADS, LATEST, RELEASES } from "../lib/changelog.ts";

const desktop = JSON.parse(readFileSync(new URL("../desktop-tauri/src-tauri/tauri.conf.json", import.meta.url), "utf8")).version as string;

test("downloads do site apontam para a versão atual do app de PC", () => {
  // a release "latest" só tem os arquivos da versão atual: link com versão velha vira 404
  for (const d of DOWNLOADS.filter((x) => x.id !== "android")) {
    assert.equal(d.version, desktop, `${d.id} está em ${d.version}, o app está em ${desktop}`);
    assert.ok(d.file.includes(desktop), d.file);
  }
});

test("novidades em ordem, da mais nova para a mais velha, sem versão repetida", () => {
  const key = (v: string) => v.split(".").map((n) => n.padStart(4, "0")).join(".");
  const versions = RELEASES.map((r) => r.version);
  assert.equal(new Set(versions).size, versions.length);
  for (let i = 1; i < RELEASES.length; i++) {
    assert.ok(key(RELEASES[i - 1].version) > key(RELEASES[i].version), `${RELEASES[i - 1].version} antes de ${RELEASES[i].version}`);
    assert.ok(RELEASES[i - 1].date >= RELEASES[i].date, `data de ${RELEASES[i - 1].version}`);
  }
  assert.equal(LATEST, RELEASES[0]);
});
