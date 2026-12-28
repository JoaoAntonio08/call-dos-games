/**
 * De quem é a inscrição dos avisos com o app fechado.
 * O navegador guarda uma só, e ela continua lá quando a pessoa troca de conta. Por isso quem manda é o servidor:
 * ele só atualiza sozinho a inscrição que a própria conta ligou. Qualquer outra é desfeita aqui, e a pessoa liga de novo se quiser.
 */
export interface Sub {
  unsubscribe(): Promise<boolean>;
}

/** Manda a inscrição. Devolve false quando o servidor diz que esta conta não autorizou. */
export type SendSub<S extends Sub> = (sub: S, optIn: boolean) => Promise<boolean>;

/** Uma operação por vez: ligar, sincronizar e sair não podem se cruzar. */
let queue: Promise<unknown> = Promise.resolve();
export function oneAtATime<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn, fn);
  queue = run.catch(() => {});
  return run;
}

/** Ao abrir o app ou mudar um silêncio: atualiza se for desta conta; se não for, desliga neste navegador. */
export async function refreshSub<S extends Sub>(sub: S | null, send: SendSub<S>): Promise<boolean> {
  if (!sub) return false;
  if (await send(sub, false)) return true;
  await sub.unsubscribe();
  return false;
}

/** A pessoa ligou o botão. O que sobrou de outra conta é desfeito antes, para o endereço antigo parar de funcionar. */
export async function turnOnSub<S extends Sub>(old: S | null, subscribe: () => Promise<S>, send: SendSub<S>): Promise<void> {
  if (await refreshSub(old, send)) return;
  const fresh = await subscribe();
  try {
    await send(fresh, true);
  } catch (e) {
    // sem o servidor saber, a inscrição ficaria solta no navegador
    await fresh.unsubscribe().catch(() => false);
    throw e;
  }
}
