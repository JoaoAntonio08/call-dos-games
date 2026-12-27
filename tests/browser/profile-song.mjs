// Copie a fixture para app/test-profile-song/page.tsx numa cópia descartável e sirva o app.
// node tests/browser/profile-song.mjs <módulo playwright> <URL local> [diretório de capturas]
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const { chromium } = (await import(pathToFileURL(process.argv[2]).href)).default;
const site = new URL(process.argv[3]);
const output = process.argv[4];
assert.ok(["127.0.0.1", "localhost"].includes(site.hostname));

async function run() {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  });
  try {
    for (const width of [1440, 390]) {
      const page = await browser.newPage({ viewport: { width, height: 850 } });
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.addInitScript(() => {
        localStorage.setItem("cdg:voice", JSON.stringify({ profileSongs: false }));
        window.playerCounts = { created: 0, played: 0, destroyed: 0 };
        window.resolveYouTube = () => {
          window.YT = {
            Player: class {
              constructor(_container, opts) {
                window.playerCounts.created++;
                queueMicrotask(() => opts.events.onReady({ target: this }));
              }
              setVolume() {}
              playVideo() { window.playerCounts.played++; }
              destroy() { window.playerCounts.destroyed++; }
            },
          };
          window.onYouTubeIframeAPIReady?.();
        };
      });
      await page.route("**/*", async (route) => {
        const url = new URL(route.request().url());
        if (url.origin === site.origin) return route.continue();
        if (url.href === "https://www.youtube.com/iframe_api") {
          return route.fulfill({ contentType: "application/javascript", body: "" });
        }
        return route.abort();
      });

      await page.goto(new URL("/test-profile-song", site).href);
      const preference = page.getByRole("checkbox", { name: "Tocar temas dos perfis" });
      const song = page.getByRole("button", { name: /tema musical/ });
      await page.waitForFunction(() => document.querySelector("input[type=checkbox]")?.checked === false);
      assert.equal(await song.count(), 0);

      // Cancelar antes de a IFrame API resolver não pode criar um player tardio.
      await preference.check();
      await page.locator('script[src="https://www.youtube.com/iframe_api"]').waitFor({ state: "attached" });
      await preference.uncheck();
      await song.waitFor({ state: "detached" });
      assert.equal(await page.evaluate(async () => {
        window.resolveYouTube();
        await Promise.resolve();
        return window.playerCounts.created;
      }), 0);

      await preference.check();
      await page.waitForFunction(() => window.playerCounts.played === 1);
      await song.waitFor();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      if (output) await page.screenshot({ path: `${output}/perfil-musical-${width}.png` });
      await preference.uncheck();
      await page.waitForFunction(() => window.playerCounts.destroyed === 1);
      assert.equal(await song.count(), 0);

      await preference.check();
      await page.waitForFunction(() => window.playerCounts.played === 2);
      await page.getByRole("button", { name: "Fechar perfil" }).click();
      await page.waitForFunction(() => window.playerCounts.destroyed === 2);
      assert.deepEqual(errors, []);
      console.log(`${width}px: preferência, callback tardio, autoplay e desmontagem OK`);
      await page.close();
    }
  } finally {
    await browser.close();
  }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
