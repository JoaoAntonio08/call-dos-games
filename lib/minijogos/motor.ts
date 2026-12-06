// Minigames da sala rápida (sem conta): as mesmas regras de backend/app/minigames.py para Impostor, Forca e Quina.
// Na sala rápida não há servidor guardando o jogo: quem começa a partida roda este motor e manda para
// cada pessoa só a visão dela (testado em tests/minijogos.test.ts).

import { QUINA, TEMAS } from "./palavras.ts";

export type MiniKind = "impostor" | "forca" | "quina";
export const MINI_KINDS: MiniKind[] = ["impostor", "forca", "quina"];

export interface Act {
  action: string;
  text?: string;
  target?: string;
}

export interface MiniView {
  kind: MiniKind;
  host_id: string;
  players: string[];
  score: Record<string, number>;
  phase: string;
  ends_at: number | null;
  notice: string;
  [k: string]: unknown;
}

/** O que o motor precisa de fora: quem está na sala, relógio e sorteio (trocáveis nos testes). */
export interface Env {
  members(): string[];
  /** chamado quando um cronômetro mexe no jogo (quem hospeda manda a visão nova para todo mundo) */
  changed(): void;
  now?: () => number;
  random?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (t: unknown) => void;
}

export class MiniError extends Error {}

const fail = (msg: string): never => {
  throw new MiniError(msg);
};

