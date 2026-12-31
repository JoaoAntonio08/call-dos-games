/* Call dos Games: avisos (Web Push e os do app em segundo plano). Não guarda páginas: o único cache são os
 * silêncios tocados no aviso, até o app abrir e anotar. */
const NOTES = "cdg-avisos";
const NOTE = "/silencios-do-aviso";
const APP_ICON = "/icons/icon-192.png";
const BADGE = "/icons/aviso-96.png"; // branco e transparente: o Android usa só o contorno
const MUTE_HOURS = 8;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

const windows = () => self.clients.matchAll({ type: "window", includeUncontrolled: true });
// só caminho do próprio site ("//outro.site" e "/\\outro" levariam para fora)
const safePath = (url) => (typeof url === "string" && /^\/(?![\/\\])/.test(url) ? url : "/app");

/** A foto de quem mandou, redonda; sem foto (ou sem internet), a inicial na cor da pessoa. */
async function face(from) {
  if (!from || !from.name) return APP_ICON;
  try {
    const size = 192;
    const canvas = new OffscreenCanvas(size, size);
    const g = canvas.getContext("2d");
    g.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
    g.clip();
    g.fillStyle = "#5865f2";
    if (/^#[0-9a-f]{6}$/i.test(from.accent || "")) g.fillStyle = from.accent;
    g.fillRect(0, 0, size, size);
    const photo = from.avatar
      ? await fetch(from.avatar, { signal: AbortSignal.timeout(3000) })
          .then((r) => (r.ok ? r.blob() : null))
          .then((b) => b && createImageBitmap(b))
          .catch(() => null)
      : null;
    if (photo) {
      const k = Math.max(size / photo.width, size / photo.height);
      g.drawImage(photo, (size - photo.width * k) / 2, (size - photo.height * k) / 2, photo.width * k, photo.height * k);
    } else {
      g.fillStyle = "#fff";
      g.font = "600 96px sans-serif";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText([...from.name.trim()][0]?.toUpperCase() || "?", size / 2, size / 2 + 6);
    }
    const blob = await canvas.convertToBlob({ type: "image/png" });
    return await new Promise((ok, no) => {
      const r = new FileReader();
      r.onload = () => ok(r.result);
      r.onerror = no;
      r.readAsDataURL(blob);
    });
  } catch {
    return from.avatar || APP_ICON; // navegador sem OffscreenCanvas
  }
}

/** d: { title, body, tag, url, from?: {name, avatar, accent}, mute?: {id, what: "canal"|"conversa", api}, silent? } */
async function show(d) {
  const mute = d.mute && /^\d{1,20}$/.test(d.mute.id) && /^https?:\/\//.test(d.mute.api) ? d.mute : null;
  const what = mute && mute.what === "conversa" ? "conversa" : "canal";
  await self.registration.showNotification(d.title || "Call dos Games", {
    body: d.body || "",
    tag: d.tag || "cdg",
    icon: await face(d.from),
    badge: BADGE,
    silent: d.silent === true,
    actions: mute
      ? [
          { action: "abrir", title: what === "conversa" || (d.tag || "").startsWith("msg-") ? "Abrir conversa" : "Abrir call" },
          { action: "silenciar", title: `Silenciar ${what}` },
        ]
      : [],
    data: { url: safePath(d.url), mute },
  });
}

self.addEventListener("push", (e) => {
  let d = {};
  try {
    d = e.data ? e.data.json() : {};
  } catch {
    d = { title: "Call dos Games", body: e.data ? e.data.text() : "" };
  }
  e.waitUntil(
    windows().then((open) => {
      // com o app aberto e na frente, quem avisa é o próprio app
      if (open.some((c) => c.visibilityState === "visible")) return;
      return show(d);
    }),
  );
});

// app em segundo plano: ele pede para mostrar o aviso com a mesma cara
self.addEventListener("message", (e) => {
  const port = e.ports[0];
  if (!e.data || e.data.type !== "cdg:mostrar" || !port) return;
  e.waitUntil(
    show(e.data.alert).then(
      () => port.postMessage(true),
      () => port.postMessage(false),
    ),
  );
});

/** Silencia por algumas horas com o app fechado: avisa o servidor e deixa anotado para o app. */
async function silence(mute) {
  let until = Date.now() + MUTE_HOURS * 3600_000;
  let saved = false;
  try {
    const sub = await self.registration.pushManager.getSubscription();
    if (sub) {
      const r = await fetch(`${mute.api}/push/silenciar`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ endpoint: sub.endpoint, auth: sub.toJSON().keys.auth, channel_id: mute.id }),
        signal: AbortSignal.timeout(8000),
      });
      if (r.ok) {
        until = (await r.json()).until || until;
        saved = true;
      }
    }
  } catch {
    /* sem internet: fica só a anotação */
  }
  const box = await caches.open(NOTES);
  const old = await box.match(NOTE);
  const notes = old ? await old.json().catch(() => ({})) : {};
  notes[mute.id] = until;
  await box.put(NOTE, new Response(JSON.stringify(notes)));
  const open = await windows();
  for (const c of open) c.postMessage({ type: "cdg:silenciou" });
  const name = mute.what === "conversa" ? "Conversa em silêncio" : "Canal em silêncio";
  const tag = `silencio-${mute.id}`;
  await self.registration.showNotification(name, {
    body: saved || open.length ? `Por ${MUTE_HOURS} horas. Dá para tirar em Configurações → Notificações.` : "Sem conexão agora. Abra o app para valer.",
    tag,
    icon: APP_ICON,
    badge: BADGE,
    silent: true,
    data: { url: "/app" },
  });
  if (!saved && !open.length) return;
  await new Promise((ok) => setTimeout(ok, 5000));
  for (const n of await self.registration.getNotifications({ tag })) n.close();
}

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const data = e.notification.data || {};
  if (e.action === "silenciar" && data.mute) return e.waitUntil(silence(data.mute));
  const url = data.url || "/app";
  e.waitUntil(
    windows().then((open) => {
      for (const c of open) {
        if ("focus" in c) {
          // com o app já aberto, ele mesmo troca de conversa: recarregar a página derrubaria a call
          if (new URL(c.url).pathname.startsWith("/app")) c.postMessage({ type: "cdg:abrir", url });
          else c.navigate(url).catch(() => {});
          return c.focus();
        }
      }
      return self.clients.openWindow(url);
    }),
  );
});
