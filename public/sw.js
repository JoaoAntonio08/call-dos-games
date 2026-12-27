/* Call dos Games: avisos com o app fechado (Web Push). Só cuida de push; não guarda nada em cache. */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("push", (e) => {
  let d = {};
  try {
    d = e.data ? e.data.json() : {};
  } catch {
    d = { title: "Call dos Games", body: e.data ? e.data.text() : "" };
  }
  // só caminho do próprio site ("//outro.site" e "/\\outro" levariam para fora)
  const url = typeof d.url === "string" && /^\/(?![\/\\])/.test(d.url) ? d.url : "/app";
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((open) => {
      // com o app aberto e na frente, quem avisa é o próprio app
      if (open.some((c) => c.visibilityState === "visible")) return;
      return self.registration.showNotification(d.title || "Call dos Games", {
        body: d.body || "",
        tag: d.tag || "cdg",
        icon: "/icons/icon-192.png",
        badge: "/icons/icon-192.png",
        data: { url },
      });
    }),
  );
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || "/app";
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((open) => {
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
