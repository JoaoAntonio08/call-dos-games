/* Aviso do sistema (fora da tela do app). No PC basta `new Notification`. No Android isso dá erro: lá o navegador só
 * aceita aviso mandado pelo service worker, então este é o caminho do celular (e a reserva, se o do PC falhar). */
export type SystemAlert = { title: string; body: string; tag: string; path: string; phone?: PhoneAlert };
/** Como o mesmo aviso aparece no celular: igual ao que chega com o app fechado (ver public/sw.js). */
export type PhoneAlert = {
  title?: string;
  body?: string;
  from: { name: string; avatar?: string | null; accent?: string | null };
  mute?: { id: string; what: "canal" | "conversa"; api: string };
};

export type AlertPermission = NotificationPermission | "sem-suporte";

export function alertPermission(): AlertPermission {
  return typeof window !== "undefined" && "Notification" in window ? Notification.permission : "sem-suporte";
}

/** Pede ao service worker para mostrar. false: é uma versão antiga dele, que não responde. */
function askWorker(sw: ServiceWorker, alert: unknown): Promise<boolean> {
  return new Promise((ok) => {
    const ch = new MessageChannel();
    const t = setTimeout(() => ok(false), 4500); // a foto pode levar até 3 s
    ch.port1.onmessage = (e) => {
      clearTimeout(t);
      ch.port1.close();
      ok(e.data === true);
    };
    sw.postMessage({ type: "cdg:mostrar", alert }, [ch.port2]);
  });
}

async function viaWorker(a: SystemAlert): Promise<boolean> {
  if (!("serviceWorker" in navigator)) return false;
  await navigator.serviceWorker.register("/sw.js");
  const reg = await navigator.serviceWorker.ready;
  const { phone, path, ...base } = a;
  if (phone && reg.active && (await askWorker(reg.active, { ...base, ...phone, url: path, silent: true }))) return true;
  // mesma tag: se o outro chegar atrasado, este é trocado, não repetido
  await reg.showNotification(a.title, { body: a.body, tag: a.tag, silent: true, icon: "/icons/icon-192.png", badge: "/icons/aviso-96.png", data: { url: a.path } });
  return true;
}

/** Mostra o aviso e diz se conseguiu; sem permissão ou sem suporte devolve false (aí vale o pop-up do app). */
export async function systemAlert(a: SystemAlert, mobile: boolean, onOpen: (path: string) => void): Promise<boolean> {
  if (alertPermission() !== "granted") return false;
  if (!mobile) {
    try {
      const n = new Notification(a.title, { body: a.body, tag: a.tag, silent: true });
      n.onclick = () => {
        window.focus();
        onOpen(a.path);
        n.close();
      };
      return true;
    } catch {
      /* este navegador só aceita pelo service worker */
    }
  }
  try {
    return await viaWorker(a);
  } catch {
    return false;
  }
}
