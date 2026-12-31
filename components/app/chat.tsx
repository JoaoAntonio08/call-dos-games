"use client";

import { nameStyle } from "@/lib/badges";
import Link from "next/link";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { BarChart3, CalendarClock, FileText, Hourglass, Hash, MessageSquare, Forward, Mic, MoreHorizontal, Paperclip, Pencil, Phone, PhoneOff, Pin, PinOff, Plus, Reply, Search, SmilePlus, Sticker as StickerIcon, Trash2, Users, X } from "lucide-react";
import { clock as slowClock, left as slowLeft, refused as slowRefused, sent as slowSent, slowLabel } from "@/lib/modo-lento";
import { api, errorText, upload } from "@/lib/api";
import { todayBR } from "@/lib/efeitos";
import { useShownName } from "./trote";
import { idGt, loadMessages, markRead, sendMessage, sendTyping, useStore, useUser, usePresence, useClient } from "@/lib/store";
import { ask, openProfile, toast, useUI } from "@/lib/ui";
import { useVoice } from "@/lib/voice";
import { useLook, useWallImage, wallCss } from "@/lib/aparencia";
import { wallImageStyle } from "@/lib/fundo-imagem";
import { dayOf, isSameDay, sizeOf, stampOf, timeOf } from "@/lib/format";
import { withServerLook, type Attachment, type Channel, type CustomEmoji, type Dm, type Embed, type Member, type Message, type Server, type User } from "@/lib/types";
import { useTicker } from "@/components/room/media";
import { Avatar, Popover, useAnchor } from "./bits";
import { EmojiPicker, QUICK_REACTIONS, withPersonalEmojis } from "./emoji-picker";
import { HypeLine } from "./hype";
import { RoleIcon, ServerTag, roleLook } from "./estilo-cargo";
import { GifView, StickerPicker, StickerView } from "./stickers";
import { RichText, isJumbo } from "./rich-text";
import { CallStage } from "./voice-view";
import { PinsPanel, PollCard, PollDialog, ScheduleDialog, SearchPanel, VoiceNote, VoiceRecorder, isVoiceNote } from "./chat-extras";
import { NameBadges } from "./flair";
import { openMenuAt } from "./context-menu";
import { isGifPage, playerOf, playersOf } from "@/lib/links";
import { PlayerCard } from "./previa-link";
import { isSaved, loadSaved, toggleSaved } from "./salvas";

const EMPTY: Message[] = [];

export function ChatView({ channelId, server, channel, dm }: { channelId: string; server?: Server; channel?: Channel; dm?: Dm }) {
  const v = useVoice();
  const inThisCall = v.channelId === channelId;
  const callers = useStore((s) => s.voice[channelId]) ?? [];
  const other = dm?.recipients[0];
  const otherUser = useUser(other?.id) ?? other;
  const otherStatus = usePresence(other?.id);
  const otherClient = useClient(other?.id);
  const showMembers = useUI((s) => s.showMembers);
  const meId = useStore((s) => s.me?.id) ?? "";
  // painel lateral (mural ou busca) é deste canal: trocou de canal, fecha
  const [panelOf, setPanelOf] = useState<{ cid: string; kind: "pins" | "search" } | null>(null);
  const panel = panelOf?.cid === channelId ? panelOf.kind : null;
  const togglePanel = (kind: "pins" | "search") => setPanelOf(panel === kind ? null : { cid: channelId, kind });
  const textual = !!dm || channel?.type === "text";

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      {/* cabeçalho */}
      <header className="flex h-12 shrink-0 items-center gap-3 border-b border-cocoa-0/50 px-3 sm:px-4">
        <button type="button" onClick={() => useUI.setState({ navOpen: true })} className="press -ml-1 rounded-md p-1.5 text-oat/60 hover:text-oat md:hidden" aria-label="Abrir menu">
          <Hash className="size-5" />
        </button>
        {channel && (
          <>
            <Hash className="hidden size-5 shrink-0 text-oat/40 md:block" />
            <h1 className="shrink-0 font-semibold">{channel.name}</h1>
            {channel.discord && (
              <span
                className="shrink-0 rounded-full bg-[#5865f2]/20 px-2 py-0.5 text-[11.5px] font-semibold text-[#c9cdfb]"
                title={`Ligado a #${channel.discord} no Discord: o que você ${channel.type === "voice" ? "fala" : "escreve"} aqui também vai para lá`}
              >
                Discord
              </span>
            )}
            {channel.topic && <p className="hidden min-w-0 truncate border-l border-oat/10 pl-3 text-[13.5px] text-oat/50 sm:block">{channel.topic}</p>}
          </>
        )}
        {otherUser && (
          <button type="button" onClick={(e) => openProfile(otherUser.id, e.currentTarget)} className="group flex min-w-0 items-center gap-2.5" style={{ ["--dot-ring" as string]: "var(--color-cocoa-3)" }}>
            <Avatar name={otherUser.display_name} avatar={otherUser.avatar} accent={otherUser.accent} size={28} status={otherStatus} client={otherClient} />
            <span className="truncate font-semibold">{otherUser.display_name}</span>
            {otherUser.custom_status && <span className="hidden truncate text-[13px] text-oat/45 sm:inline">{otherUser.custom_status}</span>}
          </button>
        )}
        <div className="ml-auto flex items-center gap-1">
          {textual && (
            <>
              <button
                type="button"
                onClick={() => togglePanel("search")}
                aria-pressed={panel === "search"}
                aria-label="Buscar no canal"
                title="Buscar"
                className={`press grid size-8 place-items-center rounded-[9px] ${panel === "search" ? "text-oat" : "text-oat/55"} hover:text-oat`}
              >
                <Search className="size-[18px]" />
              </button>
              <button
                type="button"
                onClick={() => togglePanel("pins")}
                aria-pressed={panel === "pins"}
                aria-label="Mural de fixadas"
                title="Fixadas"
                className={`press grid size-8 place-items-center rounded-[9px] ${panel === "pins" ? "text-oat" : "text-oat/55"} hover:text-oat`}
              >
                <Pin className="size-[18px]" />
              </button>
            </>
          )}
          {dm &&
            (inThisCall ? (
              <button type="button" onClick={() => void v.leave()} className="press flex h-8 items-center gap-2 rounded-[9px] bg-rust px-3 text-[13px] font-semibold text-oat" aria-label="Desligar">
                <PhoneOff className="size-4" /> Desligar
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void v.join(channelId)}
                disabled={!!v.joining}
                className="press flex h-8 items-center gap-2 rounded-[9px] px-3 text-[13px] font-semibold text-oat/75 hover:bg-cocoa-4 hover:text-oat"
                title={callers.length ? "Entrar na chamada" : "Ligar"}
              >
                <Phone className="size-4" /> {callers.length ? "Entrar na chamada" : "Ligar"}
              </button>
            ))}
          {server && (
            <button
              type="button"
              onClick={() =>
                window.matchMedia("(min-width: 64rem)").matches ? useUI.setState({ showMembers: !showMembers }) : useUI.setState({ membersSheet: true })
              }
              aria-pressed={showMembers}
              aria-label="Membros"
              title="Membros"
              className={`press grid size-8 place-items-center rounded-[9px] ${showMembers ? "lg:text-oat" : "lg:text-oat/45"} text-oat/60 hover:text-oat`}
            >
              <Users className="size-[18px]" />
            </button>
          )}
        </div>
      </header>

      {dm && inThisCall && (
        <div className="h-[46%] min-h-[240px] shrink-0 border-b border-cocoa-0/50 bg-cocoa-1">
          <CallStage compact />
        </div>
      )}
      {dm && !inThisCall && callers.length > 0 && (
        <div className="flex shrink-0 items-center gap-3 border-b border-cocoa-0/50 bg-moss/10 px-4 py-2 text-[13.5px]">
          <span className="live-dot !bg-moss" />
          <span className="flex-1">{otherUser?.display_name} está te chamando.</span>
          <button type="button" onClick={() => void v.join(channelId)} className="press rounded-[9px] bg-moss px-3 py-1.5 font-semibold text-cocoa-0">
            Atender
          </button>
        </div>
      )}

      <MessageList channelId={channelId} server={server} channel={channel} dm={dm} />
      {panel === "pins" && <PinsPanel channelId={channelId} canPin={canPin(server, meId)} onClose={() => setPanelOf(null)} />}
      {panel === "search" && <SearchPanel channelId={channelId} server={server} people={dm ? [...dm.recipients, ...(useStore.getState().me ? [useStore.getState().me!] : [])] : undefined} onClose={() => setPanelOf(null)} />}
      <Composer channelId={channelId} server={server} placeholder={channel ? `Escreva em #${channel.name}` : `Mensagem para ${otherUser?.display_name ?? ""}`} />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* lista de mensagens                                                  */
