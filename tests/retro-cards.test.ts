import assert from "node:assert/strict";
import test from "node:test";
import { cleanTitle, compare, houseCards, longTime, myCards } from "../lib/retro-cards.ts";

const song = { video_id: "x", title: "a", author: "b", value: 2 };
const none = { call_total: 0, messages: { total: 0 }, songs: [], emojis: [], call: [], games: [], star: null, me: { messages: 0, call_seconds: 0, share_seconds: 0, watch_seconds: 0, games_won: 0 } };

test("mês vazio não abre cards", () => {
  assert.deepEqual(houseCards(none), []);
  assert.deepEqual(myCards(none), []);
});
test("as músicas vêm logo depois da capa", () => {
  assert.deepEqual(houseCards({ ...none, songs: [song], call_total: 7200, call: [1, 2] }), ["capa", "musicas", "tempo", "presenca"]);
});
test("a permissão só aparece para quem ainda não ligou, e nunca com servidor antigo", () => {
  const me = { ...none.me, call_seconds: 7200 };
  assert.deepEqual(myCards({ ...none, me }), ["capa", "eu-tempo", "eu-resumo"]);
  assert.deepEqual(myCards({ ...none, me: { ...me, count_songs: false, songs: [] } }), ["capa", "eu-tempo", "eu-permissao", "eu-resumo"]);
  assert.deepEqual(myCards({ ...none, me: { ...me, count_songs: true, songs: [] } }), ["capa", "eu-tempo", "eu-resumo"]);
  assert.deepEqual(myCards({ ...none, me: { ...me, count_songs: true, songs: [song] } }), ["capa", "eu-tempo", "eu-musicas", "eu-resumo"]);
});
test("tempo e títulos", () => {
  assert.equal(longTime(2700), "45 min");
  assert.equal(longTime(12000), "3 h 20");
  assert.equal(longTime(7200), "2 h");
  assert.equal(compare(50 * 3600), "São 2 dias inteiros.");
  assert.equal(cleanTitle("Evidências (Clipe Oficial) [HD]"), "Evidências");
  assert.equal(cleanTitle("Tema (Ao Vivo)"), "Tema (Ao Vivo)");
  assert.equal(cleanTitle("(Official Video)"), "(Official Video)");
});
