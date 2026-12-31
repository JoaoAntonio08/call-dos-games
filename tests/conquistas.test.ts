import assert from "node:assert/strict";
import test from "node:test";
import { albumOf, nearest, place, placesOf } from "../lib/conquistas.ts";
import type { Achievements, ShowItem } from "../lib/types.ts";

const names = (l: ShowItem[]) => l.map((x) => `${x.mode}:${x.plate}`);

test("equipar: cada lugar guarda o seu, e nos destaques a mesma troca de lugar em vez de repetir", () => {
  let l: ShowItem[] = [];
  l = place(l, "d0", "live");
  l = place(l, "d1", "crowd");
  l = place(l, "placa", "live");
  l = place(l, "selo", "ouvido");
  assert.deepEqual(names(l), ["destaque:live", "destaque:crowd", "placa:live", "selo:ouvido"]);
  assert.deepEqual(names(place(l, "d0", "crowd")).slice(0, 2), ["destaque:crowd", "destaque:live"]);
  assert.deepEqual(names(place(l, "placa", "crowd")).slice(2), ["placa:crowd", "selo:ouvido"]);
  assert.deepEqual(names(place(l, "selo", null)), ["destaque:live", "destaque:crowd", "placa:live"]);
  assert.equal(placesOf(l).d[2], null);
});

test("quase lá: uma por trilha, da mais perto para a mais longe, sem as completas", () => {
  const track = (id: string, value: number, ...at: number[]) => ({ id, name: id, unit: "h", value, max: at.at(-1)!, steps: at.map((n) => ({ at: n, reward: `${id}:${n}`, label: "", unlocked: value >= n })) });
  const near = nearest({ tracks: [track("a", 1, 10), track("b", 24, 5, 25), track("c", 9, 3)] } as unknown as Achievements);
  assert.deepEqual(near.map((n) => n.step.reward), ["b:25", "a:10"]);
});

test("álbum: junta o item e o selo do mesmo ano, e ano novo vem antes", () => {
  const a = albumOf({
    when: { "caca:natal-2026": "2026-12-24", "caca:dia-gamer-2027": "2027-08-29", ouvido: "2026-01-01" },
    selos: [{ event: "natal", year: 2026, at: "2026-12-25" }, { event: "mulher", year: 2027, at: "2027-03-08" }, { event: "nao-existe", year: 2027, at: "2027-03-08" }],
  });
  assert.deepEqual([...a.keys()], [2027, 2026]);
  assert.deepEqual(a.get(2026)!.map((s) => [s.event, s.item, s.badge]), [["natal", true, true]]);
  assert.deepEqual(a.get(2027)!.map((s) => [s.event, s.item, s.badge]), [["dia-gamer", true, false], ["mulher", false, true]]);
});