/** Sem acento, minúsculo: "Ação" -> "acao". */
export function plain(s: string): string {
  return (s || "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

/** Para comparar chutes: sem acento, minúsculo, só letras/números e um espaço entre palavras. */
export function norm(s: string): string {
  return plain(s).replace(/[^a-z0-9]+/g, " ").trim().split(/\s+/).filter(Boolean).join(" ");
}

const isAlpha = (s: string) => /^\p{L}+$/u.test(s);

/** 2 = letra no lugar certo, 1 = existe em outro lugar, 0 = não tem (letras repetidas contam certo). */
export function marks(guess: string, secret: string): number[] {
  const out = [0, 0, 0, 0, 0];
  const left: Record<string, number> = {};
  for (let i = 0; i < 5; i++) {
    if (guess[i] === secret[i]) out[i] = 2;
    else left[secret[i]] = (left[secret[i]] ?? 0) + 1;
  }
  for (let i = 0; i < 5; i++) {
    if (out[i] === 0 && (left[guess[i]] ?? 0) > 0) {
      out[i] = 1;
      left[guess[i]]--;
    }
  }
  return out;
}

abstract class Game {
  abstract kind: MiniKind;
  minPlayers = 1;
  players: string[];
  score: Record<string, number> = {};
  phase = "play";
  stage = 0;
  endsAt: number | null = null;
  notice = "";
  private timer: unknown = null;
  private lastAct: Record<string, number> = {};

  host: string;
  protected env: Env;

  constructor(host: string, players: string[], env: Env) {
    this.host = host;
    this.env = env;
    this.players = [...players];
    for (const p of players) this.score[p] = 0;
  }

  protected now() {
    return (this.env.now ?? Date.now)();
  }
  protected rand() {
    return (this.env.random ?? Math.random)();
  }
  protected pick<T>(list: readonly T[]): T {
    return list[Math.floor(this.rand() * list.length)];
  }
  /** `n` itens diferentes, em ordem sorteada. */
  protected sample<T>(list: readonly T[], n: number): T[] {
    const a = [...list];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(this.rand() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a.slice(0, n);
  }
  protected inCall(uid: string) {
    return this.env.members().includes(uid);
  }

  join(uid: string) {
    if (!this.players.includes(uid)) {
      this.players.push(uid);
      this.score[uid] ??= 0;
    }
  }

  /** Freio por pessoa: true = cedo demais. */
  protected throttle(uid: string, gapSeconds: number): boolean {
    const t = this.now();
    if (t - (this.lastAct[uid] ?? 0) < gapSeconds * 1000) return true;
    this.lastAct[uid] = t;
    return false;
  }

  protected schedule(seconds: number, fn: () => void) {
    this.cancelTimer();
    this.stage++;
    const stage = this.stage;
    this.endsAt = this.now() + seconds * 1000;
    const set = this.env.setTimer ?? ((f: () => void, ms: number) => setTimeout(f, ms));
    this.timer = set(() => {
      if (this.stage !== stage || this.retired) return;
      this.timer = null;
      fn();
      this.env.changed();
    }, seconds * 1000);
  }

  protected cancelTimer() {
    if (this.timer !== null) (this.env.clearTimer ?? ((t: unknown) => clearTimeout(t as ReturnType<typeof setTimeout>)))(this.timer);
    this.timer = null;
    this.endsAt = null;
  }

  private retired = false;
  /** A partida saiu de cena: nenhum cronômetro mexe mais nela. */
  retire() {
    this.retired = true;
    this.cancelTimer();
  }

  abstract setup(opts: Record<string, unknown>): void;
  abstract own(uid: string): Record<string, unknown>;
  abstract act(uid: string, body: Act): Record<string, unknown> | null;

  view(uid: string): MiniView {
    return {
      kind: this.kind,
      host_id: this.host,
      players: [...this.players],
      score: { ...this.score },
      phase: this.phase,
      ends_at: this.endsAt,
      notice: this.notice,
      ...this.own(uid),
    };
  }
}

function themeChoice(opts: Record<string, unknown>): string {
  const theme = String(opts.theme || "aleatorio");
  if (theme !== "aleatorio" && !(theme in TEMAS)) fail("Tema desconhecido.");
  return theme;
}

/* ------------------------------------------------------------------ Impostor */
class Impostor extends Game {
  kind = "impostor" as const;
  minPlayers = 3;
  themeChoice = "aleatorio";
  mode = "sem_palavra";
  theme = "";
  word = "";
  alt = "";
  impostors = new Set<string>();
  alive: string[] = [];
  order: string[] = [];
  votes: Record<string, string | null> = {};
  result: Record<string, unknown> | null = null;
  guesser: string | null = null;
  winner = "";

  setup(opts: Record<string, unknown>) {
    this.themeChoice = themeChoice(opts);
    this.mode = opts.mode === "palavra_diferente" ? "palavra_diferente" : "sem_palavra";
    this.newRound();
  }

  newRound() {
    this.cancelTimer();
    this.theme = this.themeChoice === "aleatorio" ? this.pick(Object.keys(TEMAS)) : this.themeChoice;
    [this.word, this.alt] = this.sample(TEMAS[this.theme].palavras, 2);
    const n = this.players.length >= 7 ? 2 : 1;
    this.impostors = new Set(this.sample(this.players, n));
    this.alive = [...this.players];
    this.order = this.sample(this.alive, this.alive.length);
    this.votes = {};
    this.phase = "talk";
    this.result = null;
    this.guesser = null;
    this.winner = "";
    this.stage++;
  }

  own(uid: string) {
    const v: Record<string, unknown> = {
      theme: TEMAS[this.theme].nome,
      theme_id: this.themeChoice,
      mode: this.mode,
      alive: [...this.alive],
      order: this.order.filter((p) => this.alive.includes(p)),
      voted: Object.keys(this.votes),
      impostor_count: this.impostors.size,
      result: this.result,
    };
    if (this.players.includes(uid) && this.phase !== "end") {
      if (this.mode === "sem_palavra") v.card = this.impostors.has(uid) ? { impostor: true } : { word: this.word };
      // no modo "palavra diferente" o impostor nem sabe que é: recebe uma parecida
      else v.card = { word: this.impostors.has(uid) ? this.alt : this.word };
    }
    if (this.phase === "guess") v.guesser = this.guesser;
    if (this.phase === "end") {
      v.word = this.word;
      v.alt = this.mode === "palavra_diferente" ? this.alt : null;
      v.impostors = [...this.impostors];
      v.winner = this.winner;
    }
    return v;
  }

  private voters() {
    return this.alive.filter((p) => this.inCall(p));
  }

  act(uid: string, body: Act) {
    const a = body.action;
    if (a === "nova") {
      if (uid !== this.host) fail("Só quem começou o jogo puxa a próxima rodada.");
      this.players = [...this.env.members()];
      if (this.players.length < this.minPlayers) fail("Precisa de pelo menos 3 pessoas na sala.");
      for (const p of this.players) this.score[p] ??= 0;
      this.newRound();
      return null;
    }
    if (a === "chute" && this.phase === "guess" && uid === this.guesser) {
      const got = norm(body.text ?? "") === norm(this.word);
      this.end(got ? "impostor" : "turma", `O impostor chutou “${(body.text ?? "").slice(0, 40)}”: ${got ? "acertou!" : "errou."}`);
      return null;
    }
    if (!this.alive.includes(uid)) fail("Você está assistindo esta rodada.");
    if (a === "votacao" && this.phase === "talk") {
      this.phase = "vote";
      this.votes = {};
      this.schedule(90, () => this.resolve());
      return null;
    }
    if (a === "voto" && this.phase === "vote") {
      const target = !body.target || body.target === "pular" ? null : body.target;
      if (target !== null && (!this.alive.includes(target) || target === uid)) fail("Voto inválido.");
      this.votes[uid] = target;
      if (this.voters().every((p) => p in this.votes)) this.resolve();
      return null;
    }
    return fail("Não dá para fazer isso agora.");
  }

  resolve() {
    this.cancelTimer();
    const tally: Record<string, number> = {};
    let skips = 0;
    for (const t of Object.values(this.votes)) {
      if (t === null) skips++;
      else tally[t] = (tally[t] ?? 0) + 1;
    }
    const top = Math.max(0, ...Object.values(tally));
    const leaders = Object.keys(tally).filter((p) => tally[p] === top);
    const out = top && leaders.length === 1 && top > skips ? leaders[0] : null;
    const votes = { ...tally };
    if (out === null) {
      this.result = { text: "Empate ou pulo: ninguém saiu. Conversem mais um pouco.", out: null, votes };
      this.phase = "talk";
      this.stage++;
      return;
    }
    const was = this.impostors.has(out);
    this.alive = this.alive.filter((p) => p !== out);
    this.result = { out, was_impostor: was, votes };
    if (was) {
      const left = this.alive.filter((p) => this.impostors.has(p));
      if (left.length) {
        this.result.text = "Era um impostor! Mas ainda tem outro por aí.";
      } else if (this.mode === "sem_palavra") {
        // pego: ainda pode roubar a vitória acertando a palavra
        this.guesser = out;
        this.phase = "guess";
        this.result.text = "Pegaram o impostor! Ele tem 30 s para chutar a palavra e roubar a vitória.";
        this.schedule(30, () => this.end("turma", "O impostor não chutou a tempo."));
        return;
      } else {
        this.end("turma", "Pegaram o impostor!");
        return;
      }
    } else {
      const innocents = this.alive.filter((p) => !this.impostors.has(p));
      const imps = this.alive.filter((p) => this.impostors.has(p));
      if (imps.length >= innocents.length) {
        this.end("impostor", "Saiu um inocente e os impostores empataram com a turma.");
        return;
      }
      this.result.text = "Era inocente! O impostor continua entre vocês.";
    }
    this.phase = "talk";
    this.votes = {};
    this.stage++;
  }

  end(winner: string, text: string) {
    this.cancelTimer();
    this.phase = "end";
    this.winner = winner;
    this.result = { ...(this.result ?? {}), text };
    const champs = winner === "impostor" ? [...this.impostors] : this.players.filter((p) => !this.impostors.has(p));
    for (const p of champs) this.score[p] = (this.score[p] ?? 0) + (winner === "impostor" ? 2 : 1);
  }
}

/* ------------------------------------------------------------------ Forca */
class Forca extends Game {
  kind = "forca" as const;
  themeChoice = "aleatorio";
  theme = "";
  secret = "";
  letters = new Set<string>();
  hits = new Set<string>();
  misses: string[] = [];
  lives = 6;
  solved = false;

  setup(opts: Record<string, unknown>) {
    this.themeChoice = themeChoice(opts);
    this.newWord();
  }

  newWord() {
    this.cancelTimer();
    this.theme = this.themeChoice === "aleatorio" ? this.pick(Object.keys(TEMAS)) : this.themeChoice;
    this.secret = this.pick(TEMAS[this.theme].palavras);
    this.letters = new Set([...norm(this.secret)].filter((c) => isAlpha(c)));
    this.hits = new Set();
    this.misses = [];
    this.lives = 6;
    this.solved = false;
    this.phase = "play";
    this.stage++;
  }

  mask() {
    return [...this.secret].map((ch) => (!isAlpha(plain(ch)) || this.hits.has(plain(ch)) ? ch : "_")).join("");
  }

  own() {
    return {
      theme: TEMAS[this.theme].nome,
      theme_id: this.themeChoice,
      mask: this.phase === "end" ? this.secret : this.mask(),
      hits: [...this.hits].sort(),
      misses: [...this.misses],
      lives: this.lives,
      solved: this.solved,
    };
  }

  act(uid: string, body: Act) {
    const a = body.action;
    if (a === "nova") {
      if (this.phase !== "end" && uid !== this.host) fail("Terminem esta palavra antes.");
      this.newWord();
      return null;
    }
    if (this.phase !== "play") fail("Esta palavra já acabou.");
    if (this.throttle(uid, 0.6)) fail("Calma, uma letra de cada vez.");
    this.join(uid);
    if (a === "letra") {
      const letter = norm(body.text ?? "");
      if (letter.length !== 1 || !isAlpha(letter)) fail("Mande uma letra só.");
      if (this.hits.has(letter) || this.misses.includes(letter)) return { repeat: true };
      if (this.letters.has(letter)) {
        this.hits.add(letter);
        this.score[uid] += [...norm(this.secret)].filter((c) => c === letter).length;
        if ([...this.letters].every((c) => this.hits.has(c))) this.win(uid, 3);
      } else {
        this.misses.push(letter);
        this.lives--;
        if (this.lives <= 0) this.lose();
      }
      return null;
    }
    if (a === "palavra") {
      if (norm(body.text ?? "").replace(/ /g, "") === norm(this.secret).replace(/ /g, "")) {
        this.win(uid, 3 + [...this.letters].filter((c) => !this.hits.has(c)).length);
        this.hits = new Set(this.letters);
      } else {
        this.lives -= 2;
        this.notice = "Chute errado custa 2 vidas.";
        if (this.lives <= 0) this.lose();
      }
      return null;
    }
    return fail("Ação desconhecida.");
  }

  win(uid: string, points: number) {
    this.score[uid] += points;
    this.solved = true;
    this.phase = "end";
  }

  lose() {
    this.lives = 0;
    this.phase = "end";
  }
}

/* ------------------------------------------------------------------ Quina */
class Quina extends Game {
  kind = "quina" as const;
  static TRIES = 6;
  streak = 0;
  best = 0;
  secret = "";
  rows: { by: string; word: string; marks: number[] }[] = [];
  solved = false;

  setup() {
    this.streak = 0;
    this.best = 0;
    this.newWord();
  }

  newWord() {
    this.cancelTimer();
    this.secret = this.pick(QUINA);
    this.rows = [];
    this.solved = false;
    this.phase = "play";
    this.stage++;
  }

  own() {
    return {
      rows: this.rows.map((r) => ({ ...r, marks: [...r.marks] })),
      tries: Quina.TRIES,
      streak: this.streak,
      best: this.best,
      solved: this.solved,
      word: this.phase === "end" ? this.secret : null,
    };
  }

  act(uid: string, body: Act) {
    if (body.action === "pular") {
      if (uid !== this.host) fail("Só quem começou pode pular a palavra.");
      this.streak = 0;
      this.phase = "end";
      this.schedule(3, () => this.newWord());
      return null;
    }
    if (body.action !== "chute") fail("Ação desconhecida.");
    if (this.phase !== "play") fail("Espere a próxima palavra.");
    if (this.throttle(uid, 1.0)) fail("Calma, um chute por vez.");
    const word = norm(body.text ?? "").replace(/ /g, "");
    if (word.length !== 5 || !isAlpha(word)) fail("A palavra tem 5 letras.");
    if (this.rows.some((r) => r.word === word)) fail("Essa já foi.");
    this.join(uid);
    const m = marks(word, this.secret);
    this.rows.push({ by: uid, word, marks: m });
    if (m.every((x) => x === 2)) {
      this.solved = true;
      this.score[uid] += Math.max(1, Quina.TRIES + 1 - this.rows.length);
      this.streak++;
      this.best = Math.max(this.best, this.streak);
      this.phase = "end";
      this.schedule(5, () => this.newWord());
    } else if (this.rows.length >= Quina.TRIES) {
      this.streak = 0;
      this.phase = "end";
      this.schedule(6, () => this.newWord());
    }
    return null;
  }
}

export type MiniGame = Impostor | Forca | Quina;

/** Cria a partida com quem está na sala agora. Lança MiniError com o motivo se não der. */
export function createGame(kind: string, host: string, opts: Record<string, unknown>, env: Env): MiniGame {
  const players = env.members();
  const g = kind === "impostor" ? new Impostor(host, players, env) : kind === "forca" ? new Forca(host, players, env) : kind === "quina" ? new Quina(host, players, env) : null;
  if (!g) return fail("Esse jogo não roda na sala rápida.");
  if (players.length < g.minPlayers) fail(`Precisa de pelo menos ${g.minPlayers} pessoas na sala.`);
  g.setup(opts);
  return g;
}
