/** Links de uma mensagem que viram player ou cartão. A regra de quais contam é a mesma de backend/app/previa.py. */

import { parseYouTube } from "./use-youtube-sync.ts";

const HIDDEN = /```[\s\S]*?```|`[^`\n]+`|\|\|[\s\S]+?\|\||<https?:\/\/[^\s<>]+>/g;
const URL_RE = /https?:\/\/[^\s<]+[^\s<.,:;"')\]!?]/g;
const MAX = 3;

/** `<https://...>`, código e spoiler ficam sem prévia. */
export function linksOf(text: string): string[] {
  return [...new Set(text.replace(HIDDEN, " ").match(URL_RE) ?? [])].slice(0, MAX);
}

export interface Player {
  /** o mesmo vídeo por links diferentes tem a mesma chave */
  key: string;
  site: "YouTube" | "Instagram" | "TikTok" | "Spotify";
  what: string;
  /** página que toca aqui dentro; só abre quando a pessoa clica */
  src: string;
  /** capa que dá para mostrar sem perguntar nada ao site */
  cover?: string;
  /** em pé (Shorts, Reels, TikTok) */
  tall: boolean;
  /** altura fixa, para o que não é vídeo */
  height?: number;
}

/** Sites que tocam dentro do chat. O resto fica com o cartão de prévia, se tiver. */
export function playerOf(link: string): Player | null {
  let u: URL;
  try {
    u = new URL(link);
  } catch {
    return null;
  }
  const host = u.hostname.toLowerCase().replace(/^(www|m)\./, "");
  if (/^(music\.)?youtube(-nocookie)?\.com$|^youtu\.be$/.test(host)) {
    const v = parseYouTube(link);
    if (!v) return null;
    const tall = u.pathname.startsWith("/shorts/");
    return {
      key: `yt:${v.id}`, site: "YouTube", what: tall ? "Shorts" : "Vídeo", tall,
      src: `https://www.youtube-nocookie.com/embed/${v.id}?autoplay=1&playsinline=1&rel=0${v.start ? `&start=${v.start}` : ""}`,
      cover: `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg`,
    };
  }
  if (host === "instagram.com") {
    const m = /^\/(?:[\w.]+\/)?(reels?|p|tv)\/([\w-]{5,40})(?:\/|$)/.exec(u.pathname);
    if (!m) return null;
    const kind = m[1] === "p" ? "p" : m[1] === "tv" ? "tv" : "reel";
    return { key: `ig:${m[2]}`, site: "Instagram", what: kind === "p" ? "Publicação" : kind === "tv" ? "Vídeo" : "Reel", tall: true, src: `https://www.instagram.com/${kind}/${m[2]}/embed/` };
  }
  if (host === "tiktok.com") {
    const m = /^\/@[\w.-]+\/video\/(\d{8,25})(?:\/|$)/.exec(u.pathname);
    return m && { key: `tt:${m[1]}`, site: "TikTok", what: "Vídeo", tall: true, src: `https://www.tiktok.com/player/v1/${m[1]}?autoplay=1` };
  }
  if (host === "open.spotify.com") {
    const m = /^\/(?:intl-[a-z-]+\/)?(track|album|playlist|episode|show|artist)\/([A-Za-z0-9]{10,40})(?:\/|$)/.exec(u.pathname);
    const names: Record<string, string> = { track: "Música", album: "Álbum", playlist: "Playlist", episode: "Episódio", show: "Podcast", artist: "Artista" };
    return m && { key: `sp:${m[2]}`, site: "Spotify", what: names[m[1]], tall: false, src: `https://open.spotify.com/embed/${m[1]}/${m[2]}`, height: m[1] === "track" || m[1] === "episode" ? 152 : 352 };
  }
  return null;
}

/** Os players de um texto, sem repetir o mesmo vídeo. */
export function playersOf(text: string): { url: string; player: Player }[] {
  const seen = new Set<string>();
  return linksOf(text).flatMap((url) => {
    const player = playerOf(url);
    if (!player || seen.has(player.key)) return [];
    seen.add(player.key);
    return [{ url, player }];
  });
}

/** Página de um GIF só: a imagem aparece grande, sem cartão em volta. */
export function isGifPage(link: string): boolean {
  return /^https:\/\/(?:www\.)?(?:klipy\.com\/(?:gifs|stickers)|tenor\.com\/(?:[a-z-]{2,5}\/)?view|giphy\.com\/(?:gifs|stickers))\/./i.test(link);
}
