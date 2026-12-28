import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const files = ["app", "components"].flatMap((dir) =>
  (readdirSync(join(root, dir), { recursive: true }) as string[]).filter((f) => f.endsWith(".tsx")).map((f) => join(dir, f)),
);

test("nenhuma lista padrão do navegador: use <Lista>", () => {
  assert.ok(files.length > 50);
  assert.deepEqual(files.filter((f) => /<select[\s>]/.test(readFileSync(join(root, f), "utf8").replace(/\/\*[\s\S]*?\*\//g, ""))), []);
});

test("data, hora e cor usam <Quando> e <Cor>, não a janelinha do navegador", () => {
  assert.deepEqual(files.filter((f) => /<input\b[^>]*?type="(date|time|datetime-local|month|week|color)"/.test(readFileSync(join(root, f), "utf8"))), []);
});

test("toda barra de arrastar tem o estilo do app: use <Barra> ou a classe range", () => {
  const plain = files.flatMap((f) => {
    const tags = readFileSync(join(root, f), "utf8").match(/<input\b(?:(?!\/>)[\s\S])*?\/>/g) ?? [];
    return tags.filter((t) => t.includes('type="range"') && !/className=["{`\s]*range\b/.test(t)).map(() => f);
  });
  assert.deepEqual(plain, []);
});

test("cores do app ficam fora do @theme inline (senão nenhum tema consegue trocar)", () => {
  const css = readFileSync(join(root, "app/globals.css"), "utf8");
  const inline = css.match(/@theme inline \{[\s\S]*?\n\}/)?.[0] ?? "";
  assert.ok(inline && !inline.includes("--color-"));
});
