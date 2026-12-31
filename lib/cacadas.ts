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
  colmeia: { item: "o pote de mel", title: "Ferroada Certeira", how: "Achou o pote de mel da Operação Colmeia" },
  eclipse: { item: "os óculos do eclipse", title: "Viu o Eclipse", how: "Achou os óculos do eclipse" },
  inverno: { item: "a chave", title: "Achou a Passagem", how: "Achou a chave da Porta do Inverno" },
  tita: { item: "a pegada", title: "Pisado pelo Titã", how: "Achou a pegada do titã" },
  reino: { item: "a moeda antiga", title: "Quebrador de Vaso", how: "Achou a moeda do Reino Perdido", deco: "reino" },
  dragoes: { item: "o ovo de dragão", title: "Domador de Sofá", how: "Achou o ovo de dragão" },
  galaxia: { item: "o cristal", title: "Piloto Sem Carteira", how: "Achou o cristal da galáxia", deco: "galaxia" },
  teias: { item: "a teia", title: "Preso no Teto", how: "Achou a teia no canto do app" },
  copa: { item: "o apito", title: "Torcida Reunida", how: "Achou o apito da Copa", deco: "copa" },
  pantano: { item: "a cebola", title: "Dono do Brejo", how: "Achou a cebola do pântano" },
  blocos: { item: "a picareta", title: "Cavou Reto", how: "Achou a picareta do Mundo em Blocos" },
  "sexta-treze": { item: "o pé de coelho", title: "Pé de Azar", how: "Achou o pé de coelho na sexta-feira 13" },
  esgoto: { item: "a fatia de pizza", title: "Rei do Bueiro", how: "Achou a pizza no bueiro" },
  amarela: { item: "a rosquinha", title: "Só Mais Uma", how: "Achou a rosquinha da Cidade Amarela" },
  gelo: { item: "o floco", title: "Coração Gelado", how: "Achou o floco do Reino de Gelo" },
  premiacao: { item: "a bola de cristal", title: "Bola de Cristal", how: "Achou a bola de cristal na noite da premiação" },
  anel: { item: "o anel velho", title: "Não Largo Esse Anel", how: "Achou o anel no caminho da montanha" },
  sotao: { item: "a chave do sótão", title: "Ouviu Atrás da Porta", how: "Achou a chave do sótão" },
  caco: { item: "o caco", title: "Colou os Cacos", how: "Achou o caco dos Mundos Quebrados" },
  portas: { item: "os três itens", title: "Mestre das Portas", how: "Achou o anel, a chave do sótão e o caco", deco: "portas" },
} as const;
export type HuntId = keyof typeof HUNTS;
/** "dia-gamer" → "caca_dia_gamer", o nome da placa */
export const plateOfHunt = (id: string) => `caca_${id.replace(/-/g, "_")}`;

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
