import assert from "node:assert/strict";
import test from "node:test";
import { isGifPage, linksOf, playerOf, playersOf } from "../lib/links.ts";

test("quais links contam (igual ao servidor)", () => {
  assert.deepEqual(linksOf("olha https://a.com/x, e https://b.com/y?z=1. e https://a.com/x"), ["https://a.com/x", "https://b.com/y?z=1"]);
  for (const t of ["<https://a.com>", "`https://a.com`", "```\nhttps://a.com\n```", "||https://a.com/final||", ""]) assert.deepEqual(linksOf(t), [], t);
  assert.equal(linksOf(Array.from({ length: 9 }, (_, i) => `https://a.com/${i}`).join(" ")).length, 3);
});

test("links que tocam no chat", () => {
  const yt = playerOf("https://youtube.com/shorts/z3L-4BgDm9s")!;
  assert.deepEqual([yt.key, yt.tall, yt.what], ["yt:z3L-4BgDm9s", true, "Shorts"]);
  assert.match(playerOf("https://youtu.be/-KTWKUctFq4?feature=shared&t=1m5s")!.src, /embed\/-KTWKUctFq4\?.*start=65$/);
  assert.equal(playerOf("https://www.instagram.com/reel/DhIX6t9Myg5/")!.src, "https://www.instagram.com/reel/DhIX6t9Myg5/embed/");
  assert.equal(playerOf("https://www.instagram.com/fulano/reels/DhIX6t9Myg5/?igsh=x")!.key, "ig:DhIX6t9Myg5");
  assert.equal(playerOf("https://www.tiktok.com/@a.b/video/7301234567890123456?x=1")!.key, "tt:7301234567890123456");
  assert.equal(playerOf("https://open.spotify.com/intl-pt/track/4uLU6hMCjMI75M1A2tKUQC?si=x")!.height, 152);
});

test("site parecido ou endereço estranho não vira player", () => {
  for (const u of [
    "https://youtube.com.ruim.example/watch?v=z3L-4BgDm9s", "https://www.youtube.com/@canal", "https://ruim.example/instagram.com/reel/DhIX6t9Myg5",
    "https://www.instagram.com/fulano/", "https://www.instagram.com/reel/../../x", "https://open.spotify.com/track/%22onload", "https://vm.tiktok.com/abc", "https://[",
  ]) assert.equal(playerOf(u), null, u);
});

test("o mesmo vídeo duas vezes toca uma vez", () => {
  assert.equal(playersOf("https://youtu.be/z3L-4BgDm9s https://www.youtube.com/watch?v=z3L-4BgDm9s").length, 1);
});

test("páginas de GIF", () => {
  assert.ok(isGifPage("https://klipy.com/gifs/i-use-arch-btw-use-1"));
  assert.ok(isGifPage("https://tenor.com/pt-BR/view/x-gif-1"));
  assert.ok(!isGifPage("https://klipy.com/sobre"));
  assert.ok(!isGifPage("https://ruim.example/klipy.com/gifs/a"));
});
