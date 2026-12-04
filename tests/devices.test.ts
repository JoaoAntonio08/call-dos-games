import assert from "node:assert/strict";
import test from "node:test";

import { parseSavedDevices, pickSavedDevice } from "../lib/devices.ts";

const list = [
  { deviceId: "default", label: "Padrão - Alto-falantes (Realtek)" },
  { deviceId: "novo-id-fone", label: "Fone (HyperX Cloud)" },
  { deviceId: "id-caixa", label: "Alto-falantes (Realtek)" },
];

test("aparelho salvo é achado pelo nome quando o id muda ao reabrir o app", () => {
  assert.equal(pickSavedDevice({ id: "id-velho-fone", label: "Fone (HyperX Cloud)" }, list), "novo-id-fone");
  assert.equal(pickSavedDevice({ id: "id-caixa", label: "Alto-falantes (Realtek)" }, list), "id-caixa", "id igual: usa direto");
  assert.equal(pickSavedDevice({ id: "default" }, list), "default", "escolheu o padrão do Windows");
});

test("nome igual ao do 'Padrão - …' não confunde", () => {
  assert.equal(pickSavedDevice({ id: "sumiu", label: "Alto-falantes (Realtek)" }, list), "id-caixa");
});

test("aparelho desligado fica no padrão (até voltar)", () => {
  assert.equal(pickSavedDevice({ id: "sumiu", label: "Microfone USB" }, list), undefined);
  assert.equal(pickSavedDevice({ id: "sumiu" }, list), undefined, "formato antigo, sem nome");
  assert.equal(pickSavedDevice(undefined, list), undefined);
  assert.equal(pickSavedDevice({ id: "sumiu", label: "" }, [{ deviceId: "", label: "" }]), undefined, "sem permissão: nada de nome vazio");
});

test("lê o formato antigo (só id) e o novo (id + nome)", () => {
  assert.deepEqual(parseSavedDevices({ audioinput: "abc", audiooutput: { id: "x", label: "Fone" }, videoinput: 3, outro: "y" }), {
    audioinput: { id: "abc" },
    audiooutput: { id: "x", label: "Fone" },
  });
  assert.deepEqual(parseSavedDevices(null), {});
  assert.deepEqual(parseSavedDevices("lixo"), {});
});
