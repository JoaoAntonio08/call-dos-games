import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { afterEach } from "node:test";
import { activityChoice, activityOn, chooseActivity } from "../lib/atividade.ts";

const setStore = (value: unknown) => Object.defineProperty(globalThis, "localStorage", { value, writable: true, configurable: true });
const fake = (init: Record<string, string> = {}) => {
  const m = new Map(Object.entries(init));
  setStore({ getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) });
};
setStore(undefined);
afterEach(() => setStore(undefined));

test("sem resposta, jogo e música não aparecem para ninguém", () => {
  fake();
  assert.equal(activityChoice("jogo"), null);
  assert.equal(activityOn("jogo"), false);
  assert.equal(activityOn("musica"), false);
});

test("cada escolha vale só para o que foi respondido, e quem já tinha escolhido continua igual", () => {
  fake({ "cdg:jogo-auto": "1", "cdg:ouvindo-auto": "0" });
  assert.equal(activityOn("jogo"), true);
  assert.equal(activityChoice("musica"), false);
  chooseActivity("jogo", false);
  assert.equal(activityChoice("jogo"), false);
});

test("sem armazenamento no aparelho, nada é mostrado", () => {
  assert.equal(chooseActivity("jogo", true), false);
  assert.equal(activityOn("jogo"), false);
});

test("o cadastro leva à política, e a política tem o contato", () => {
  const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
  assert.equal(read("../components/auth/auth.tsx").match(/<PolicyNote>/g)?.length, 2);
  const page = read("../app/privacidade/page.tsx");
  assert.match(page, /mailto:\$\{CONTACT_EMAIL\}/);
  assert.doesNotMatch(page, /github\.com/);
});
