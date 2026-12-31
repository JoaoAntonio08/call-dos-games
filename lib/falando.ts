// Quem está falando muda várias vezes por segundo. Fica fora do estado da call de propósito:
// assim só o anel verde de quem falou é redesenhado, e não a tela toda (com a live em cima).
import { create } from "zustand";

interface Falando {
  ids: ReadonlySet<string>;
}

export const useFalando = create<Falando>(() => ({ ids: new Set<string>() }));

export function sameSet(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  if (a.size !== b.size) return false;
  for (const x of a) if (!b.has(x)) return false;
  return true;
}

export function setFalando(ids: ReadonlySet<string>) {
  if (!sameSet(useFalando.getState().ids, ids)) useFalando.setState({ ids });
}

/** true enquanto essa pessoa fala; quem usa só é redesenhado quando ela começa ou para. */
export const useIsSpeaking = (id: string | undefined) => useFalando((s) => !!id && s.ids.has(id));

/** Alguém da lista está falando? */
export const useAnySpeaking = (ids: string[]) => useFalando((s) => ids.some((id) => s.ids.has(id)));

type Flat = Record<string, unknown>;
const sameFlat = (a: Flat, b: Flat) => {
  const ka = Object.keys(a);
  return ka.length === Object.keys(b).length && ka.every((k) => Object.is(a[k], b[k]));
};

/** Duas fotos da call são iguais? (os avisos do LiveKit chegam aos montes, quase sempre sem mudar nada) */
export function samePeers<T extends { meta: object; net?: unknown }>(a: T[], b: T[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((x, i) => {
    const y = b[i];
    const { meta: mx, net: nx, ...rx } = x;
    const { meta: my, net: ny, ...ry } = y;
    return sameFlat(rx, ry) && sameFlat(mx as Flat, my as Flat) && JSON.stringify(nx) === JSON.stringify(ny);
  });
}
