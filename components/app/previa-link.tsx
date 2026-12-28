"use client";

import { useState } from "react";
import { ExternalLink, Play, X } from "lucide-react";
import type { Player } from "@/lib/links";
import type { Embed } from "@/lib/types";

const TINT: Record<Player["site"], string> = { YouTube: "#ff4b45", Instagram: "#e1588a", TikTok: "#4fd6d2", Spotify: "#35c66b" };

/** Vídeo ou música de um link: mostra a capa e só abre o site de fora quando a pessoa clica. */
export function PlayerCard({ url, player, embed }: { url: string; player: Player; embed?: Embed }) {
  const [on, setOn] = useState(false);
  // só a capa guardada no nosso servidor: antes do clique, nenhum site de fora fica sabendo quem abriu a conversa
  const cover = [embed?.image, embed?.thumbnail].find((i) => i?.file_id)?.url;
  const title = embed?.title || `${player.what} do ${player.site}`;
  const by = embed?.author?.name;
  const wide = !player.tall && !player.height;
  return (
    <div className="glass-soft overflow-hidden rounded-[12px]" style={{ width: on && player.tall ? 330 : 400, maxWidth: "100%" }}>
      {on ? (
        <iframe
          src={player.src}
          title={title}
          allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
          allowFullScreen
          // o YouTube exige saber de que site vem o player; vai só o endereço do app, nunca a conversa
          referrerPolicy="strict-origin-when-cross-origin"
          sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-presentation"
          className="block w-full border-0 bg-cocoa-0"
          style={player.height ? { height: player.height } : { aspectRatio: player.site === "Instagram" ? "9 / 15" : player.tall ? "9 / 16" : "16 / 9" }}
        />
      ) : cover ? (
        <button type="button" onClick={() => setOn(true)} aria-label={`Tocar: ${title}`} className="group/play relative block w-full overflow-hidden bg-cocoa-0" style={{ aspectRatio: wide || player.tall ? "16 / 9" : "2 / 1" }}>
          <img src={cover} alt="" loading="lazy" referrerPolicy="no-referrer" className="size-full object-cover" />
          <span className="absolute inset-0 grid place-items-center bg-black/15 transition-colors group-hover/play:bg-black/30">
            <span className="grid size-12 place-items-center rounded-full bg-black/65 text-white">
              <Play className="size-5 translate-x-px fill-current" aria-hidden />
            </span>
          </span>
        </button>
      ) : null}
      <div className="flex items-center gap-2.5 px-3 py-2.5">
        {!on && !cover && (
          <button type="button" onClick={() => setOn(true)} aria-label={`Abrir aqui: ${title}`} className="press grid size-10 shrink-0 place-items-center rounded-full text-white" style={{ background: `color-mix(in srgb, ${TINT[player.site]} 70%, #000)` }}>
            <Play className="size-4 translate-x-px fill-current" aria-hidden />
          </button>
        )}
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 text-[11.5px] text-oat/50">
            <span className="size-1.5 shrink-0 rounded-full" style={{ background: TINT[player.site] }} aria-hidden />
            <span className="truncate">{by ? `${player.site} · ${by}` : player.site}</span>
          </p>
          <p className="truncate text-[14px] font-semibold text-oat" title={title}>{title}</p>
        </div>
        {on && (
          <button type="button" onClick={() => setOn(false)} aria-label="Fechar o player" title="Fechar o player" className="press grid size-8 shrink-0 place-items-center rounded-[8px] text-oat/55 hover:bg-cocoa-4 hover:text-oat">
            <X className="size-4" aria-hidden />
          </button>
        )}
        <a href={url} target="_blank" rel="noopener noreferrer nofollow" aria-label={`Abrir no ${player.site}`} title={`Abrir no ${player.site}`} className="press grid size-8 shrink-0 place-items-center rounded-[8px] text-oat/55 hover:bg-cocoa-4 hover:text-oat">
          <ExternalLink className="size-4" aria-hidden />
        </a>
      </div>
    </div>
  );
}
