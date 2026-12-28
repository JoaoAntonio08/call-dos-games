import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { cardLookOf } from "../lib/badges.ts";
import type { User } from "../lib/types.ts";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const media = { url: "a", still: "b", animated: true };
const user = (theme_style: string, banner: unknown = media) => ({ accent: "#f0b232", theme: ["#f0b232", "#3d2412"], theme_style, banner }) as unknown as User;

test("imagem e transparente usam o banner no cartão inteiro", () => {
  for (const s of ["imagem", "transparente"]) {
    assert.equal(cardLookOf(user(s)).fullImage, true);
    assert.equal(!!cardLookOf(user(s, null)).fullImage, false);
  }
  assert.equal(!!cardLookOf(user("")).fullImage, false);
});

test("nada de desfoque por cima do banner animado", () => {
  for (const s of ["", "cheio", "imagem", "transparente"]) assert.doesNotMatch(String(cardLookOf(user(s)).panel), /backdrop-blur/);
});

test("imagem animada posicionada de fora não vira relative (perdia o tamanho do cartão)", () => {
  assert.match(read("../components/app/bits.tsx"), /anim-swap \$\{placed \? "" : "relative"\}/);
});

test("trocar o perfil não refaz a conversa toda", () => {
  const chat = read("../components/app/chat.tsx");
  assert.doesNotMatch(chat, /useStore\(\(s\) => s\.me\)/);
});

test("mexer no perfil não religa a leitura de jogo e de música do app de PC", () => {
  for (const f of ["jogo-app", "ouvindo"]) assert.doesNotMatch(read(`../components/app/${f}.tsx`), /\[me\]/);
});

test("enfeite de nome, moldura e selo não anima parado no chat, e tudo descansa sem foco", () => {
  const css = read("../app/globals.css");
  for (const c of ["fx-name-rgb", "fx-name-neon", "fx-name-glitch", "role-holo", "secret-badge-chip", "deco-spin", "deco-blink", "deco-twinkle", "nplate-brasa"]) {
    assert.match(css, new RegExp(`\\.group:not\\(:hover\\) :is\\([^)]*\\.${c}\\b`), c);
    assert.match(css, new RegExp(`html\\[data-longe\\] :is\\([^)]*\\.${c}\\b`), c);
  }
});
