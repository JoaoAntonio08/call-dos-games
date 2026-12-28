// Caçada das datas: em cada data do calendário tem um item escondido no app, só com a pontinha aparecendo.
// O servidor confere a data, dá a placa e conta para a turma (backend/app/cacadas.py tem os mesmos itens).
import type { ThemedEvent } from "./efeitos";

export const HUNTS = {
  carnaval: { item: "a máscara", title: "Folião Perdido", how: "Achou a máscara do Carnaval" },
  pascoa: { item: "o ovo", title: "Caçador de Ovos", how: "Achou o ovo da Páscoa" },
  mentira: { item: "o nariz de palhaço", title: "Trouxa Oficial", how: "Caiu no 1º de abril" },
  tiradentes: { item: "o dente", title: "Banguela", how: "Achou o dente de Tiradentes" },
  trabalho: { item: "a carteira de trabalho", title: "CLT Raiz", how: "Achou a carteira de trabalho" },
  maes: { item: "o chinelo", title: "Sobrevivente do Chinelo", how: "Achou o chinelo da mãe" },
  namorados: { item: "a flecha do cupido", title: "Flechado", how: "Achou a flecha do cupido" },
  junina: { item: "o milho", title: "Rei da Espiga", how: "Achou o milho do arraiá" },
  amigo: { item: "a pulseira da amizade", title: "Parça de Fé", how: "Achou a pulseira da amizade" },
  pais: { item: "o pavê", title: "Tio do Pavê", how: "Achou o pavê do Dia dos Pais" },
  "dia-gamer": { item: "o cartucho", title: "Sopra que Pega", how: "Achou o cartucho perdido" },
  independencia: { item: "a espada", title: "Grito do Ipiranga", how: "Achou a espada da Independência" },
  criancas: { item: "o pirulito", title: "Criança Grande", how: "Achou o pirulito" },
  terror: { item: "a abóbora", title: "Borrou as Calças", how: "Achou a abóbora na Noite do Medo" },
  republica: { item: "o chapéu do marechal", title: "Marechal do Sofá", how: "Achou o chapéu do marechal" },
  natal: { item: "o saco do Papai Noel", title: "Mão no Saco", how: "Achou o saco do Papai Noel" },
  virada: { item: "a rolha", title: "Estourou Cedo", how: "Achou a rolha da virada" },
} as const;
export type HuntId = keyof typeof HUNTS;

/** "app:pascoa-2027" → "pascoa" (só datas que têm caçada). */
export function huntOf(ev: Pick<ThemedEvent, "id">): HuntId | null {
  const id = /^app:(.+)-\d{4}$/.exec(ev.id)?.[1];
  return id && Object.hasOwn(HUNTS, id) ? (id as HuntId) : null;
}

/** Onde pode estar. Só lugares que existem no PC e no celular. */
export const PLACES = ["amigos", "canais", "config:aparencia", "config:avisos", "config:loja"] as const;
export type Place = (typeof PLACES)[number];

/** O esconderijo muda de pessoa para pessoa (e de ano para ano), mas para a mesma pessoa é sempre o mesmo. */
export function hidingSpot(userId: string, eventId: string, hasServer: boolean): { place: Place; at: number } {
  let h = 2166136261;
  for (const c of `${userId}|${eventId}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 2246822519) >>> 0;
  h = (h ^ (h >>> 13)) >>> 0;
  const list = PLACES.filter((p) => hasServer || p !== "canais");
  // de 8% a 78% da largura, para não ficar colado no canto
  return { place: list[h % list.length], at: 8 + (Math.floor(h / 97) % 71) };
}
