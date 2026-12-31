/** Silêncios tocados no botão do aviso, com o app fechado. O service worker anota; aqui o app lê e apaga. */
const NOTES = "cdg-avisos"; // os mesmos nomes de public/sw.js
const NOTE = "/silencios-do-aviso";

export async function takeNotes(): Promise<Record<string, unknown>> {
  if (typeof caches === "undefined") return {};
  try {
    const box = await caches.open(NOTES);
    const got = await box.match(NOTE);
    if (!got) return {};
    await box.delete(NOTE);
    return (await got.json()) as Record<string, unknown>;
  } catch {
    return {};
  }
}
