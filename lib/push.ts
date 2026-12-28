"use client";

import { oneAtATime } from "./push-conta";

/** A inscrição deste navegador nos avisos com o app fechado, se houver. */
export async function currentSub(): Promise<PushSubscription | null> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator) || !("PushManager" in window)) return null;
  const reg = await navigator.serviceWorker.getRegistration("/sw.js");
  return reg ? reg.pushManager.getSubscription() : null;
}

/** Saiu da conta: este navegador para de receber na hora, mesmo que o servidor não responda. Nunca segura a saída por mais de 2 s. */
export function dropPush(): Promise<unknown> {
  const drop = oneAtATime(async () => {
    const sub = await currentSub();
    await sub?.unsubscribe();
    // o que já estava na tela também era da conta que saiu
    const reg = sub && (await navigator.serviceWorker.getRegistration("/sw.js"));
    if (reg) for (const n of await reg.getNotifications()) n.close();
  }).catch(() => {});
  return Promise.race([drop, new Promise((ok) => setTimeout(ok, 2000))]);
}
