// Os cards da retrospectiva: quais aparecem e em que ordem. Card sem o que contar não aparece.
export interface Song {
  video_id: string;
  title: string;
  author: string;
  value: number;
}
interface Mine {
  messages: number;
  call_seconds: number;
  share_seconds: number;
  watch_seconds: number;
  games_won: number;
  /** servidor antigo não manda estes dois */
  songs?: Song[];
  count_songs?: boolean;
}
interface Data {
  call_total: number;
  messages: { total: number };
  songs: Song[];
  emojis: { emoji: string }[];
  call: unknown[];
  games: unknown[];
  star: { user: unknown } | null;
  me: Mine;
}
export type CardKind = "capa" | "tempo" | "musicas" | "presenca" | "conversa" | "jogos" | "estrela" | "eu-tempo" | "eu-musicas" | "eu-permissao" | "eu-resumo";

export function houseCards(d: Data): CardKind[] {
  const out: CardKind[] = ["capa"];
  if (d.songs.length) out.push("musicas");
  if (d.call_total >= 60) out.push("tempo");
  if (d.call.length > 1) out.push("presenca");
  if (d.messages.total) out.push("conversa");
  if (d.games.length) out.push("jogos");
  if (d.star?.user) out.push("estrela");
  return out.length > 1 ? out : [];
}

export function myCards(d: Data): CardKind[] {
  const m = d.me;
  const any = m.call_seconds >= 60 || m.messages || m.games_won || m.songs?.length;
  if (!any) return [];
  const out: CardKind[] = ["capa"];
  if (m.call_seconds >= 60) out.push("eu-tempo");
  if (m.songs?.length) out.push("eu-musicas");
  else if (m.count_songs === false) out.push("eu-permissao");
  out.push("eu-resumo");
  return out;
}

/** "3 h 20", "45 min" */
export function longTime(s: number): string {
  const m = Math.round(s / 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60}` : ""}`;
}

/** Uma comparação que ajuda a sentir o tamanho do número. */
export function compare(s: number): string {
  const h = s / 3600;
  if (h >= 48) return `São ${Math.floor(h / 24)} dias inteiros.`;
  if (h >= 4) return `Dá ${Math.floor(h / 2)} filmes seguidos.`;
  if (h >= 1.5) return "Mais ou menos uma partida de futebol, com o intervalo.";
  return "Pouco, mas valeu.";
}

/** Tira do título do vídeo o que não é nome de música. */
export function cleanTitle(t: string): string {
  const out = t
    .replace(/[([](?:[^)\]]*\b(?:official|oficial|video|vídeo|clipe|lyrics?|letra|audio|áudio|visualizer|hd|4k)\b[^)\]]*)[)\]]/gi, "")
    .replace(/\s{2,}/g, " ")
    .trim();
  return out || t;
}
