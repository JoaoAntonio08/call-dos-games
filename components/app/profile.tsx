"use client";

import { bannerClass, cardLookOf, nameStyle, ringClass } from "@/lib/badges";
import { BadgeRow } from "./badges";
import { BannerFxLayer } from "./banner-fx";
import { NameBadges, ProfileEffect, ShowPlates } from "./flair";
import { SteamCard } from "./integracoes";
import { useCallback, useEffect, useRef, useState } from "react";
import { MessageCircle, Music2, Pause, Pencil, Play, UserCheck, UserPlus } from "lucide-react";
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
import { EventBadges, type EventBadge } from "./selos";
import { useVoice } from "@/lib/voice";
import { loadApi } from "@/components/room/youtube-stage";
import type { YTPlayer } from "@/lib/use-youtube-sync";

type Full = User & {
  relation: Relation;
  mutual_servers: { id: string; name: string }[];
  /** o que eu anotei sobre a pessoa (só eu leio) */
  note?: string;
  /** jogos que nós dois já abrimos (só entre amigos) */
  common_games?: string[];
  /** datas em que a pessoa esteve na call com a turma */
  event_badges?: EventBadge[];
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
  const [loaded, setLoaded] = useState<{ id: string; data: Full; from: typeof profile } | null>(null);
  const full = loaded && loaded.id === profile?.id ? loaded.data : null;
  const openDm = useOpenDm();

  useEffect(() => {
    if (!profile) return;
    let alive = true;
    api<Full>(`/users/${profile.id}`)
      .then((u) => alive && setLoaded({ id: profile.id, data: u, from: profile }))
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
  const look = cardLookOf(u);
  const top = look.fullImage ? 144 : 112;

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
      <div className="relative overflow-hidden rounded-[18px] bg-cocoa-0" style={{ ["--dot-ring" as string]: look.ring ?? "var(--color-cocoa-0)", background: look.bg }}>
        <CardBanner user={u} height={top} />
        <ProfileEffect id={u.flair?.effect} />
        <div className="relative" style={{ height: top }}>
          {u.theme_song && <ThemeSong song={u.theme_song} />}
        </div>
        <div className="relative px-4 pb-4">
          <div className="-mt-11 flex items-end justify-between">
            <span className={`rounded-full p-1.5 ${ringClass(u)}`} style={{ background: look.ring ?? "var(--color-cocoa-0)" }}>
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
          <ShowPlates user={u} className="mt-2" />
          <div className={`mt-2 rounded-[14px] p-3.5 ${look.panel}`}>
            <p className={`relative font-display text-[24px] font-semibold leading-tight ${nameStyle(u).className}`} style={{ ...nameStyle(u).style, color: u.name_color || undefined }}>
              {member?.nickname || u.display_name}
              <NameBadges user={u} card className="mb-1 ml-2" />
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
            <EventBadges list={full?.event_badges} className="mt-3" />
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
            {!!full?.common_games?.length && (
              <div className="mt-3">
                <p className="label mb-1.5 text-oat/40">Jogos em comum</p>
                <p className="flex flex-wrap gap-1">
                  {full.common_games.map((g) => (
                    <span key={g} className="max-w-full truncate rounded-[7px] bg-oat/[0.07] px-2 py-0.5 text-[12.5px] text-oat/80">
                      {g}
                    </span>
                  ))}
                </p>
              </div>
            )}
            {/* só depois da resposta desta abertura: o campo não pode começar com o texto de antes */}
            {full && loaded?.from === profile && !isMe && !u.bot && <Note key={u.id} userId={u.id} initial={savingNotes.get(u.id) ?? full.note ?? ""} name={u.display_name} />}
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

const NOTE_MAX = 500;
/** anotações indo para o servidor agora: reabrir o cartão nesse meio-tempo mostra o texto novo */
const savingNotes = new Map<string, string>();

/** Anotação particular: salva sozinha ao sair do campo (ou ao fechar o cartão). */
function Note({ userId, initial, name }: { userId: string; initial: string; name: string }) {
  const [text, setText] = useState(initial);
  const [state, setState] = useState<"" | "salva" | "erro">("");
  const latest = useRef({ text: initial, saved: initial });
  const save = useCallback(async () => {
    const t = latest.current.text.trim();
    if (t === latest.current.saved.trim()) return;
    const before = latest.current.saved;
    latest.current.saved = t;
    savingNotes.set(userId, t);
    try {
      await api(`/users/${userId}/nota`, { method: "PUT", json: { text: t } });
      setState("salva");
    } catch (e) {
      latest.current.saved = before;
      setState("erro");
      toast(errorText(e));
    } finally {
      if (savingNotes.get(userId) === t) savingNotes.delete(userId);
    }
  }, [userId]);
  useEffect(() => () => void save(), [save]);
  return (
    <label className="mt-3 block">
      <span className="flex items-baseline justify-between gap-2">
        <span className="label text-oat/40">Anotação</span>
        <span className="text-[11.5px] text-oat/40" aria-live="polite">
          {state === "salva" ? "Salva" : state === "erro" ? "Não salvou" : "Só você vê"}
        </span>
      </span>
      <textarea
        value={text}
        maxLength={NOTE_MAX}
        rows={Math.min(5, Math.max(1, text.split("\n").length, Math.ceil(text.length / 38)))}
        onChange={(e) => {
          setText(e.target.value);
          setState("");
          latest.current.text = e.target.value;
        }}
        onBlur={() => void save()}
        placeholder="Toque para anotar"
        aria-label={`Anotação sobre ${name}, só você vê`}
        className="mt-1 block w-full resize-none rounded-[8px] bg-transparent px-2 py-1.5 text-[13.5px] leading-snug text-oat/85 outline-none transition-colors placeholder:text-oat/35 hover:bg-oat/[0.05] focus:bg-oat/[0.07]"
      />
    </label>
  );
}

/**
 * Banner do cartão: faixa no topo ou, conforme o estilo, a imagem inteira no alto, se dissolvendo no fundo do cartão.
 */
/** imagem inteira, na proporção dela; só as muito largas são cortadas dos lados, para não virar uma tirinha */
const NATURAL = "block h-auto min-h-[200px] w-full";
export function CardBanner({ user: u, height }: { user: User; height: number }) {
  const look = cardLookOf(u);
  const [failed, setFailed] = useState("");
  const fx = u.banner && !look.hideBanner && u.banner_fx?.style && failed !== u.banner.still ? u.banner_fx : null;
  const layer = fx && <BannerFxLayer key={u.banner!.still} src={u.banner!.still} fx={fx} onFail={() => setFailed(u.banner!.still)} />;
  if (fx && look.fullImage) {
    // o efeito cobre o cartão inteiro; embaixo, onde ficam os textos, ele some na cor ("imagem") ou fica fraquinho ("transparente")
    const mask = look.ambient ? "linear-gradient(180deg, #000 30%, rgb(0 0 0 / 0.32) 62%)" : "linear-gradient(180deg, #000 34%, rgb(0 0 0 / 0.12) 82%)";
    return (
      <>
        <span className="absolute inset-0 block overflow-hidden" style={{ background: look.ambient ? "#0b0c12" : undefined }}>
          <span className="absolute inset-0 block" style={{ maskImage: mask, WebkitMaskImage: mask }}>
            {layer}
          </span>
        </span>
        <span className="absolute inset-0" style={{ background: `radial-gradient(130% 70% at 50% 18%, transparent 45%, rgb(0 0 0 / 0.5) 100%), ${look.overlay}` }} />
      </>
    );
  }
  return (
    <>
      <span className={`absolute inset-x-0 top-0 block overflow-hidden ${look.fullImage ? "" : bannerClass(u)}`} style={{ height: look.fullImage ? "100%" : height, background: look.fullImage ? undefined : look.bannerBg }}>
        {u.banner && look.ambient && <img src={u.banner.still} alt="" aria-hidden className="absolute inset-0 size-full scale-125 object-cover blur-[28px]" draggable={false} />}
        {layer}
        {!fx && u.banner && !look.hideBanner && !look.fullImage && <AnimImg media={u.banner} alt="" className="absolute inset-0 size-full object-cover" play />}
        {u.banner && look.fullImage && (
          <span className="absolute inset-x-0 top-0 block" style={{ maskImage: "linear-gradient(180deg, #000 58%, transparent)", WebkitMaskImage: "linear-gradient(180deg, #000 58%, transparent)" }}>
            {u.banner.animated ? <AnimImg media={u.banner} alt="" natural={NATURAL} play /> : <img src={u.banner.url} alt="" className={`object-cover ${NATURAL}`} draggable={false} />}
          </span>
        )}
      </span>
      {look.fullImage && <span className="absolute inset-0" style={{ background: look.overlay }} />}
    </>
  );
}

/**
 * Tema musical: um trecho de até 1 minuto do YouTube, tocado só aqui, enquanto o cartão está aberto.
 * Quem não quer ouvir desliga em Voz e vídeo > Sons; o volume acompanha o dos sons de entrada, bem mais baixo.
 */
// música pronta do YouTube sai muito mais alta que um som de entrada: toca ao fundo, sem dar susto em quem abre o perfil
const SONG_LEVEL = 0.3;
const songVolume = (joinVolume: number) => Math.round(joinVolume * SONG_LEVEL * 100);

type ThemeSongProps = {
  song: { video_id: string; start: number; title: string };
  autoplay?: boolean;
};

export function ThemeSong(props: ThemeSongProps) {
  const { prefs } = useVoice();
  if (!prefs.profileSongs && props.autoplay !== false) return null;
  return <ThemeSongPlayer {...props} joinVolume={prefs.joinVolume ?? 0.7} />;
}

function ThemeSongPlayer({ song, autoplay = true, joinVolume }: ThemeSongProps & { joinVolume: number }) {
  const volume = useRef(songVolume(joinVolume));
  const host = useRef<HTMLDivElement>(null);
  const player = useRef<YTPlayer | null>(null);
  const [playing, setPlaying] = useState(false);
  const [wanted, setWanted] = useState(autoplay);
  useEffect(() => {
    volume.current = songVolume(joinVolume);
  }, [joinVolume]);
  useEffect(() => {
    if (!wanted || !host.current) return;
    let dead = false;
    let stop: number | undefined;
    let wait: number | undefined;
    const el = document.createElement("div");
    host.current.appendChild(el);
    // o cartão aparece primeiro e a música vem logo depois: montar o player junto dava uma travada
    const settled = new Promise<void>((ok) => {
      wait = window.setTimeout(ok, 350);
    });
    settled
      .then(() => loadApi())
      .then((YT) => {
        if (dead) return;
        player.current = new YT.Player(el, {
          width: "1",
          height: "1",
          videoId: song.video_id,
          playerVars: { autoplay: 1, controls: 0, disablekb: 1, fs: 0, rel: 0, playsinline: 1, start: song.start, end: song.start + 60, origin: window.location.origin },
          events: {
            onReady: (e) => {
              if (dead) return;
              e.target.setVolume(volume.current);
              e.target.playVideo();
            },
            onStateChange: (e) => {
              if (dead) return;
              setPlaying(e.data === 1);
              if (e.data === 0) setWanted(false);
            },
          },
        });
        // o YouTube às vezes ignora o "end": corta no minuto de qualquer jeito
        stop = window.setTimeout(() => setWanted(false), 61_000);
      })
      .catch(() => {
        if (!dead) setWanted(false);
      });
    return () => {
      dead = true;
      window.clearTimeout(wait);
      window.clearTimeout(stop);
      player.current?.destroy();
      player.current = null;
      el.remove();
      setPlaying(false);
    };
  }, [wanted, song.video_id, song.start]);
  return (
    <div className="absolute left-3 top-3 z-10 flex max-w-[calc(100%-24px)] items-center gap-1.5">
      <div ref={host} className="pointer-events-none absolute size-px overflow-hidden opacity-0" aria-hidden />
      <button
        type="button"
        onClick={() => setWanted((w) => !w)}
        aria-label={wanted ? "Parar o tema musical" : "Tocar o tema musical"}
        className="press flex min-w-0 items-center gap-1.5 rounded-full bg-black/60 py-1 pl-1.5 pr-2.5 text-[12px] font-semibold text-white hover:bg-black/75"
      >
        <span className="grid size-5 shrink-0 place-items-center rounded-full bg-white/15">{wanted ? <Pause className="size-3" /> : <Play className="size-3" />}</span>
        <Music2 className={`size-3.5 shrink-0 ${playing ? "animate-pulse" : "opacity-70"}`} aria-hidden />
        <span className="truncate">{song.title || "Tema musical"}</span>
      </button>
    </div>
  );
}
