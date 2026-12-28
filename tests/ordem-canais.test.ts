import assert from "node:assert/strict";
import test from "node:test";

import { layoutOf, placeCategory, placeChannel, sectionsOf, stepCategory, stepChannel, type Section } from "../lib/ordem-canais.ts";
import type { Channel } from "../lib/types.ts";

const ch = (id: string, position: number, category_id: string | null = null, type: "text" | "voice" = "text"): Channel => ({ id, server_id: "s", type, name: id, topic: "", position, last_message_id: null, category_id });
const base = () =>
  sectionsOf({
    channels: [ch("v1", 0, null, "voice"), ch("a", 1), ch("b", 2), ch("c", 0, "k1"), ch("d", 1, "k1"), ch("vk", 0, "k2", "voice"), ch("orfao", 9, "sumiu")],
    categories: [{ id: "k2", name: "Dois", position: 1 }, { id: "k1", name: "Um", position: 0 }],
  });
const show = (s: Section[] | null) => s && s.map((x) => `${x.cat?.id ?? "-"}:${x.items.map((c) => c.id).join(",")}`).join(" ");

test("seções: soltos primeiro, texto antes de voz, categoria que sumiu vira solto", () => {
  assert.equal(show(base()), "-:a,b,orfao,v1 k1:c,d k2:vk");
});

test("mover canal: antes de outro, no fim, para outra categoria e para fora", () => {
  assert.equal(show(placeChannel(base(), "b", null, "a")), "-:b,a,orfao,v1 k1:c,d k2:vk");
  assert.equal(show(placeChannel(base(), "a", "k1", "d")), "-:b,orfao,v1 k1:c,a,d k2:vk");
  assert.equal(show(placeChannel(base(), "c", null)), "-:a,b,orfao,c,v1 k1:d k2:vk");
  assert.equal(placeChannel(base(), "a", "nao-existe"), null);
  assert.equal(placeChannel(base(), "a", null, "a"), null);
});

test("setas: andam entre os do mesmo tipo e só passam de seção quando pode", () => {
  assert.equal(show(stepChannel(base(), "b", -1)), "-:b,a,orfao,v1 k1:c,d k2:vk");
  assert.equal(show(stepChannel(base(), "a", 1)), "-:b,a,orfao,v1 k1:c,d k2:vk");
  assert.equal(stepChannel(base(), "d", 1), null);
  assert.equal(show(stepChannel(base(), "d", 1, true)), "-:a,b,orfao,v1 k1:c k2:d,vk");
  assert.equal(show(stepChannel(base(), "orfao", 1, true)), "-:a,b,v1 k1:orfao,c,d k2:vk");
  assert.equal(show(stepChannel(base(), "c", -1, true)), "-:a,b,orfao,c,v1 k1:d k2:vk");
  assert.equal(stepChannel(base(), "a", -1, true), null);
});

test("categorias: a parte sem categoria fica sempre no topo", () => {
  assert.equal(show(stepCategory(base(), "k2", -1)), "-:a,b,orfao,v1 k2:vk k1:c,d");
  assert.equal(show(placeCategory(base(), "k1")), "-:a,b,orfao,v1 k2:vk k1:c,d");
  assert.equal(stepCategory(base(), "k1", -1), null);
});

test("o que vai para o servidor tem cada canal uma vez, com a categoria certa", () => {
  const out = layoutOf(placeChannel(base(), "a", "k2")!);
  assert.deepEqual(out.categories, ["k1", "k2"]);
  assert.equal(new Set(out.channels.map((c) => c.id)).size, 7);
  assert.deepEqual(out.channels.find((c) => c.id === "a"), { id: "a", category_id: "k2" });
  assert.deepEqual(out.channels.find((c) => c.id === "orfao"), { id: "orfao", category_id: null });
});
