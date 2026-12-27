import assert from "node:assert/strict";
import test from "node:test";

import { addDays, addMonths, hexToHsv, hsvToHex, monthGrid, parseDay, parseHex, parseTime, showDay, splitDateTime, todayKey } from "../lib/datas-cores.ts";

test("dias: virada de mês, de ano e bissexto", () => {
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(addDays("2028-03-01", -1), "2028-02-29");
  assert.equal(addMonths("2027-01-31", 1), "2027-02-28");
  assert.equal(addMonths("2026-12-15", 1), "2027-01-15");
  assert.equal(addMonths("2027-01-31", -2), "2026-11-30");
  assert.equal(parseDay("2027-02-29"), null);
  assert.equal(parseDay(""), null);
  assert.equal(todayKey(new Date(2026, 11, 27, 23, 59)), "2026-12-27");
  assert.equal(showDay("2027-01-01"), "01/01/2027");
});

test("calendário: 42 dias seguidos, começa no domingo e tem o mês inteiro", () => {
  for (const [y, m] of [[2026, 2], [2026, 12], [2028, 2], [2027, 8]]) {
    const g = monthGrid(y, m);
    assert.equal(g.length, 42);
    assert.equal(new Date(`${g[0]}T00:00:00Z`).getUTCDay(), 0);
    for (let i = 1; i < 42; i++) assert.equal(g[i], addDays(g[i - 1], 1));
    assert.equal(g.filter((d) => parseDay(d)![1] === m).length, new Date(Date.UTC(y, m, 0)).getUTCDate());
  }
});

test("hora digitada de vários jeitos", () => {
  for (const [a, b] of [["21:00", "21:00"], ["9:5", "09:05"], ["0905", "09:05"], ["21h30", "21:30"], ["21h", "21:00"], ["7", "07:00"]]) assert.equal(parseTime(a), b, a);
  for (const a of ["24:00", "12:60", "abc", "", "123"]) assert.equal(parseTime(a), null, a);
  assert.deepEqual(splitDateTime("2027-01-01T21:00"), ["2027-01-01", "21:00"]);
  assert.deepEqual(splitDateTime(""), ["", ""]);
});

test("cor: ida e volta sem mudar nada", () => {
  for (let n = 0; n < 0xffffff; n += 4099) {
    const hex = `#${n.toString(16).padStart(6, "0")}`;
    assert.equal(hsvToHex(hexToHsv(hex)), hex);
  }
  assert.equal(parseHex("ABC"), "#aabbcc");
  assert.equal(parseHex("#58"), null);
});
