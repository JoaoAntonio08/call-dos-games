"use client";

import { cardLookOf, nameStyle, ringClass } from "@/lib/badges";
import type { Me } from "@/lib/types";
import { Avatar } from "./bits";
import { BadgeRow } from "./badges";
import { NameBadges, ProfileEffect, ShowPlates } from "./flair";
import { CardBanner, ThemeSong } from "./profile";
import { ServerTag } from "./estilo-cargo";

/** Prévia do cartão de perfil (a mesma em Perfil e em Conquistas → Equipar). */
export function CardPreview({ user: u, song = false }: { user: Me; song?: boolean }) {
  const look = cardLookOf(u);
  const top = look.fullImage ? 132 : 100;
  return (
    <div className="relative overflow-hidden rounded-[18px] bg-cocoa-0" style={{ ["--dot-ring" as string]: look.ring ?? "var(--color-cocoa-0)", background: look.bg }}>
      <CardBanner user={u} height={top} />
      <ProfileEffect id={u.flair?.effect} />
      <div className="relative" style={{ height: top }}>
        {song && u.theme_song && <ThemeSong key={u.theme_song.video_id + u.theme_song.start} song={u.theme_song} autoplay={false} />}
      </div>
      <div className="relative px-4 pb-4">
        <span className={`-mt-10 inline-block rounded-full p-1.5 ${ringClass(u)}`} style={{ background: look.ring ?? "var(--color-cocoa-0)" }}>
          <Avatar name={u.display_name} avatar={u.avatar} accent={u.accent} size={72} status={u.status} play deco={u.flair?.deco} />
        </span>
        <BadgeRow user={u} className="mt-1" />
        <ShowPlates user={u} className="mt-2" />
        <div className={`relative mt-2 rounded-[14px] p-3 ${look.panel}`}>
          <p className={`relative font-display text-[22px] font-semibold leading-tight ${nameStyle(u).className}`} style={{ ...nameStyle(u).style, color: u.name_color || undefined }}>
            {u.display_name || " "}
            <NameBadges user={u} card className="mb-1 ml-2" />
          </p>
          <p className="flex flex-wrap items-center gap-x-1.5 text-[13px] text-oat/55">
            <span>
              @{u.username}
              {u.pronouns && ` · ${u.pronouns}`}
            </span>
            <ServerTag tag={u.tag} />
          </p>
          {u.custom_status && <p className="mt-2 text-[13px]">{u.custom_status}</p>}
          {u.bio && <p className="mt-2 whitespace-pre-wrap border-t border-oat/[0.08] pt-2 text-[13px] text-oat/80">{u.bio}</p>}
        </div>
      </div>
    </div>
  );
}
