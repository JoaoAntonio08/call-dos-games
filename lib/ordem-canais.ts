/* A ordem dos canais e das categorias: a mesma conta para a barra lateral e para Configurações > Canais.
 * Nada aqui muda a lista recebida: cada função devolve a arrumação nova (ou null se não há o que mudar). */
import type { Category, Channel } from "./types";

export type Section = { cat: Category | null; items: Channel[] };

export const byPosition = (a: { position: number; id: string }, b: { position: number; id: string }) => a.position - b.position || (a.id < b.id ? -1 : 1);
/** Dentro de uma seção, texto vem antes de voz (como no Discord). */
export const typed = (items: Channel[]) => [...items.filter((c) => c.type === "text"), ...items.filter((c) => c.type === "voice")];
const idOf = (s: Section) => s.cat?.id ?? null;

/** A primeira seção é sempre a dos canais sem categoria. */
export function sectionsOf(server: { channels: Channel[]; categories?: Category[] }): Section[] {
  const cats = [...(server.categories ?? [])].sort(byPosition);
  const known = new Set(cats.map((c) => c.id));
  const channels = [...server.channels].sort(byPosition);
  return [
    { cat: null, items: typed(channels.filter((c) => !c.category_id || !known.has(c.category_id))) },
    ...cats.map((cat) => ({ cat, items: typed(channels.filter((c) => c.category_id === cat.id)) })),
  ];
}

/** Põe o canal na seção `to`, antes de `beforeId` (sem ele, no fim). */
export function placeChannel(sections: Section[], id: string, to: string | null, beforeId?: string): Section[] | null {
  const ch = sections.flatMap((s) => s.items).find((c) => c.id === id);
  if (!ch || id === beforeId || !sections.some((s) => idOf(s) === to)) return null;
  return sections.map((s) => {
    const items = s.items.filter((c) => c.id !== id);
    if (idOf(s) !== to) return { cat: s.cat, items };
    const at = beforeId ? items.findIndex((c) => c.id === beforeId) : -1;
    items.splice(at < 0 ? items.length : at, 0, { ...ch, category_id: to });
    return { cat: s.cat, items: typed(items) };
  });
}

/** Põe a categoria antes de `beforeId` (sem ele, no fim). */
export function placeCategory(sections: Section[], id: string, beforeId?: string): Section[] | null {
  const moving = sections.find((s) => s.cat?.id === id);
  if (!moving || id === beforeId) return null;
  const others = sections.filter((s) => s !== moving);
  const at = beforeId ? others.findIndex((s) => s.cat?.id === beforeId) : -1;
  others.splice(at < 0 ? others.length : at, 0, moving);
  return others;
}

/** Um passo para cima ou para baixo entre os canais do mesmo tipo. Com `cross`, na ponta passa para a seção vizinha. */
export function stepChannel(sections: Section[], id: string, step: -1 | 1, cross = false): Section[] | null {
  const at = sections.findIndex((s) => s.items.some((c) => c.id === id));
  if (at < 0) return null;
  const me = sections[at].items.find((c) => c.id === id)!;
  const same = sections[at].items.filter((c) => c.type === me.type);
  const i = same.indexOf(me);
  if (same[i + step]) return placeChannel(sections, id, idOf(sections[at]), step < 0 ? same[i - 1].id : same[i + 2]?.id);
  const next = sections[at + step];
  if (!cross || !next) return null;
  return placeChannel(sections, id, idOf(next), step > 0 ? next.items.find((c) => c.type === me.type)?.id : undefined);
}

export function stepCategory(sections: Section[], id: string, step: -1 | 1): Section[] | null {
  const cats = sections.filter((s) => s.cat);
  const i = cats.findIndex((s) => s.cat!.id === id);
  if (i < 0 || !cats[i + step]) return null;
  return placeCategory(sections, id, step < 0 ? cats[i - 1].cat!.id : cats[i + 2]?.cat!.id);
}

/** O que vai para PUT /servers/:id/layout. */
export function layoutOf(sections: Section[]) {
  return {
    categories: sections.flatMap((s) => (s.cat ? [s.cat.id] : [])),
    channels: sections.flatMap((s) => typed(s.items).map((c) => ({ id: c.id, category_id: idOf(s) }))),
  };
}
