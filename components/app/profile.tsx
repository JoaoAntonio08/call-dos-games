"use client";

import { bannerClass, nameStyle, ringClass, themeBgOf } from "@/lib/badges";
import { BadgeRow, Plate } from "./badges";
import { ProfileEffect } from "./flair";
import { SteamCard } from "./integracoes";
import { useEffect, useState } from "react";
import { MessageCircle, Pencil, UserCheck, UserPlus } from "lucide-react";
import { api, errorText } from "@/lib/api";
import { useStore, usePresence, useClient } from "@/lib/store";
import { closeProfile, openModal, toast, useUI } from "@/lib/ui";
import { sinceOf } from "@/lib/format";
import { withServerLook, type Relation, type User } from "@/lib/types";
import { ServerStory } from "./perfil-servidor";
import { ListeningCard } from "./ouvindo";
import { AnimImg, Avatar, Popover, statusLabel } from "./bits";
import { useOpenDm } from "./friends";
import { InviteToPlay, InviteToStream } from "./hype";
import { ServerTag } from "./estilo-cargo";

type Full = User & {
  relation: Relation;
  mutual_servers: { id: string; name: string }[];
  /** troféus de zoeira do Fantasy, nos servidores em comum */
  fantasy_trophies?: { key: string; emoji: string; name: string; rule: string; count: number }[];
};