/* ------------------------------------------------------------------ */

/** Chat de texto de um canal de voz, ao lado da call. */
export function CallChat({ channel, server }: { channel: Channel; server: Server }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <MessageList channelId={channel.id} server={server} channel={channel} />
      <Composer channelId={channel.id} server={server} placeholder={`Conversar em ${channel.name}`} />
    </div>
  );
}

function MessageList({ channelId, server, channel, dm }: { channelId: string; server?: Server; channel?: Channel; dm?: Dm }) {
  const items = useStore((s) => s.messages[channelId]?.items) ?? EMPTY;
  const state = useStore((s) => s.messages[channelId]);
  // só o que as mensagens usam: com o perfil inteiro aqui, trocar uma cor refazia a conversa toda e travava o app
  const myId = useStore((s) => s.me!.id);
  const myUsername = useStore((s) => s.me!.username);
  const me = useMemo(() => ({ id: myId, username: myUsername }), [myId, myUsername]);
  const ref = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const prevHeight = useRef(0);
  const prevFirst = useRef<string | null>(null);
  // o "novas mensagens" fica parado onde estava a leitura quando você abriu o canal
  const [readMark] = useState(() => useStore.getState().reads[channelId] ?? null);

  useEffect(() => {
    void loadMessages(channelId);
  }, [channelId]);

  // mantém a posição: no fim quando chega mensagem nova, no lugar quando carrega antigas
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const first = items[0]?.id ?? null;
    if (prevFirst.current && first !== prevFirst.current && prevHeight.current) {
      el.scrollTop += el.scrollHeight - prevHeight.current;
    } else if (atBottom.current) {
      el.scrollTop = el.scrollHeight;
    }
    prevFirst.current = first;
    prevHeight.current = el.scrollHeight;
  }, [items]);

  // imagens que terminam de carregar empurram o fim
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      if (atBottom.current) el.scrollTop = el.scrollHeight;
      prevHeight.current = el.scrollHeight;
    });
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    return () => ro.disconnect();
  }, [channelId]);

  const last = items[items.length - 1];
  useEffect(() => {
    if (!last || last.pending) return;
    const mark = () => {
      if (document.hasFocus() && atBottom.current) markRead(channelId, last.id);
    };
    mark();
    window.addEventListener("focus", mark);
    return () => window.removeEventListener("focus", mark);
  }, [channelId, last]);

  const onScroll = () => {
    const el = ref.current!;
    atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
    if (el.scrollTop < 300 && state?.hasMore && !state.loading) void loadMessages(channelId, true);
    if (atBottom.current && last) markRead(channelId, last.id);
  };

  const emojis = server?.emojis ?? [];
  const members = server?.members;
  const pinner = canPin(server, me.id);
  const firstUnread = readMark ? items.find((m) => idGt(m.id, readMark) && m.author?.id !== me.id)?.id : null;

  // fundo do chat (Aparência): um para servidores, outro para conversas privadas; fica parado enquanto rola
  const wall = wallCss(useLook((s) => (dm ? s.wall_dm : s.wall_server)));
  // ou a imagem da própria pessoa (só deste aparelho), escurecida para o texto continuar legível
  const showImg = useLook((s) => (dm ? s.img_dm : s.img_server));
  const imgDim = useLook((s) => s.img_dim);
  const imgSrc = useWallImage((s) => s.src);
  const imgStyle = showImg && imgSrc ? wallImageStyle(imgSrc, imgDim) : null;
  return (
    <div
      ref={ref}
      onScroll={onScroll}
      className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden"
      style={
        imgStyle ?? (wall ? { background: wall, backgroundAttachment: "local", ["--wall-tint" as string]: "var(--glass-tint, #5865f2)" } : undefined)
      }
    >
      <div className="flex min-h-full flex-col justify-end pb-4">
        {state?.loaded && !state.hasMore && <Welcome channel={channel} dm={dm} server={server} />}
        {state?.loading && <p className="py-4 text-center text-[13px] text-oat/40">Carregando conversa…</p>}
        {items.map((m, i) => {
          const prev = items[i - 1];
          const newDay = !prev || !isSameDay(prev.created_at, m.created_at);
          const grouped =
            !newDay &&
            prev &&
            prev.kind === "default" &&
            m.kind === "default" &&
            prev.author?.id === m.author?.id &&
            !m.reply_to &&
            new Date(m.created_at).getTime() - new Date(prev.created_at).getTime() < 7 * 60 * 1000;
          return (
            <div key={m.nonce ?? m.id}>
              {newDay && (
                <div className="my-4 flex items-center gap-3 px-4">
                  <span className="h-px flex-1 bg-oat/[0.08]" />
                  <span className="font-display text-[13px] text-oat/45">{dayOf(m.created_at)}</span>
                  <span className="h-px flex-1 bg-oat/[0.08]" />
                </div>
              )}
              {m.id === firstUnread && (
                <div className="my-1 flex items-center gap-2 px-4" role="separator">
                  <span className="h-px flex-1 bg-ember/70" />
                  <span className="rounded-[5px] bg-ember px-1.5 text-[10.5px] font-bold uppercase tracking-wide text-white">novas</span>
                </div>
              )}
              <MessageItem msg={m} grouped={!!grouped} me={me} emojis={emojis} members={members} serverId={server?.id} canModerate={canModerate(server, me.id)} canPin={pinner} />
            </div>
          );
        })}
      </div>
    </div>
  );
}

function canModerate(server: Server | undefined, uid: string) {
  const role = server?.members.find((m) => m.user.id === uid)?.role;
  return role === "owner" || role === "admin";
}

/** Fixar: em conversa direta, os dois; no servidor, admin ou cargo com "Fixar mensagens". */
function canPin(server: Server | undefined, uid: string) {
  if (!server) return true;
  return canModerate(server, uid) || !!server.my_perms?.includes("fixar");
}

