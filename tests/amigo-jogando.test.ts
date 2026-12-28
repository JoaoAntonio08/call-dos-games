import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

test("aviso de amigo jogando: chega na tela, tem opção própria e segue para o celular", () => {
  const a = read("../components/app/avisos.tsx");
  assert.match(read("../lib/store.ts"), /case "friend_playing":/);
  assert.match(a, /cdg:friend-playing/);
  assert.match(a, /kind: "friend", title: "Amigos jogando"/);
  assert.match(a, /friends: sil\.friend !== "nada"/);
  assert.match(a, /"friend", "dm", "mention", "hideText"\] as const\)\.every\(\(k\) => s\[k\] === prev\[k\]\)/);
});