/** Cartão de perfil: banner, foto (animada aqui sempre), frase, bio e ações. */
export function ProfilePopover() {
  const profile = useUI((s) => s.profile);
  const me = useStore((s) => s.me);
  const cached = useStore((s) => (profile ? s.users[profile.id] : undefined));
  const status = usePresence(profile?.id);
  const client = useClient(profile?.id);
  const servers = useStore((s) => s.servers);
  // o perfil completo vale só para quem ele é (trocar de pessoa não mostra o da anterior)
  const [loaded, setLoaded] = useState<{ id: string; data: Full } | null>(null);
  const full = loaded && loaded.id === profile?.id ? loaded.data : null;
  const openDm = useOpenDm();

  useEffect(() => {
    if (!profile) return;
    let alive = true;
    api<Full>(`/users/${profile.id}`)
      .then((u) => alive && setLoaded({ id: profile.id, data: u }))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [profile]);

  if (!profile) return null;
  const isMe = profile.id === me?.id;
  const base: User | undefined = isMe ? me! : (cached ?? full ?? undefined);
  if (!base) return null;
  const member = profile.serverId ? servers[profile.serverId]?.members.find((m) => m.user.id === base.id) : undefined;
  // dentro de um servidor, vale o visual que a pessoa montou para aquela turma
  const u = withServerLook(base, member);
  const relation = isMe ? "self" : full?.relation;
  const accent = u.accent || "#5865f2";
  const themeBg = themeBgOf(u);

  async function addFriend() {
    try {
      const r = await api<{ relation: Relation }>("/friends", { json: { username: u!.username } });
      setLoaded((l) => (l ? { ...l, data: { ...l.data, relation: r.relation } } : l));
      toast(r.relation === "friends" ? "Agora vocês são amigos." : "Pedido de amizade enviado.");
    } catch (e) {
      toast(errorText(e));
    }
  }

  return (
    <Popover anchor={profile.rect} onClose={closeProfile} side="right" className="w-[320px]">
      <div className="relative overflow-hidden rounded-[18px] bg-cocoa-0" style={{ ["--dot-ring" as string]: themeBg ? (u.theme[0] ?? "var(--color-cocoa-0)") : "var(--color-cocoa-0)", background: themeBg }}>
        <ProfileEffect id={u.flair?.effect} />
        {/* banner: imagem ou faixa na cor do perfil */}
        <div className={`relative h-[112px] ${bannerClass(u)}`} style={{ background: themeBg ? "transparent" : `color-mix(in srgb, ${accent} 65%, #18191c)` }}>
          {u.banner && <AnimImg media={u.banner} alt="" className="size-full object-cover" play />}
        </div>
        <div className="relative px-4 pb-4">
          <div className="-mt-11 flex items-end justify-between">
            <span className={`rounded-full p-1.5 ${ringClass(u)}`} style={{ background: themeBg ? u.theme[0] : "var(--color-cocoa-0)" }}>
              <Avatar name={u.display_name} avatar={u.avatar} accent={accent} size={80} status={status} client={client} play deco={u.flair?.deco} />
            </span>
            {member && member.role !== "member" && (
              <span className="mb-2 rounded-full bg-cocoa-3 px-2.5 py-1 text-[11.5px] font-semibold text-oat/70">{member.role === "owner" ? "Dono do servidor" : "Admin"}</span>
            )}
          </div>
          <BadgeRow user={u} className="mt-2" />
          {!!full?.fantasy_trophies?.length && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {full.fantasy_trophies.map((t) => (
                <span key={t.key} title={`Fantasy · ${t.rule}`} className="flex items-center gap-1 rounded-full bg-[#ffd24a]/10 px-2 py-0.5 text-[12px] font-semibold text-[#ffd98a] ring-1 ring-[#ffd24a]/15">
                  <span aria-hidden>{t.emoji}</span> {t.name}
                  {t.count > 1 && <span className="text-[#ffd98a]/60">×{t.count}</span>}
                </span>
              ))}
            </div>
          )}
          <Plate id={u.flair?.plate} className="mt-2" />
          <div className={`mt-2 rounded-[14px] p-3.5 ${themeBg ? "bg-black/40 backdrop-blur-sm" : "bg-cocoa-2"}`}>
            <p className={`font-display text-[24px] font-semibold leading-tight ${nameStyle(u).className}`} style={{ ...nameStyle(u).style, color: u.name_color || undefined }}>
              {member?.nickname || u.display_name}
            </p>
            <p className="flex flex-wrap items-center gap-x-1.5 text-[13.5px] text-oat/55">
              <span>
                @{u.username}
                {u.pronouns && <span> · {u.pronouns}</span>}
              </span>
              <ServerTag tag={u.tag} />
            </p>
            {member && profile.serverId && <ServerStory serverId={profile.serverId} userId={u.id} part="selos" />}
            {(u.custom_status || status !== "offline") && (
              <p className="mt-2 text-[13.5px] text-oat/80">
                {u.custom_status || statusLabel(status)}
              </p>
            )}
            {u.bio && (
              <>
                <div className="my-3 h-px bg-oat/[0.08]" />
                <p className="label mb-1.5 text-oat/40">Sobre</p>
                <p className="whitespace-pre-wrap text-[13.5px] leading-relaxed text-oat/85">{u.bio}</p>
              </>
            )}
            {member && profile.serverId && <ServerStory serverId={profile.serverId} userId={u.id} part="linha" />}
            <div className="my-3 h-px bg-oat/[0.08]" />
            <p className="label mb-1 text-oat/40">Na turma desde</p>
            <p className="text-[13.5px] text-oat/80">{sinceOf(u.created_at)}</p>
            {!isMe && !u.bot && <InviteToPlay userId={u.id} name={u.display_name} />}
            {!isMe && !u.bot && <InviteToStream userId={u.id} name={u.display_name} />}
            <ListeningCard userId={u.id} />
            <SteamCard userId={u.id} />
            {full && full.mutual_servers.length > 0 && !isMe && (
              <p className="mt-2 text-[12.5px] text-oat/50">
                {full.mutual_servers.length === 1 ? "Servidor em comum: " : `${full.mutual_servers.length} servidores em comum: `}
                {full.mutual_servers.map((s) => s.name).join(", ")}
              </p>
            )}
          </div>

          <div className="mt-3 flex gap-2">
            {isMe ? (
              <button type="button" onClick={() => openModal({ kind: "settings", tab: "perfil" })} className="btn-quiet flex h-10 flex-1 items-center justify-center gap-2 text-[14px]">
                <Pencil className="size-4" /> Editar perfil
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => {
                    closeProfile();
                    void openDm(u.id);
                  }}
                  className="btn-ember flex h-10 flex-1 items-center justify-center gap-2 text-[14px]"
                >
                  <MessageCircle className="size-4" /> Mensagem
                </button>
                {relation === "none" || relation === "incoming" ? (
                  <button type="button" onClick={() => void addFriend()} title={relation === "incoming" ? "Aceitar pedido" : "Adicionar amigo"} className="btn-quiet grid h-10 w-11 place-items-center">
                    <UserPlus className="size-4" />
                  </button>
                ) : relation === "friends" ? (
                  <span title="Vocês são amigos" className="grid h-10 w-11 place-items-center rounded-[12px] bg-moss/15 text-moss">
                    <UserCheck className="size-4" />
                  </span>
                ) : relation === "outgoing" ? (
                  <span className="grid h-10 place-items-center rounded-[12px] bg-cocoa-3 px-3 text-[12px] text-oat/55">Pedido enviado</span>
                ) : null}
              </>
            )}
          </div>
        </div>
      </div>
    </Popover>
  );
}