function Welcome({ channel, dm, server }: { channel?: Channel; dm?: Dm; server?: Server }) {
  const other = dm?.recipients[0];
  return (
    <div className="px-4 pb-4 pt-10">
      {other ? (
        <>
          <Avatar name={other.display_name} avatar={other.avatar} accent={other.accent} size={72} play />
          <h2 className="mt-4 font-display text-[34px] leading-tight">{other.display_name}</h2>
          <p className="text-[14px] text-oat/50">@{other.username}</p>
          <p className="mt-3 max-w-lg text-[14.5px] text-oat/60">O começo da conversa de vocês. Mande um oi, um meme ou chama pra call.</p>
        </>
      ) : channel?.type === "voice" ? (
        <>
          <span className="grid size-12 place-items-center rounded-[16px] bg-cocoa-4 text-oat/70">
            <MessageSquare className="size-6" />
          </span>
          <h2 className="mt-3 font-display text-[24px] leading-tight">Chat da call</h2>
          <p className="mt-1 text-[13.5px] text-oat/55">Link, print, &quot;tô sem mic&quot;: o que for da call fica aqui, sem bagunçar os outros canais.</p>
        </>
      ) : (
        <>
          <span className="grid size-16 place-items-center rounded-[20px] bg-cocoa-4 text-oat/70">
            <Hash className="size-8" />
          </span>
          <h2 className="mt-4 font-display text-[34px] leading-tight">
            Boas-vindas a <span className="italic">#{channel?.name}</span>
          </h2>
          <p className="mt-1 max-w-lg text-[14.5px] text-oat/55">
            {channel?.topic ? `${channel.topic}. ` : ""}Esse é o comecinho do canal em {server?.name}. Puxa uma cadeira.
          </p>
        </>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* uma mensagem                                                        */
/* ------------------------------------------------------------------ */

/** "Dar oi" na boas-vindas (o servidor pode desligar em Engajamento). Quem chegou não acena para si mesmo. */
function WaveButton({ serverId, msg }: { serverId: string; msg: Message }) {
  const on = useStore((s) => s.servers[serverId]?.sys_wave ?? true);
  const meId = useStore((s) => s.me?.id);
  const [sent, setSent] = useState(false);
  if (!on || !msg.author || msg.author.id === meId) return null;
  return (
    <button
      type="button"
      disabled={sent}
      onClick={() => {
        setSent(true);
        void sendMessage(msg.channel_id, "👋", { replyTo: msg }).catch((e) => {
          setSent(false);
          toast(errorText(e));
        });
      }}
      className="press ml-auto shrink-0 rounded-[10px] bg-cocoa-3 px-2.5 py-1 text-[13px] font-semibold text-oat/75 opacity-0 transition-opacity hover:text-oat focus-visible:opacity-100 group-hover:opacity-100 disabled:opacity-60"
    >
      {sent ? "Oi enviado" : "👋 Dar oi"}
    </button>
  );
}

const JOIN_LINES = [
  (n: string) => `${n} chegou. Alguém passa a pipoca.`,
  (n: string) => `${n} entrou pela porta da cozinha.`,
  (n: string) => `${n} puxou uma cadeira.`,
  (n: string) => `Olha quem apareceu: ${n}!`,
  (n: string) => `${n} chegou trazendo salgadinho.`,
];

const MessageItem = memo(function MessageItem({
  msg,
  grouped,
  me,
  emojis,
  members,
  serverId,
  canModerate,
  canPin,
}: {
  msg: Message;
  grouped: boolean;
  me: Pick<User, "id" | "username">;
  emojis: CustomEmoji[];
  members?: Member[];
  serverId?: string;
  canModerate: boolean;
  canPin: boolean;
}) {
  const author = useUser(msg.author?.id) ?? msg.author;
  const [editing, setEditing] = useState(false);
  const picker = useAnchor<HTMLButtonElement>();
  const mine = author?.id === me.id;
  const mentionsMe = new RegExp(`(^|[^\\w@])@${me.username.replace(/\./g, "\\.")}(?![\\w.])`, "i").test(msg.content);
  const authorMember = members?.find((m) => m.user.id === author?.id);
  const nick = authorMember?.nickname;
  const look = author ? withServerLook(author, authorMember) : author;
  const name = nick || author?.display_name || "Alguém que saiu";
  const shownName = useShownName(serverId, author?.id, name);
  const replyName = useShownName(serverId, msg.reply_to?.author_id, msg.reply_to?.author_name ?? "");
  const welcome = useStore((s) => (serverId ? s.servers[serverId]?.welcome_lines : undefined));

  const serverRoles = useStore((s) => (serverId ? s.servers[serverId]?.roles : undefined));
  const birthday = useStore((s) => {
    const srv = serverId && author ? s.servers[serverId] : undefined;
    return !!srv && (!srv.birthdays_day || srv.birthdays_day === todayBR(Date.now())) && !!srv.birthdays_today?.some((b) => b.id === author!.id);
  });
  // cor do nome: o efeito ou a cor que a pessoa escolheu; senão o estilo do cargo mais alto (sólido, degradê, holográfico)
  const topRoleOf = authorMember?.roles?.length ? serverRoles?.find((r) => authorMember.roles!.includes(r.id)) : undefined;
  const authorLook = author && !(author.flair?.name || author.name_color) && topRoleOf?.color ? roleLook(topRoleOf) : nameStyle(author);
  const onMention = useCallback(
    (username: string, el: HTMLElement) => {
      const u = members?.find((m) => m.user.username.toLowerCase() === username.toLowerCase())?.user ?? Object.values(useStore.getState().users).find((x) => x.username === username.toLowerCase());
      if (u) openProfile(u.id, el, serverId);
    },
    [members, serverId],
  );

  if (msg.kind === "hype") return <HypeLine channelId={msg.content} name={name} stamp={stampOf(msg.created_at)} serverId={serverId} />;

  if (msg.kind === "join") {
    const custom = welcome?.length ? welcome : null;
    const pick = Number(BigInt(msg.id) % BigInt(custom ? custom.length : JOIN_LINES.length));
    const line = custom ? (n: string) => custom[pick].split("{nome}").join(n) : JOIN_LINES[pick];
    return (
      <div className="group flex items-center gap-3 px-4 py-1.5 text-[14px] text-oat/55 hover:bg-cocoa-2/40">
        <span className="w-10 text-center text-[16px]" aria-hidden>
          ☕
        </span>
        <span>
          {line(name)} <span className="ml-1 text-[11.5px] text-oat/30">{stampOf(msg.created_at)}</span>
        </span>
        {serverId && <WaveButton serverId={serverId} msg={msg} />}
      </div>
    );
  }

  if (msg.kind === "leave") {
    return (
      <div className="group flex items-center gap-3 px-4 py-1.5 text-[14px] text-oat/45 hover:bg-cocoa-2/40">
        <span className="w-10 text-center text-[16px]" aria-hidden>
          🚪
        </span>
        <span>
          <b className="font-semibold text-oat/70">{name}</b> saiu do servidor. <span className="ml-1 text-[11.5px] text-oat/30">{stampOf(msg.created_at)}</span>
        </span>
      </div>
    );
  }

  if (msg.kind === "hall") {
    return (
      <div className="group flex items-center gap-3 px-4 py-1.5 text-[14px] text-oat/60 hover:bg-cocoa-2/40">
        <span className="w-10 text-center text-[16px]" aria-hidden>
          🏆
        </span>
        <span>
          A{" "}
          <button
            type="button"
            onClick={() => msg.reply_to && document.getElementById(`m-${msg.reply_to.id}`)?.scrollIntoView({ behavior: "smooth", block: "center" })}
            className="font-semibold text-oat hover:underline"
          >
            mensagem de {name}
          </button>{" "}
          entrou para o{" "}
          {serverId ? (
            <Link href={`/app/s/${serverId}/hall`} className="font-semibold text-ember-2 hover:underline">
              Hall da Fama
            </Link>
          ) : (
            "Hall da Fama"
          )}
          . <span className="ml-1 text-[11.5px] text-oat/30">{stampOf(msg.created_at)}</span>
        </span>
      </div>
    );
  }

  async function toggleReaction(emoji: string) {
    const has = msg.reactions.find((r) => r.emoji === emoji)?.me;
    try {
      await api(`/messages/${msg.id}/reactions/${encodeURIComponent(emoji)}`, { method: has ? "DELETE" : "PUT" });
    } catch (e) {
      toast(errorText(e));
    }
  }

  async function remove() {
    if (!(await ask({ title: "Apagar essa mensagem?", text: "Ela some para todo mundo.", ok: "Apagar", danger: true }))) return;
    try {
      await api(`/messages/${msg.id}`, { method: "DELETE" });
    } catch (e) {
      toast(errorText(e));
    }
  }

  const jumbo = !msg.attachments.length && isJumbo(msg.content);
  const keepable = !msg.ephemeral && (msg.kind === "default" || msg.kind === "poll");

  async function more(el: HTMLElement) {
    const r = el.getBoundingClientRect();
    await loadSaved();
    const text = [msg.content, msg.forward?.text].filter(Boolean).join("\n");
    openMenuAt(r.right - 264, r.bottom + 4, [
      ...(msg.kind === "default" ? [{ label: "Encaminhar…", onClick: () => useUI.setState({ forward: msg }) }] : []),
      { label: isSaved(msg.id) ? "Tirar das salvas" : "Salvar mensagem", onClick: () => void toggleSaved(msg.id) },
      ...(text ? [{ label: "Copiar texto", onClick: () => void navigator.clipboard?.writeText(text).then(() => toast("Texto copiado.")) }] : []),
    ]);
  }

  return (
    <div
      id={`m-${msg.id}`}
      className={`msg group relative px-4 transition-colors hover:bg-cocoa-2/45 ${grouped ? "msg-grouped py-0.5" : "msg-first mt-3 pt-1 pb-0.5"} ${msg.pending ? "opacity-55" : ""} ${msg.ephemeral ? "bg-ember/[0.04]" : ""} ${
        mentionsMe ? "border-l-2 border-ember bg-ember/[0.07] hover:bg-ember/[0.1]" : ""
      }`}
    >
      {msg.reply_to && (
        <button
          type="button"
          onClick={() => document.getElementById(`m-${msg.reply_to!.id}`)?.scrollIntoView({ behavior: "smooth", block: "center" })}
          className="mb-1 ml-[52px] flex max-w-full items-center gap-1.5 truncate text-[12.5px] text-oat/50 hover:text-oat/80"
        >
          <span className="h-2.5 w-5 shrink-0 rounded-tl-md border-l-2 border-t-2 border-oat/20" />
          <span className="font-semibold">{replyName}</span>
          <span className="truncate">{msg.reply_to.content || (msg.reply_to.has_attachments ? "📎 anexo" : "")}</span>
        </button>
      )}
      {msg.reply_missing && !msg.reply_to && <p className="mb-1 ml-[52px] text-[12px] italic text-oat/35">respondendo a uma mensagem apagada</p>}

      <div className="flex gap-3">
        <div className="w-10 shrink-0">
          {grouped ? (
            <span className="block pt-1 text-right text-[10.5px] tabular-nums text-oat/0 group-hover:text-oat/35">{timeOf(msg.created_at)}</span>
          ) : (
            author && (
              <button type="button" onClick={(e) => !author.bot && openProfile(author.id, e.currentTarget, serverId)} className="press mt-0.5 block rounded-full" aria-label={`Perfil de ${name}`}>
                <Avatar name={author.display_name} avatar={look?.avatar ?? author.avatar} accent={author.accent} size={40} deco={look?.flair?.deco} />
              </button>
            )
          )}
        </div>
        <div className="min-w-0 flex-1">
          {!grouped && (
            <p className="flex items-baseline gap-2">
              <button
                type="button"
                onClick={(e) => author && !author.bot && openProfile(author.id, e.currentTarget, serverId)}
                className={`msg-author truncate text-[15px] font-semibold hover:underline ${authorLook.className} ${birthday ? "bday-name" : ""}`}
                style={authorLook.style}
              >
                {shownName}
              </button>
              <RoleIcon role={topRoleOf} />
              {author && !author.bot && <NameBadges user={author} className="self-center" />}
              {author && !author.bot && <ServerTag tag={author.tag} className="self-center" />}
              {author?.bot &&
                (author.via === "discord" ? (
                  <span className="shrink-0 self-center rounded-[5px] bg-[#5865f2] px-1.5 py-px text-[10px] font-bold uppercase tracking-wide text-white" title="Mandou pelo Discord">
                    Discord
                  </span>
                ) : (
                  <span className="shrink-0 self-center rounded-[5px] bg-ember px-1.5 py-px text-[10px] font-bold uppercase tracking-wide text-white">Bot</span>
                ))}
              <span className="shrink-0 text-[11.5px] text-oat/35">{stampOf(msg.created_at)}</span>
              {msg.pinned && <Pin className="size-3 shrink-0 self-center text-oat/35" aria-label="Fixada" />}
            </p>
          )}
          {msg.kind === "poll" && msg.poll ? (
            <PollCard msg={msg} meId={me.id} canClose={mine || canPin} />
          ) : editing ? (
            <EditBox msg={msg} onDone={() => setEditing(false)} />
          ) : (
            msg.content && (
              <div className={`${jumbo ? "" : "msg-text "}break-words leading-[1.45] text-oat/[0.92] ${jumbo ? "text-[42px] leading-[1.15]" : "text-[15px]"}`}>
                <RichText text={msg.content} emojis={emojis} meUsername={me.username} onMention={onMention} />
                {msg.edited_at && <span className="ml-1 text-[11px] text-oat/30">(editada)</span>}
              </div>
            )
          )}
          {msg.forward && (
            <div className="mt-1 border-l-[3px] border-oat/15 pl-3">
              <p className="flex items-center gap-1.5 text-[12px] text-oat/45">
                <Forward className="size-3.5" aria-hidden /> Encaminhada
                {msg.forward.channel_id && serverId && (
                  <>
                    {" de "}
                    <Link href={`/app/s/${serverId}/${msg.forward.channel_id}`} className="font-semibold text-oat/65 hover:text-oat hover:underline">
                      #{msg.forward.channel_name}
                    </Link>
                  </>
                )}
              </p>
              {msg.forward.text && (
                <div className="msg-text break-words text-[15px] leading-[1.45] text-oat/80">
                  <RichText text={msg.forward.text} emojis={emojis} />
                </div>
              )}
            </div>
          )}
          {msg.ephemeral && (
            <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[12px] text-oat/40">
              <span aria-hidden>👁</span>
              Só você está vendo isto · some em 12 h ·
              <button type="button" onClick={() => void api(`/messages/${msg.id}`, { method: "DELETE" }).catch((e) => toast(errorText(e)))} className="link-u text-ember-2">
                Dispensar
              </button>
            </p>
          )}
          {msg.attachments.length > 0 && (
            <div className="mt-1.5 flex flex-wrap gap-2">
              {msg.attachments.map((a) => (
                <AttachmentView key={a.id ?? a.url} a={a} mine={mine} />
              ))}
            </div>
          )}
          {!editing && msg.kind === "default" && <LinkCards text={msg.forward?.text || msg.content} embeds={msg.embeds} emojis={emojis} />}
          {msg.reactions.length > 0 && (
            <div className="mt-1.5 flex flex-wrap gap-1">
              {msg.reactions.map((r) => (
                <button
                  key={r.emoji}
                  type="button"
                  onClick={() => void toggleReaction(r.emoji)}
                  className={`press flex h-7 items-center gap-1.5 rounded-full border px-2 text-[13px] ${
                    r.me ? "border-ember/60 bg-ember/15 text-oat" : "border-transparent bg-cocoa-2 text-oat/70 hover:border-oat/15"
                  }`}
                >
                  <ReactionGlyph emoji={r.emoji} emojis={emojis} />
                  <span className="font-semibold tabular-nums">{r.count}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* ferramentas no hover */}
      {!msg.pending && !editing && (
        <div className="absolute -top-4 right-4 z-10 hidden items-center rounded-[10px] border border-oat/[0.08] bg-cocoa-2 p-0.5 group-hover:flex">
          {QUICK_REACTIONS.slice(0, 3).map((e) => (
            <button key={e} type="button" onClick={() => void toggleReaction(e)} className="press grid size-8 place-items-center rounded-[8px] text-[17px] hover:bg-cocoa-4">
              {e}
            </button>
          ))}
          <ToolButton label="Reagir" onClick={(el) => picker.open(el)}>
            <SmilePlus />
          </ToolButton>
          <ToolButton label="Responder" onClick={() => window.dispatchEvent(new CustomEvent("cdg:reply", { detail: msg }))}>
            <Reply />
          </ToolButton>
          {canPin && !msg.ephemeral && (
            <ToolButton
              label={msg.pinned ? "Desafixar" : "Fixar no mural"}
              onClick={() => void api(`/messages/${msg.id}/pin`, { method: msg.pinned ? "DELETE" : "PUT" }).catch((e) => toast(errorText(e)))}
            >
              {msg.pinned ? <PinOff /> : <Pin />}
            </ToolButton>
          )}
          {mine && msg.kind !== "poll" && (
            <ToolButton label="Editar" onClick={() => setEditing(true)}>
              <Pencil />
            </ToolButton>
          )}
          {keepable && (
            <ToolButton label="Mais opções" onClick={(el) => void more(el)}>
              <MoreHorizontal />
            </ToolButton>
          )}
          {(mine || canModerate) && (
            <ToolButton label="Apagar" onClick={() => void remove()} danger>
              <Trash2 />
            </ToolButton>
          )}
        </div>
      )}
      <Popover anchor={picker.rect} onClose={picker.close} side="left">
        {/* reação guarda só ":nome:": aqui valem os do servidor */}
        <EmojiPicker
          personal={false}
          emojis={emojis}
          onPick={(e) => {
            picker.close();
            void toggleReaction(e);
          }}
        />
      </Popover>
    </div>
  );
});

export function ReactionGlyph({ emoji, emojis }: { emoji: string; emojis: CustomEmoji[] }) {
  const custom = emoji.startsWith(":") ? emojis.find((e) => `:${e.name}:` === emoji) : null;
  if (custom) return <img src={custom.url} alt={emoji} className="size-[18px] object-contain" />;
  return <span className="text-[15px] leading-none">{emoji}</span>;
}

function ToolButton({ label, onClick, danger, children }: { label: string; onClick: (el: HTMLButtonElement) => void; danger?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={(e) => onClick(e.currentTarget)}
      className={`press grid size-8 place-items-center rounded-[8px] [&_svg]:size-[17px] ${danger ? "text-rust hover:bg-rust/15" : "text-oat/65 hover:bg-cocoa-4 hover:text-oat"}`}
    >
      {children}
    </button>
  );
}

function EditBox({ msg, onDone }: { msg: Message; onDone: () => void }) {
  const [text, setText] = useState(msg.content);
  const save = async () => {
    if (text.trim() && text.trim() !== msg.content) {
      try {
        await api(`/messages/${msg.id}`, { method: "PATCH", json: { content: withPersonalEmojis(text) } });
      } catch (e) {
        toast(errorText(e));
      }
    }
    onDone();
  };
  return (
    <div className="mt-1">
      <AutoTextarea
        value={text}
        onChange={setText}
        autoFocus
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            void save();
          }
          if (e.key === "Escape") onDone();
        }}
        className="w-full rounded-[10px] bg-cocoa-0 px-3 py-2 text-[15px] outline-none"
      />
      <p className="mt-1 text-[12px] text-oat/45">
        Esc para <button type="button" onClick={onDone} className="text-ember-2 hover:underline">cancelar</button> · Enter para{" "}
        <button type="button" onClick={() => void save()} className="text-ember-2 hover:underline">salvar</button>
      </p>
    </div>
  );
}

/** Embaixo do texto: players dos links conhecidos e os cartões (prévia de link, avisos de bots). */
function LinkCards({ text, embeds = [], emojis }: { text: string; embeds?: Embed[]; emojis: CustomEmoji[] }) {
  const players = useMemo(() => playersOf(text), [text]);
  if (!players.length && !embeds.length) return null;
  const keys = embeds.map((e) => (e.url ? playerOf(e.url)?.key : undefined));
  const used = new Set(players.map((p) => p.player.key));
  return (
    <div className="mt-1.5 flex flex-col items-start gap-2">
      {players.map(({ url, player }) => (
        <PlayerCard key={player.key} url={url} player={player} embed={embeds[keys.indexOf(player.key)]} />
      ))}
      {embeds.map((e, i) => (keys[i] && used.has(keys[i]!) ? null : <EmbedCard key={i} e={e} emojis={emojis} />))}
    </div>
  );
}

/** Cartão de mensagem do Discord, no jeitão de lá: faixa colorida, autor, título, texto, campos, imagem e rodapé. */
function EmbedCard({ e, emojis }: { e: Embed; emojis: CustomEmoji[] }) {
  const [big, setBig] = useState(false);
  // página de GIF: o GIF é o conteúdo, então aparece grande e sem a moldura
  const gif = isGifPage(e.url) && !!(e.image || e.thumbnail);
  const img = e.image ?? (gif || (!e.title && !e.description) ? e.thumbnail : null);
  const w = img?.width || 400;
  const h = img?.height || 260;
  const scale = Math.min(1, 400 / w, 300 / h);
  const link = (url: string, children: React.ReactNode, cls = "") =>
    url ? (
      <a href={url} target="_blank" rel="noreferrer noopener" className={`hover:underline ${cls}`}>
        {children}
      </a>
    ) : (
      <span className={cls}>{children}</span>
    );
  const picture = img && (
    <>
      <button type="button" onClick={() => setBig(true)} aria-label={`Ampliar ${e.title || "a imagem"}`} className="block overflow-hidden rounded-[8px] bg-cocoa-2" style={{ width: Math.round(w * scale), maxWidth: "100%", aspectRatio: `${w} / ${h}` }}>
        <img src={img.url} alt={e.title || "imagem"} loading="lazy" referrerPolicy="no-referrer" className="size-full object-cover" />
      </button>
      {big && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-cocoa-0/90 p-6" onClick={() => setBig(false)} role="dialog" aria-label={e.title || "imagem"}>
          <img src={img.url} alt={e.title || "imagem"} referrerPolicy="no-referrer" className="max-h-full max-w-full rounded-[10px] object-contain" />
        </div>
      )}
    </>
  );
  // só a imagem (GIF ou link direto para ela): sem cartão em volta
  if (picture && (gif || !(e.title || e.description || e.provider || e.author || e.footer || e.fields.length))) return picture;
  return (
    <div className="glass-soft flex max-w-[min(520px,100%)] overflow-hidden rounded-[10px]" style={{ borderLeft: `4px solid ${e.color ?? "color-mix(in srgb, var(--color-oat) 22%, transparent)"}` }}>
      <div className="min-w-0 flex-1 px-3.5 py-3">
        {e.provider && <p className="mb-1 text-[11.5px] text-oat/50">{e.provider}</p>}
        {e.author && (
          <p className="mb-1.5 flex items-center gap-2 text-[13px] font-semibold text-oat">
            {e.author.icon && <img src={e.author.icon} alt="" loading="lazy" referrerPolicy="no-referrer" className="size-6 rounded-full object-cover" />}
            {link(e.author.url, e.author.name)}
          </p>
        )}
        {e.title && <p className="mb-1 text-[14.5px] font-semibold">{link(e.url, e.title, e.url ? "text-ember-2" : "text-oat")}</p>}
        {e.description && (
          <div className="whitespace-pre-wrap break-words text-[13.5px] leading-[1.45] text-oat/85">
            <RichText text={e.description} emojis={emojis} />
          </div>
        )}
        {e.fields.length > 0 && (
          <div className="mt-2 grid grid-cols-3 gap-x-4 gap-y-2">
            {e.fields.map((f, i) => (
              <div key={i} className={f.inline ? "col-span-1 min-w-0" : "col-span-3"}>
                <p className="text-[12.5px] font-semibold text-oat">{f.name}</p>
                <div className="break-words text-[13px] text-oat/80">
                  <RichText text={f.value} emojis={emojis} />
                </div>
              </div>
            ))}
          </div>
        )}
        {picture && <div className="mt-2.5">{picture}</div>}
        {e.footer && (
          <p className="mt-2 flex items-center gap-1.5 text-[11.5px] text-oat/50">
            {e.footer.icon && <img src={e.footer.icon} alt="" loading="lazy" referrerPolicy="no-referrer" className="size-4 rounded-full" />}
            {e.footer.text}
          </p>
        )}
      </div>
      {e.thumbnail && !img && (
        <img src={e.thumbnail.url} alt="" loading="lazy" referrerPolicy="no-referrer" className="m-3 ml-0 size-20 shrink-0 rounded-[8px] object-cover" />
      )}
    </div>
  );
}

export function AttachmentView({ a, mine }: { a: Attachment; mine?: boolean }) {
  const [big, setBig] = useState(false);
  if (a.sticker) return <StickerView a={a} mine={!!mine} />;
  if (a.gif) return <GifView a={a} />;
  if (a.mime.startsWith("image/")) {
    const w = a.width ?? 400;
    const h = a.height ?? 300;
    const scale = Math.min(1, 420 / w, 320 / h);
    return (
      <>
        <button type="button" onClick={() => setBig(true)} className="block overflow-hidden rounded-[12px] bg-cocoa-2" style={{ width: Math.round(w * scale), maxWidth: "100%", aspectRatio: `${w} / ${h}` }}>
          <img src={a.url} alt={a.name} loading="lazy" className="size-full object-cover" />
        </button>
        {big && (
          <div className="fixed inset-0 z-50 grid place-items-center bg-cocoa-0/90 p-6" onClick={() => setBig(false)} role="dialog" aria-label={a.name}>
            <img src={a.url} alt={a.name} className="max-h-full max-w-full rounded-[10px] object-contain" />
            <a href={a.url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="absolute bottom-5 text-[13px] text-oat/60 hover:text-oat hover:underline">
              Abrir original
            </a>
          </div>
        )}
      </>
    );
  }
  if (a.mime.startsWith("video/")) return <video src={a.url} controls className="max-h-[320px] max-w-full rounded-[12px] bg-cocoa-0" preload="metadata" />;
  if (isVoiceNote(a)) return <VoiceNote a={a} />;
  if (a.mime.startsWith("audio/"))
    return (
      <div className="w-[min(380px,100%)] rounded-[12px] bg-cocoa-2 p-3">
        <p className="mb-2 truncate text-[13.5px] font-semibold">{a.name}</p>
        <audio src={a.url} controls className="w-full" preload="none" />
      </div>
    );
  return (
    <a href={a.url} download={a.name} className="flex w-[min(380px,100%)] items-center gap-3 rounded-[12px] bg-cocoa-2 p-3 hover:bg-cocoa-4">
      <FileText className="size-8 shrink-0 text-ember" />
      <span className="min-w-0">
        <span className="block truncate text-[14px] font-semibold text-ember-2">{a.name}</span>
        <span className="text-[12px] text-oat/45">{sizeOf(a.size)}</span>
      </span>
    </a>
  );
}

/* ------------------------------------------------------------------ */
/* caixa de escrever                                                   */
/* ------------------------------------------------------------------ */

function AutoTextarea({
  value,
  onChange,
  className,
  ...rest
}: { value: string; onChange: (v: string) => void } & Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, "onChange" | "value">) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${Math.min(el.scrollHeight, 260)}px`;
  }, [value]);
  return <textarea ref={ref} rows={1} value={value} onChange={(e) => onChange(e.target.value)} className={`resize-none ${className}`} {...rest} />;
}

interface Pending {
  file: File;
  preview: string | null;
}

function Composer({ channelId, server, placeholder }: { channelId: string; server?: Server; placeholder: string }) {
  const [text, setText] = useState("");
  const [files, setFiles] = useState<Pending[]>([]);
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [busy, setBusy] = useState(false);
  const [mention, setMention] = useState<{ q: string; index: number } | null>(null);
  const plusMenu = useAnchor<HTMLButtonElement>();
  // a gravação pertence ao canal onde começou: trocou de canal, ela some (e o microfone é solto)
  const [recordingIn, setRecordingIn] = useState<string | null>(null);
  const recording = recordingIn === channelId;
  const setRecording = (on: boolean) => setRecordingIn(on ? channelId : null);
  const [dialog, setDialog] = useState<"poll" | "schedule" | null>(null);
  const picker = useAnchor<HTMLButtonElement>();
  const stickers = useAnchor<HTMLButtonElement>();
  const fileInput = useRef<HTMLInputElement>(null);
  const area = useRef<HTMLDivElement>(null);
  const typing = useStore((s) => s.typing[channelId]);
  // relógio para o "digitando…" sumir na hora certa (só anda enquanto tem alguém digitando)
  const [now, setNow] = useState(0);
  const anyTyping = !!typing && Object.keys(typing).length > 0;
  useEffect(() => {
    if (!anyTyping) return;
    const tick = () => setNow(Date.now());
    const t0 = window.setTimeout(tick, 0);
    const t = window.setInterval(tick, 1000);
    return () => {
      window.clearTimeout(t0);
      window.clearInterval(t);
    };
  }, [anyTyping, typing]);
  const users = useStore((s) => s.users);
  const meId = useStore((s) => s.me?.id);
  useTicker(1000, !!typing && Object.keys(typing).length > 0);
  // canal em que só alguns cargos escrevem
  const locked = useMemo(() => {
    const ch = server?.channels.find((c) => c.id === channelId);
    if (!server || !ch?.send_roles?.length) return false;
    const mine = server.members.find((m) => m.user.id === meId);
    if (!mine || mine.role !== "member") return false;
    return !ch.send_roles.some((r) => mine.roles?.includes(r));
  }, [server, channelId, meId]);

  // modo lento: dono, admins e quem modera não esperam
  const slowSeconds = server?.channels.find((c) => c.id === channelId)?.slow_seconds ?? 0;
  const slow = slowSeconds > 0 && !canPin(server, meId ?? "") && !server?.my_perms?.includes("moderar_voz") ? slowSeconds : 0;
  const [, bump] = useState(0);
  const waiting = slowLeft(channelId, slow);
  useTicker(500, waiting > 0);
  const blocked = (e: unknown) => {
    if (slowRefused(channelId, errorText(e))) bump((n) => n + 1);
    else toast(errorText(e));
  };
  const justSent = () => {
    slowSent(channelId, slow);
    if (slow) bump((n) => n + 1);
  };

  // rascunho por canal: trocou de canal, troca o texto já neste render (sem piscar o do canal anterior)
  const [draftOf, setDraftOf] = useState<string | null>(null);
  if (draftOf !== channelId) {
    setDraftOf(channelId);
    // gravação é do canal onde começou: trocou de canal, ela acaba (voltar não reabre o gravador)
    setRecordingIn(null);
    setText(readDraft(channelId));
    setReplyTo(null);
    setFiles([]);
  }
  useEffect(() => {
    try {
      if (text) sessionStorage.setItem(`cdg:draft:${channelId}`, text);
      else sessionStorage.removeItem(`cdg:draft:${channelId}`);
    } catch {
      /* sem armazenamento */
    }
  }, [text, channelId]);

  useEffect(() => {
    const onReply = (e: Event) => {
      const m = (e as CustomEvent<Message>).detail;
      if (m.channel_id !== channelId) return;
      setReplyTo(m);
      area.current?.querySelector("textarea")?.focus();
    };
    window.addEventListener("cdg:reply", onReply);
    return () => window.removeEventListener("cdg:reply", onReply);
  }, [channelId]);

  const addFiles = (list: FileList | File[]) => {
    const arr = Array.from(list).slice(0, 10 - files.length);
    for (const f of arr) {
      if (f.size > 25 * 1024 * 1024) {
        toast(`${f.name} passa de 25 MB.`);
        continue;
      }
      setFiles((cur) => [...cur, { file: f, preview: f.type.startsWith("image/") ? URL.createObjectURL(f) : null }]);
    }
  };

  async function sendSpecial(body: { sticker_id: string } | { gif: { url: string; width: number; height: number; title: string } }) {
    stickers.close();
    if (slowLeft(channelId, slow)) return;
    try {
      await api(`/channels/${channelId}/messages`, { json: { ...body, reply_to: replyTo?.id } });
      setReplyTo(null);
      justSent();
    } catch (e) {
      blocked(e);
    }
  }

  async function send() {
    const content = withPersonalEmojis(text.trim(), server?.emojis);
    if ((!content && !files.length) || (busy && files.length)) return;
    // esperando o modo lento: o texto fica na caixa (comando de barra pode ser só para você, então o servidor é que diz)
    if (slowLeft(channelId, slow) && !content.startsWith("/")) return;
    const toSend = files;
    if (toSend.length) setBusy(true);
    const reply = replyTo;
    // a caixa de texto de onde saem as faíscas do evento (se tiver um ligado)
    window.dispatchEvent(new CustomEvent("cdg:sent", { detail: (document.activeElement as HTMLElement | null)?.getBoundingClientRect() ?? null }));
    setText("");
    setReplyTo(null);
    setFiles([]);
    try {
      const ids: string[] = [];
      for (const p of toSend) {
        const up = await upload<{ id: string }>("/files", p.file);
        ids.push(up.id);
      }
      await sendMessage(channelId, content, { replyTo: reply, attachmentIds: ids });
      if (!content.startsWith("/")) justSent();
    } catch (e) {
      blocked(e);
      setText((t) => t || content);
      setFiles(toSend);
    } finally {
      if (toSend.length) setBusy(false);
    }
  }

  async function sendVoice(f: File, cid: string) {
    setRecordingIn(null);
    if (cid !== channelId) return;
    const reply = replyTo;
    setReplyTo(null);
    try {
      const up = await upload<{ id: string }>("/files", f);
      await sendMessage(cid, "", { replyTo: reply, attachmentIds: [up.id] });
      justSent();
    } catch (e) {
      blocked(e);
    }
  }

  // autocompletar /comando (os da casa e os dos bots do servidor)
  const [cmdCache, setCmdCache] = useState<{ cid: string; list: { name: string; description: string; bot: string }[] } | null>(null);
  const commands = cmdCache?.cid === channelId ? cmdCache.list : null;
  const slash = /^\/([a-z0-9_-]*)$/i.exec(text)?.[1]?.toLowerCase();
  const wantCommands = slash !== undefined && commands === null;
  useEffect(() => {
    if (!wantCommands) return;
    let alive = true;
    api<{ name: string; description: string; bot: string }[]>(`/channels/${channelId}/commands`)
      .then((list) => alive && setCmdCache({ cid: channelId, list }))
      .catch(() => alive && setCmdCache({ cid: channelId, list: [] }));
    return () => {
      alive = false;
    };
  }, [wantCommands, channelId]);
  const cmdMatches = slash !== undefined && commands ? commands.filter((c) => c.name.startsWith(slash)).slice(0, 8) : [];
  const [cmdSel, setCmdSel] = useState(0);
  function completeCommand(name: string) {
    setText(`/${name} `);
    setCmdSel(0);
    area.current?.querySelector("textarea")?.focus();
  }

  // autocompletar @menção
  const members = useMemo(() => server?.members.map((m) => m.user) ?? [], [server]);
  const matches = mention
    ? members.filter((u) => u.username.startsWith(mention.q.toLowerCase()) || u.display_name.toLowerCase().startsWith(mention.q.toLowerCase())).slice(0, 6)
    : [];
  const [sel, setSel] = useState(0);

  function onText(v: string) {
    setText(v);
    if (v) sendTyping(channelId);
    const ta = area.current?.querySelector("textarea");
    const caret = ta?.selectionStart ?? v.length;
    const m = /(?:^|\s)@([a-z0-9_.]*)$/i.exec(v.slice(0, caret));
    setMention(m && server ? { q: m[1], index: caret - m[1].length - 1 } : null);
    setSel(0);
  }

  function complete(u: User) {
    if (!mention) return;
    const before = text.slice(0, mention.index);
    const after = text.slice(mention.index + 1 + mention.q.length);
    setText(`${before}@${u.username} ${after}`);
    setMention(null);
    area.current?.querySelector("textarea")?.focus();
  }

  const typers = Object.entries(typing ?? {})
    .filter(([, until]) => until > now)
    .map(([id]) => users[id]?.display_name)
    .filter(Boolean) as string[];

  if (locked) {
    return (
      <div className="shrink-0 px-3 pb-3 sm:px-4">
        <p className="rounded-[14px] bg-cocoa-3 px-4 py-3 text-[14px] text-oat/50">🔒 Só alguns cargos podem escrever aqui.</p>
      </div>
    );
  }

  return (
    <div
      className="shrink-0 px-3 pb-3 sm:px-4"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        if (e.dataTransfer.files.length) addFiles(e.dataTransfer.files);
      }}
    >
      <div ref={area} className="relative rounded-[16px] bg-cocoa-4/70 transition-shadow focus-within:shadow-[inset_0_0_0_1.5px_rgb(242_243_245/0.16)]">
        {cmdMatches.length > 0 && (
          <div className="absolute inset-x-0 bottom-full z-30 mb-2 rounded-[14px] bg-cocoa-0 p-1.5" role="listbox" aria-label="Comandos">
            <p className="label px-2 pb-1.5 pt-1 text-oat/40">Comandos</p>
            {cmdMatches.map((c, i) => (
              <button
                key={c.name}
                type="button"
                role="option"
                aria-selected={i === cmdSel % cmdMatches.length}
                onMouseDown={(e) => {
                  e.preventDefault();
                  completeCommand(c.name);
                }}
                className={`flex w-full items-baseline gap-2.5 rounded-[9px] px-2 py-1.5 text-left text-[14px] ${i === cmdSel % cmdMatches.length ? "bg-cocoa-4" : ""}`}
              >
                <span className="font-semibold">/{c.name}</span>
                <span className="min-w-0 flex-1 truncate text-[12.5px] text-oat/50">{c.description}</span>
                <span className="shrink-0 text-[11px] text-oat/35">{c.bot}</span>
              </button>
            ))}
          </div>
        )}
        {/* z-30 nas duas listas: as molduras de foto (.deco, z-index 1) das mensagens de cima não podem vazar por cima */}
        {mention && matches.length > 0 && (
          <div className="absolute inset-x-0 bottom-full z-30 mb-2 rounded-[14px] bg-cocoa-0 p-1.5">
            <p className="label px-2 pb-1.5 pt-1 text-oat/40">Membros</p>
            {matches.map((u, i) => (
              <button
                key={u.id}
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  complete(u);
                }}
                className={`flex w-full items-center gap-2.5 rounded-[9px] px-2 py-1.5 text-left text-[14px] ${i === sel ? "bg-cocoa-4" : ""}`}
              >
                <Avatar name={u.display_name} avatar={u.avatar} accent={u.accent} size={24} />
                <span className="font-semibold">{u.display_name}</span>
                <span className="text-oat/40">@{u.username}</span>
              </button>
            ))}
          </div>
        )}
        {replyTo && (
          <div className="flex items-center gap-2 rounded-t-[16px] border-b border-oat/[0.06] px-4 py-2 text-[13px] text-oat/60">
            <Reply className="size-3.5" />
            Respondendo a <strong className="text-oat">{replyTo.author?.display_name}</strong>
            <button type="button" onClick={() => setReplyTo(null)} aria-label="Cancelar resposta" className="ml-auto rounded-full p-0.5 hover:bg-cocoa-5">
              <X className="size-3.5" />
            </button>
          </div>
        )}
        {files.length > 0 && (
          <div className="flex gap-2 overflow-x-auto px-3 pt-3">
            {files.map((p, i) => (
              <div key={i} className="relative w-[120px] shrink-0 rounded-[12px] bg-cocoa-2 p-2">
                {p.preview ? <img src={p.preview} alt="" className="h-[84px] w-full rounded-[8px] object-cover" /> : <FileText className="mx-auto my-4 size-10 text-ember" />}
                <p className="mt-1.5 truncate text-[11.5px] text-oat/60">{p.file.name}</p>
                <button type="button" onClick={() => setFiles((f) => f.filter((_, j) => j !== i))} aria-label="Tirar anexo" className="absolute -right-1.5 -top-1.5 grid size-6 place-items-center rounded-full bg-rust text-oat">
                  <X className="size-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
        <div className="flex items-end gap-1 px-2 py-1.5">
          {recording ? (
            <VoiceRecorder key={channelId} onSend={(f) => void sendVoice(f, channelId)} onCancel={() => setRecording(false)} />
          ) : (
            <>
          <button type="button" onClick={(e) => plusMenu.open(e.currentTarget)} aria-label="Mais opções: anexo, áudio, votação, agendar" className="press mb-0.5 grid size-9 shrink-0 place-items-center rounded-full text-oat/55 hover:bg-cocoa-5 hover:text-oat">
            <Plus className="size-5" />
          </button>
          <input ref={fileInput} type="file" multiple hidden onChange={(e) => e.target.files && addFiles(e.target.files)} />
          <AutoTextarea
            value={text}
            onChange={onText}
            placeholder={placeholder}
            onPaste={(e) => {
              if (e.clipboardData.files.length) {
                e.preventDefault();
                addFiles(e.clipboardData.files);
              }
            }}
            onKeyDown={(e) => {
              if (cmdMatches.length) {
                const n = cmdMatches.length;
                if (e.key === "ArrowDown") return (e.preventDefault(), setCmdSel((s) => (s + 1) % n));
                if (e.key === "ArrowUp") return (e.preventDefault(), setCmdSel((s) => (s - 1 + n) % n));
                const exact = cmdMatches.some((c) => c.name === slash);
                if (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey && !exact)) return (e.preventDefault(), completeCommand(cmdMatches[cmdSel % n].name));
              }
              if (mention && matches.length) {
                if (e.key === "ArrowDown") return (e.preventDefault(), setSel((s) => (s + 1) % matches.length));
                if (e.key === "ArrowUp") return (e.preventDefault(), setSel((s) => (s - 1 + matches.length) % matches.length));
                if (e.key === "Enter" || e.key === "Tab") return (e.preventDefault(), complete(matches[sel]));
                if (e.key === "Escape") return setMention(null);
              }
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void send();
              }
              if (e.key === "Escape" && replyTo) setReplyTo(null);
            }}
            className="max-h-[260px] min-h-[38px] flex-1 bg-transparent py-2 text-[15px] leading-[1.4] outline-none focus-visible:!outline-none placeholder:text-oat/30"
          />
          <button
            type="button"
            onClick={(e) => stickers.open(e.currentTarget)}
            aria-label="Figurinhas e GIFs"
            title="Figurinhas e GIFs"
            className="press mb-0.5 grid size-9 shrink-0 place-items-center rounded-full text-oat/55 hover:bg-cocoa-5 hover:text-oat"
          >
            <StickerIcon className="size-5" />
          </button>
          <button type="button" onClick={(e) => picker.open(e.currentTarget)} aria-label="Emoji" className="press mb-0.5 grid size-9 shrink-0 place-items-center rounded-full text-oat/55 hover:bg-cocoa-5 hover:text-oat">
            <SmilePlus className="size-5" />
          </button>
            </>
          )}
        </div>
      </div>
      <div className="flex h-5 items-center gap-3 px-2 pt-1 text-[12px] text-oat/55" aria-live="polite">
        {typers.length > 0 && (
          <span className="flex items-center gap-1.5">
            <span className="dots" aria-hidden>
              <span />
              <span />
              <span />
            </span>
            <strong className="font-semibold text-oat/80">{typers.slice(0, 3).join(", ")}</strong>
            {typers.length === 1 ? " está digitando…" : " estão digitando…"}
          </span>
        )}
        {slow > 0 && (
          <span aria-live="off" className={`ml-auto flex shrink-0 items-center gap-1 tabular-nums ${waiting ? "font-semibold text-honey" : ""}`} title={`Uma mensagem a cada ${slowLabel(slow)}`}>
            <Hourglass className="size-3" />
            {waiting ? `Modo lento: ${slowClock(waiting)}` : "Modo lento"}
          </span>
        )}
      </div>
      <Popover anchor={plusMenu.rect} onClose={plusMenu.close} side="top">
        <div className="w-[220px] rounded-[14px] bg-cocoa-0 p-1.5" role="menu">
          {(
            [
              [Paperclip, "Enviar arquivo", "file"],
              [Mic, "Gravar áudio", "mic"],
              [BarChart3, "Criar votação", "poll"],
              [CalendarClock, "Agendar mensagem", "schedule"],
            ] as const
          ).map(([Icon, label, what]) => (
            <button
              key={label}
              type="button"
              role="menuitem"
              onClick={() => {
                plusMenu.close();
                if (what === "file") fileInput.current?.click();
                else if (what === "mic") setRecording(true);
                else setDialog(what);
              }}
              className="flex w-full items-center gap-2.5 rounded-[9px] px-2.5 py-2 text-left text-[14px] font-medium hover:bg-cocoa-4"
            >
              <Icon className="size-[18px] text-oat/55" />
              {label}
            </button>
          ))}
        </div>
      </Popover>
      {dialog === "poll" && <PollDialog channelId={channelId} onClose={() => setDialog(null)} />}
      {dialog === "schedule" && <ScheduleDialog channelId={channelId} text={text.trim()} onClose={() => setDialog(null)} onScheduled={() => setText("")} />}
      <Popover anchor={stickers.rect} onClose={stickers.close} side="top">
        <StickerPicker
          onSticker={(s) => void sendSpecial({ sticker_id: s.id })}
          onGif={(g) => void sendSpecial({ gif: { url: g.url, width: g.width, height: g.height, title: g.title } })}
        />
      </Popover>
      <Popover anchor={picker.rect} onClose={picker.close} side="top">
        <EmojiPicker
          emojis={server?.emojis}
          onPick={(e) => {
            setText((t) => t + e);
            area.current?.querySelector("textarea")?.focus();
          }}
        />
      </Popover>
    </div>
  );
}

function readDraft(channelId: string): string {
  try {
    return typeof window === "undefined" ? "" : (sessionStorage.getItem(`cdg:draft:${channelId}`) ?? "");
  } catch {
    return "";
  }
}
