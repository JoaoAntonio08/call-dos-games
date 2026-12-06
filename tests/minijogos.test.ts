import assert from "node:assert/strict";
import test from "node:test";

import { createGame, marks, MiniError, norm, type Env } from "../lib/minijogos/motor.ts";
import { QUINA, TEMAS } from "../lib/minijogos/palavras.ts";

/** Ambiente de teste: relógio e cronômetros na mão, sorteio fixo. */
function env(members: string[]) {
  let now = 1_000_000;
  const timers: { at: number; fn: () => void; id: number }[] = [];
  let id = 0;
  let changes = 0;
  const e: Env & { advance(ms: number): void; changes(): number } = {
    members: () => members,
    changed: () => void changes++,
    now: () => now,
    random: () => 0,
    setTimer: (fn, ms) => {
      timers.push({ at: now + ms, fn, id: ++id });
      return id;
    },
    clearTimer: (t) => {
      const i = timers.findIndex((x) => x.id === t);
      if (i >= 0) timers.splice(i, 1);
    },
    advance(ms) {
      now += ms;
      for (const t of [...timers].sort((a, b) => a.at - b.at)) {
        if (t.at <= now && timers.includes(t)) {
          timers.splice(timers.indexOf(t), 1);
          t.fn();
        }
      }
    },
    changes: () => changes,
  };
  return e;
}

const throws = (fn: () => unknown, msg: RegExp) => assert.throws(fn, (e) => e instanceof MiniError && msg.test(e.message));
const cardOf = (v: Record<string, unknown>) => (v.card ?? {}) as { impostor?: boolean; word?: string };

test("chutes ignoram acento, maiúscula e pontuação", () => {
  assert.equal(norm("  Parque de Diversões! "), "parque de diversoes");
  assert.equal(norm("Ação"), "acao");
});

test("quina marca letras repetidas certo", () => {
  assert.deepEqual(marks("carro", "carro"), [2, 2, 2, 2, 2]);
  assert.deepEqual(marks("aabbb", "bbaaa"), [1, 1, 1, 1, 0]);
  assert.deepEqual(marks("arara", "carro"), [1, 1, 0, 2, 0]);
});

test("impostor precisa de 3 pessoas e cada um só vê a própria carta", () => {
  throws(() => createGame("impostor", "ana", {}, env(["ana", "beto"])), /pelo menos 3/);
  const g = createGame("impostor", "ana", { theme: "lugares", mode: "sem_palavra" }, env(["ana", "beto", "cris"]));
  const views = ["ana", "beto", "cris"].map((p) => g.view(p));
  assert.equal(views.filter((v) => cardOf(v).impostor).length, 1, "um impostor só");
  const words = new Set(views.map((v) => cardOf(v).word).filter(Boolean));
  assert.equal(words.size, 1, "os outros veem a mesma palavra");
  assert.ok(TEMAS.lugares.palavras.includes([...words][0]!));
  assert.equal(views[0].word, undefined, "a palavra só aparece para todos no fim");
  assert.equal(g.view("dani").card, undefined, "quem chegou depois assiste, sem carta");
});

function caughtImpostor() {
  const e = env(["ana", "beto", "cris"]);
  const g = createGame("impostor", "ana", { theme: "lugares" }, e);
  const imp = ["ana", "beto", "cris"].find((p) => cardOf(g.view(p)).impostor)!;
  const other = ["ana", "beto", "cris"].find((p) => p !== imp)!;
  g.act(other, { action: "votacao" });
  assert.equal(g.view("ana").phase, "vote");
  throws(() => g.act(imp, { action: "voto", target: imp }), /inválido/);
  for (const p of ["ana", "beto", "cris"]) g.act(p, { action: "voto", target: p === imp ? other : imp });
  assert.equal(g.view("ana").phase, "guess");
  return { e, g, imp, other };
}

test("impostor: votação tira o impostor e ele pode roubar a vitória", () => {
  const { g, imp, other } = caughtImpostor();
  g.act(imp, { action: "chute", text: cardOf(g.view(other)).word!.toUpperCase() });
  const end = g.view("ana");
  assert.equal(end.phase, "end");
  assert.equal(end.winner, "impostor");
  assert.equal(end.score[imp], 2);
});

test("impostor: o tempo do chute acaba e a turma vence", () => {
  const { e, g } = caughtImpostor();
  e.advance(30_000);
  assert.equal(g.view("ana").winner, "turma");
  assert.ok(e.changes() >= 1, "o cronômetro avisa para mandar a visão nova");
  throws(() => g.act("beto", { action: "nova" }), /quem começou/);
});

test("forca: erro tira vida e chute errado tira 2", () => {
  const e = env(["ana", "beto"]);
  const g = createGame("forca", "ana", { theme: "comidas" }, e);
  const secret = (g as unknown as { secret: string }).secret;
  assert.ok(!String(g.view("beto").mask).includes(secret[0]) || secret[0] === " ", "começa escondida");
  const wrong = "abcdefghijklmnopqrstuvwxyz".split("").find((c) => !norm(secret).includes(c))!;
  g.act("beto", { action: "letra", text: wrong.toUpperCase() });
  assert.equal(g.view("ana").lives, 5);
  e.advance(1000);
  g.act("beto", { action: "palavra", text: "isso não é a palavra" });
  assert.equal(g.view("ana").lives, 3);
  assert.equal(g.view("ana").notice, "Chute errado custa 2 vidas.");
  e.advance(1000);
  throws(() => g.act("beto", { action: "letra", text: "ab" }), /uma letra/);
  throws(() => g.act("beto", { action: "letra", text: "c" }), /Calma/);
});

test("forca: acertar a palavra inteira termina e revela", () => {
  const g = createGame("forca", "ana", { theme: "animais" }, env(["ana"]));
  const secret = (g as unknown as { secret: string }).secret;
  g.act("ana", { action: "palavra", text: secret });
  const v = g.view("ana");
  assert.equal(v.phase, "end");
  assert.equal(v.mask, secret);
  assert.ok(v.score.ana >= 3);
});

test("quina: acerto pontua, mantém a sequência e vem outra palavra", () => {
  const e = env(["ana", "beto"]);
  const g = createGame("quina", "ana", {}, e);
  throws(() => g.act("ana", { action: "chute", text: "abc" }), /5 letras/);
  g.act("beto", { action: "chute", text: QUINA[0].toUpperCase() });
  const v = g.view("ana");
  assert.equal(v.phase, "end");
  assert.equal(v.word, QUINA[0]);
  assert.equal(v.streak, 1);
  assert.equal(v.score.beto, 6);
  e.advance(5000);
  assert.equal(g.view("ana").phase, "play");
  assert.equal(g.view("ana").word, null, "a palavra nova fica escondida");
});

test("jogos que dependem do servidor não rodam na sala rápida", () => {
  throws(() => createGame("musica", "ana", {}, env(["ana"])), /sala rápida/);
});
