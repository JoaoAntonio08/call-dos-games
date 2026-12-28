/* Aviso do sistema (fora da tela do app). No PC basta `new Notification`. No Android isso dá erro: lá o navegador só
 * aceita aviso mandado pelo service worker, então este é o caminho do celular (e a reserva, se o do PC falhar). */
export type SystemAlert = { title: string; body: string; tag: string; path: string };

export type AlertPermission = NotificationPermission | "sem-suporte";

export function alertPermission(): AlertPermission {
  return typeof window !== "undefined" && "Notification" in window ? Notification.permission : "sem-suporte";
}

async function viaWorker(a: SystemAlert): Promise<boolean> {
  if (!("serviceWorker" in navigator)) return false;
  await navigator.serviceWorker.register("/sw.js");
  const reg = await navigator.serviceWorker.ready;
  await reg.showNotification(a.title, { body: a.body, tag: a.tag, silent: true, icon: "/icons/icon-192.png", badge: "/icons/icon-192.png", data: { url: a.path } });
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
