import assert from "node:assert/strict";
import test from "node:test";

import { checkWallImage, cleanDim, fitSize, isWallImage, wallImageStyle, WALL_DIM_DEFAULT, WALL_DIM_MAX, WALL_DIM_MIN } from "../lib/fundo-imagem.ts";

const MB = 1024 * 1024;

test("aceita PNG, JPG e WebP até 10 MB", () => {
  assert.equal(checkWallImage({ type: "image/png", size: 2 * MB }), "");
  assert.equal(checkWallImage({ type: "image/jpeg", size: 10 * MB }), "");
  assert.equal(checkWallImage({ type: "image/webp", size: 1 }), "");
});

test("recusa outros tipos, arquivo vazio e arquivo grande demais", () => {
  assert.match(checkWallImage({ type: "image/svg+xml", size: 100 }), /PNG, JPG ou WebP/);
  assert.match(checkWallImage({ type: "image/gif", size: 100 }), /PNG, JPG ou WebP/);
  assert.match(checkWallImage({ type: "text/html", size: 100 }), /PNG, JPG ou WebP/);
  assert.match(checkWallImage({ type: "image/png", size: 0 }), /vazia/);
  assert.match(checkWallImage({ type: "image/png", size: 10 * MB + 1 }), /10 MB/);
});

test("reduz mantendo a proporção e nunca aumenta", () => {
  assert.deepEqual(fitSize(3840, 2160), { w: 1920, h: 1080 });
  assert.deepEqual(fitSize(1000, 4000, 1920), { w: 480, h: 1920 });
  assert.deepEqual(fitSize(800, 600), { w: 800, h: 600 });
  assert.deepEqual(fitSize(0, 600), { w: 0, h: 0 });
  assert.deepEqual(fitSize(NaN, 600), { w: 0, h: 0 });
});

test("só guarda data URL de imagem em base64 (nada que escape do url() do CSS)", () => {
  assert.ok(isWallImage("data:image/webp;base64,UklGRg=="));
  assert.ok(isWallImage("data:image/jpeg;base64,/9j/4AAQ"));
  assert.ok(!isWallImage("https://exemplo.com/a.png"));
  assert.ok(!isWallImage("data:image/svg+xml;base64,PHN2Zz4="));
  assert.ok(!isWallImage('data:image/png;base64,AAA") , url("https://x'));
  assert.ok(!isWallImage("data:image/png;base64,AA AA"));
  assert.ok(!isWallImage(null));
  assert.ok(!isWallImage("data:image/png;base64," + "A".repeat(1_600_000)));
});

test("escurecimento fica entre o mínimo e o máximo", () => {
  assert.equal(cleanDim(undefined), WALL_DIM_DEFAULT);
  assert.equal(cleanDim("0.5"), WALL_DIM_DEFAULT);
  assert.equal(cleanDim(0), WALL_DIM_MIN);
  assert.equal(cleanDim(1), WALL_DIM_MAX);
  assert.equal(cleanDim(0.6), 0.6);
});

test("estilo do fundo escurece a imagem e ignora o que não é seguro", () => {
  const st = wallImageStyle("data:image/webp;base64,UklGRg==", 0.5);
  assert.match(st.backgroundImage, /^linear-gradient\(rgba\(10,10,12,0\.5\), rgba\(10,10,12,0\.5\)\), url\("data:image\/webp;base64,UklGRg=="\)$/);
  assert.equal(st.backgroundSize, "cover");
  assert.deepEqual(wallImageStyle("javascript:alert(1)", 0.5), {});
});
