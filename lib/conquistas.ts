// Contas das telas de Conquistas: o que está perto de sair, o álbum dos eventos e os lugares do perfil.
import { dateInfo } from "./eventos-app.ts";
import type { Achievements, ShowItem } from "./types";

const NEAR = 4;
/** As etapas trancadas mais perto de sair, uma por trilha. */
export function nearest(data: Pick<Achievements, "tracks">) {
  return data.tracks
    .flatMap((t) => {
      const s = t.steps.find((x) => !x.unlocked);
      return s ? [{ track: t, step: s, pct: Math.max(0, Math.min(1, t.value / s.at)) }] : [];
    })
    .sort((a, b) => b.pct - a.pct)
    .slice(0, NEAR);
}

export interface Sticker {
  event: string;
  name: string;
  icon: string;
  year: number;
  item: boolean;
  badge: boolean;
}

/** O álbum: uma figurinha por evento em que a pessoa achou o item ou ganhou o selo, separadas por ano. */
export function albumOf(data: Pick<Achievements, "when" | "selos">): Map<number, Sticker[]> {
  const map = new Map<string, Sticker>();
  const at = (event: string, year: number) => {
    const key = `${event}-${year}`;
    const info = dateInfo(event, year);
    if (!map.has(key) && info) map.set(key, { event, year, ...info, item: false, badge: false });
    return map.get(key);
  };
  for (const code of Object.keys(data.when ?? {})) {
    const m = /^caca:(.+)-(\d{4})$/.exec(code);
    const s = m && at(m[1], Number(m[2]));
    if (s) s.item = true;
  }
  for (const b of data.selos ?? []) {
    const s = at(b.event, b.year);
    if (s) s.badge = true;
  }
  const years = new Map<number, Sticker[]>();
  for (const s of [...map.values()].sort((a, b) => b.year - a.year)) years.set(s.year, [...(years.get(s.year) ?? []), s]);
  return years;
}

type Places = { d: (ShowItem | null)[]; placa: ShowItem | null; selo: ShowItem | null };
export function placesOf(items: ShowItem[]): Places {
  const d = items.filter((x) => x.mode === "destaque");
  return { d: [0, 1, 2].map((i) => d[i] ?? null), placa: items.find((x) => x.mode === "placa") ?? null, selo: items.find((x) => x.mode === "selo") ?? null };
}
/** Põe (ou tira, com null) uma conquista num lugar. Nos destaques a mesma não repete: ela muda de lugar. */
export function place(items: ShowItem[], slot: string, plate: string | null): ShowItem[] {
  const p = placesOf(items);
  if (slot === "placa" || slot === "selo") p[slot] = plate ? { plate, mode: slot } : null;
  else {
    const at = Number(slot.slice(1));
    const from = plate ? p.d.findIndex((x) => x?.plate === plate) : -1;
    if (from >= 0) p.d[from] = p.d[at];
    p.d[at] = plate ? { plate, mode: "destaque" } : null;
  }
  return [...p.d, p.placa, p.selo].filter((x): x is ShowItem => !!x);
}
