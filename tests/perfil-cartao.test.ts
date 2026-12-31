import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { cardLookOf, plateOfSecret, showcaseOf } from "../lib/badges.ts";
import { HUNTS } from "../lib/cacadas.ts";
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
    assert.match(css, new RegExp(`html:is\\(\\[data-longe\\], \\[data-assistindo\\]\\) :is\\([^)]*\\.${c}\\b`), c);
  }
});

test("quem nunca escolheu os destaques fica com o selo e a placa de antes, sem repetir a mesma", () => {
  const u = (plate: string, code?: string) => ({ flair: { plate }, secret_badge: code ? { code, name: "", at: "" } : null }) as unknown as User;
  const show = (x: User) => showcaseOf(x).map((i) => `${i.plate}:${i.mode}`);
  assert.deepEqual(show(u("ouvido", "ouvido")), ["ouvido:selo"]);
  assert.deepEqual(show(u("ouvido")), ["ouvido:placa"]);
  assert.deepEqual(show(u("founder", "ouvido")), ["ouvido:selo", "founder:placa"]);
  assert.deepEqual(show(u("sempiedade", "mais99")), ["sempiedade:selo"]);
});

test("só cabe uma placa e um selo: o que sobrar de antes vira destaque", () => {
  const item = (plate: string) => ({ plate, mode: "placa" });
  const u = (...p: string[]) => ({ flair: { plate: "live" }, secret_badge: { code: "ouvido", name: "", at: "" }, showcase: p.map(item) }) as unknown as User;
  assert.deepEqual(showcaseOf(u()), []);
  assert.deepEqual(showcaseOf(u("nada", "founder", "live", "crowd", "ouvido")).map((x) => x.plate), ["founder", "live", "crowd", "ouvido"]);
  assert.deepEqual(showcaseOf(u("founder", "live")).map((x) => x.mode), ["placa", "destaque"]);
  const cheio = { showcase: ["live", "crowd", "founder", "ouvido"].map((plate) => ({ plate, mode: "destaque" })) } as unknown as User;
  assert.equal(showcaseOf(cheio).length, 3);
});

test("todo selo secreto e de caçada acha a sua placa", () => {
  const py = readFileSync(new URL("../backend/app/conquistas.py", import.meta.url), "utf8");
  const secretas = [...py.matchAll(/^ {4}"(\w+)": \(\("plate:(\w+)"/gm)];
  assert.ok(secretas.length > 10);
  for (const [, code, plate] of secretas) assert.equal(plateOfSecret(code), plate, code);
  for (const id of Object.keys(HUNTS)) assert.ok(plateOfSecret(`caca:${id}`), id);
  assert.equal(plateOfSecret("nada"), undefined);
});
