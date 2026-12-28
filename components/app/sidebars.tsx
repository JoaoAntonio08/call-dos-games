"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { BellOff, CalendarDays, Compass, EyeOff, ChevronDown, ChevronRight, Crown, Clock, FolderPlus, Hash, HeadphoneOff, LogOut, MicOff, Music2, PartyPopper, Pause, Plus, Settings, Store, Trophy, TvMinimalPlay, UserPlus, Users, Video, Volume2 } from "lucide-react";
import { api, errorText } from "@/lib/api";
import { isUnread, markRead, useNameInServer, useStore, useUser, usePresence, useClient } from "@/lib/store";
import { ask, openModal, openProfile, openUserMenu, toast, useUI, type ServerPage } from "@/lib/ui";
import { useVoice } from "@/lib/voice";
import type { Category, Channel, DiscordVoiceMember, Dm, NowPlaying, Server, VoiceMember } from "@/lib/types";
import { HuntSpot } from "./cacada";
import type { MenuItem as ContextItem } from "./context-menu";
import { AnimImg, Avatar, Popover, useAnchor } from "./bits";
import { canModerate, dragProps, moveToChannel, useDropTarget } from "./user-menu";
import { isMuted, toggleChannelMute, useSilence } from "./avisos";
import { openContextMenu } from "./context-menu";
import { useMine } from "./guia";
import { ActivityIcon, activityLine } from "./friends";

/* ------------------------------------------------------------------ */
/* início: amigos e conversas diretas                                  */
/* ------------------------------------------------------------------ */

export function HomeSidebar({ activeDm }: { activeDm: string | null }) {
  const dms = useStore((s) => s.dms);
  const reads = useStore((s) => s.reads);
  const pending = useStore((s) => s.friends.filter((f) => f.relation === "incoming").length);
  const [q, setQ] = useState("");
  const shown = q ? dms.filter((d) => d.recipients.some((u) => (u.display_name + u.username).toLowerCase().includes(q.toLowerCase()))) : dms;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="px-3 pb-2 pt-3">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Procurar conversa" className="field h-9 !rounded-[10px] !py-0 text-[13.5px]" />
      </div>
      <div className="px-2">
        <Link
          href="/app"
          className={`flex h-10 items-center gap-3 rounded-[10px] px-2.5 text-[14.5px] font-semibold ${!activeDm ? "bg-cocoa-4 text-oat" : "text-oat/60 hover:bg-cocoa-3 hover:text-oat"}`}
        >
          <Users className="size-[18px]" /> Amigos
          {pending > 0 && <span className="ml-auto rounded-full bg-rust px-1.5 text-[11px] font-bold">{pending}</span>}
        </Link>
        {(
          [
            ["loja", "Loja", Store],
            ["conquistas", "Conquistas", Trophy],
          ] as const
        ).map(([tab, label, Icon]) => (
          <button
            key={tab}
            type="button"
            onClick={() => openModal({ kind: "settings", tab })}
            className="flex h-10 w-full items-center gap-3 rounded-[10px] px-2.5 text-[14.5px] font-semibold text-oat/60 hover:bg-cocoa-3 hover:text-oat"
          >
            <Icon className="size-[18px]" /> {label}
          </button>
        ))}
      </div>
      <p className="label mt-5 px-4 text-oat/40">Conversas</p>
      <div className="mt-2 min-h-0 flex-1 space-y-0.5 overflow-y-auto px-2 pb-3">
        {shown.length === 0 && (
          <p className="px-2.5 py-3 text-[13px] leading-relaxed text-oat/40">
            {q ? "Ninguém com esse nome." : "Nenhuma conversa ainda. Abra o perfil de alguém e mande um oi."}
          </p>
        )}
        {shown.map((d) => (
          <DmRow key={d.id} dm={d} active={d.id === activeDm} unread={d.id !== activeDm && isUnread(d.id, d.last_message_id, reads)} />
        ))}
      </div>
    </div>
  );
}

function DmRow({ dm, active, unread }: { dm: Dm; active: boolean; unread: boolean }) {
  const other = dm.recipients[0];
  const user = useUser(other?.id) ?? other;
  const status = usePresence(other?.id);
  const client = useClient(other?.id);
  const voiceHere = useStore((s) => (s.voice[dm.id]?.length ?? 0) > 0);
  const game = useStore((s) => (other ? s.games[other.id] : undefined));
  const music = useStore((s) => (other ? s.listening[other.id] : undefined));
  const doing = activityLine(game, music);
  if (!user) return null;
  return (
    <Link
      href={`/app/dm/${dm.id}`}
      className={`group flex h-11 items-center gap-3 rounded-[10px] px-2 ${active ? "bg-cocoa-4 text-oat" : unread ? "text-oat hover:bg-cocoa-3" : "text-oat/60 hover:bg-cocoa-3 hover:text-oat"}`}
      style={{ ["--dot-ring" as string]: active ? "var(--color-cocoa-4)" : "var(--color-cocoa-2)" }}
    >
      <Avatar name={user.display_name} avatar={user.avatar} accent={user.accent} size={32} status={status} client={client} />
      <span className="min-w-0 flex-1">
        <span className={`block truncate text-[14.5px] ${unread ? "font-bold" : "font-medium"}`}>{user.display_name}</span>
        {doing ? (
          <span className="flex items-center gap-1 truncate text-[12px] text-oat/50">
            <ActivityIcon kind={doing.icon} className="size-3" />
            <span className="truncate">{doing.text}</span>
          </span>
        ) : (
          user.custom_status && <span className="block truncate text-[12px] text-oat/45">{user.custom_status}</span>
        )}
      </span>
      {voiceHere && <Volume2 className="size-4 text-moss" aria-label="Em call" />}
      {unread && <span className="size-2 rounded-full bg-oat" />}
    </Link>
  );
}

/* ------------------------------------------------------------------ */
/* servidor                                                            */
/* ------------------------------------------------------------------ */

export function ServerSidebar({ server, activeId, page }: { server: Server; activeId: string | null; page?: ServerPage }) {
  const me = useStore((s) => s.me);
  const reads = useStore((s) => s.reads);
  const menu = useAnchor<HTMLButtonElement>();
  const router = useRouter();
  const myRole = server.members.find((m) => m.user.id === me?.id)?.role ?? "member";
  const admin = myRole !== "member";

  async function leaveServer() {
    if (!(await ask({ title: `Sair de ${server.name}?`, text: "Você só volta com um convite novo.", ok: "Sair", danger: true }))) return;
    try {
      await api(`/servers/${server.id}/members/${me!.id}`, { method: "DELETE" });
      router.replace("/app");
    } catch (e) {
      toast(errorText(e));
    }
  }

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <HuntSpot place="canais" />
      {/* capa do servidor */}
      <button
        type="button"
        onClick={(e) => menu.open(e.currentTarget)}
        className={`group relative w-full shrink-0 overflow-hidden text-left ${server.banner ? "h-[118px]" : "h-12"}`}
      >
        {server.banner && (
          <>
            <AnimImg media={server.banner} alt="" className="absolute inset-0 size-full object-cover" />
            <span className="absolute inset-0 bg-gradient-to-b from-cocoa-0/10 via-transparent to-cocoa-2" />
          </>
        )}
        <span className={`absolute inset-x-0 bottom-0 flex h-12 items-center gap-2 px-4 ${server.banner ? "" : "border-b border-cocoa-0/60 group-hover:bg-cocoa-3"}`}>
          <span className="min-w-0 flex-1 truncate font-display text-[19px] font-semibold text-oat drop-shadow-sm">{server.name}</span>
          <ChevronDown className="size-4 text-oat/70" />
        </span>
      </button>

      <Popover anchor={menu.rect} onClose={menu.close} side="bottom" className="w-[220px]">
        <div className="rounded-[14px] bg-cocoa-0 p-1.5 text-[14px]" onClick={menu.close}>
          <MenuItem icon={<UserPlus />} onClick={() => openModal({ kind: "invite", serverId: server.id })} accent>
            Convidar a turma
          </MenuItem>
          <MenuItem icon={<Settings />} onClick={() => openModal({ kind: "server-settings", serverId: server.id })}>
            {admin ? "Configurações do servidor" : "Soundboard e emojis"}
          </MenuItem>
          {admin && (
            <>
              <MenuItem icon={<Hash />} onClick={() => openModal({ kind: "create-channel", serverId: server.id, type: "text" })}>
                Criar canal de texto
              </MenuItem>
              <MenuItem icon={<Volume2 />} onClick={() => openModal({ kind: "create-channel", serverId: server.id, type: "voice" })}>
                Criar canal de voz
              </MenuItem>
              <MenuItem icon={<FolderPlus />} onClick={() => openModal({ kind: "category", serverId: server.id })}>
                Criar categoria
              </MenuItem>
            </>
          )}
          {myRole !== "owner" && (
            <MenuItem icon={<LogOut />} onClick={leaveServer} danger>
              Sair do servidor
            </MenuItem>
          )}
        </div>
      </Popover>

      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
        <div className="mt-3 space-y-px">
          <PageRows server={server} admin={admin} page={page} />
          {/* no celular a lista de membros não fica do lado: abre em gaveta */}
          <button
            type="button"
            onClick={() => useUI.setState({ navOpen: false, membersSheet: true })}
            className="flex h-9 w-full items-center gap-2 rounded-[9px] px-2 text-[15px] text-oat/55 hover:bg-cocoa-3 hover:text-oat/90 lg:hidden [&_svg]:size-[18px] [&_svg]:text-oat/40"
          >
            <Users />
            Membros
            <span className="ml-auto text-[12.5px] tabular-nums text-oat/35">{server.members.length}</span>
          </button>
        </div>
        <ChannelSections server={server} admin={admin} activeId={activeId} reads={reads} />
      </div>
    </div>
  );
}

function MenuItem({ icon, children, onClick, danger, accent }: { icon: React.ReactNode; children: React.ReactNode; onClick: () => void; danger?: boolean; accent?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex w-full items-center gap-2.5 rounded-[9px] px-2.5 py-2 text-left font-medium [&_svg]:size-4 ${
        danger ? "text-[#ff8f92] hover:bg-rust hover:text-oat" : accent ? "text-ember-2 hover:bg-ember hover:text-white" : "text-oat/80 hover:bg-cocoa-4 hover:text-oat"
      }`}
    >
      {icon}
      {children}
    </button>
  );
}

/* ------------------------------------------------------------------ */
/* atalhos do topo: quem administra esconde e muda a ordem              */
/* ------------------------------------------------------------------ */

/** Os atalhos do topo da lateral (o backend tem a mesma lista em PAGE_KEYS). */
export const SERVER_PAGES: { key: ServerPage; label: string; icon: React.ReactNode }[] = [
  { key: "guia", label: "Guia do servidor", icon: <Compass /> },
  { key: "hall", label: "Hall da Fama", icon: <Trophy /> },
  { key: "lista", label: "Onde paramos", icon: <TvMinimalPlay /> },
  { key: "noites", label: "Noite da turma", icon: <PartyPopper /> },
  { key: "retro", label: "Retrospectiva", icon: <CalendarDays /> },
  { key: "fantasy", label: "Fantasy", icon: <Crown /> },
];

/** Ordem do servidor; atalho novo (que ainda não está na lista salva) entra no fim. */
export function orderedPages(server: Server) {
  const saved = (server.page_order ?? []).filter((k): k is ServerPage => SERVER_PAGES.some((p) => p.key === k));
  const keys = [...saved, ...SERVER_PAGES.map((p) => p.key).filter((k) => !saved.includes(k))];
  return keys.map((k) => SERVER_PAGES.find((p) => p.key === k)!);
}

export async function savePages(server: Server, order: string[], hidden: string[]) {
  const before = useStore.getState().servers[server.id];
  if (before) useStore.setState((s) => ({ servers: { ...s.servers, [server.id]: { ...before, page_order: order, pages_hidden: hidden } } }));
  try {
    await api(`/servers/${server.id}`, { method: "PATCH", json: { page_order: order, pages_hidden: hidden } });
  } catch (e) {
    if (before) useStore.setState((s) => ({ servers: { ...s.servers, [server.id]: before } }));
    toast(errorText(e));
  }
}

const DRAG_PAGE = "application/x-cdg-atalho";

function PageRows({ server, admin, page }: { server: Server; admin: boolean; page?: ServerPage }) {
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const all = orderedPages(server);
  const hidden = server.pages_hidden ?? [];
  const keys: string[] = all.map((p) => p.key);
  // o guia só aparece ligado (ou para quem arruma)
  const shown = all.filter((p) => !hidden.includes(p.key) && (p.key !== "guia" || server.guide?.enabled || admin));
  const move = (key: string, to: number) => {
    const next = keys.filter((k) => k !== key);
    next.splice(Math.max(0, Math.min(to, next.length)), 0, key);
    void savePages(server, next, hidden);
  };
  return (
    <>
      {shown.map((p, i) => (
        <div
          key={p.key}
          draggable={admin}
          onDragStart={(e) => {
            e.dataTransfer.setData(DRAG_PAGE, p.key);
            e.dataTransfer.effectAllowed = "move";
            setDrag(p.key);
          }}
          onDragEnd={() => {
            setDrag(null);
            setOver(null);
          }}
          onDragOver={(e) => {
            if (!drag || !e.dataTransfer.types.includes(DRAG_PAGE)) return;
            e.preventDefault();
            setOver(p.key);
          }}
          onDrop={(e) => {
            if (!drag) return;
            e.preventDefault();
            if (drag !== p.key) move(drag, keys.filter((k) => k !== drag).indexOf(p.key));
            setDrag(null);
            setOver(null);
          }}
          onContextMenu={(e) => {
            if (!admin) return;
            e.preventDefault();
            const at = keys.indexOf(p.key);
            const prev = shown[i - 1]?.key;
            const nxt = shown[i + 1]?.key;
            const items: ContextItem[] = [];
            // a lista salva inclui os escondidos: o índice é sempre o da lista inteira
            if (prev) items.push({ label: "Subir", onClick: () => move(p.key, keys.indexOf(prev) - (keys.indexOf(prev) > at ? 1 : 0)) });
            if (nxt) items.push({ label: "Descer", onClick: () => move(p.key, keys.indexOf(nxt)) });
            items.push({ label: "Esconder do servidor", sep: items.length > 0, onClick: () => void savePages(server, keys, [...hidden, p.key]).then(() => toast(`${p.label} escondido. Para trazer de volta: Configurações do servidor > Canais.`)) });
            openContextMenu(e, items, p.label);
          }}
          className={`relative ${drag === p.key ? "opacity-40" : ""}`}
        >
          {over === p.key && drag !== p.key && <span className="pointer-events-none absolute inset-x-1 -top-px h-0.5 rounded-full bg-ember" />}
          <PageRow href={`/app/s/${server.id}/${p.key}`} active={page === p.key} icon={p.icon} label={p.label} />
        </div>
      ))}
    </>
  );
}

function PageRow({ href, active, icon, label }: { href: string; active: boolean; icon: React.ReactNode; label: string }) {
  return (
    <Link
      href={href}
      draggable={false}
      className={`flex h-9 items-center gap-2 rounded-[9px] px-2 text-[15px] [&_svg]:size-[18px] ${
        active ? "bg-cocoa-4 font-semibold text-oat [&_svg]:text-ember-2" : "text-oat/55 hover:bg-cocoa-3 hover:text-oat/90 [&_svg]:text-oat/40"
      }`}
    >
      {icon}
      {label}
    </Link>
  );
}

/* ------------------------------------------------------------------ */
/* canais: sem categoria no topo (Texto/Voz, como sempre), depois as categorias */
/* ------------------------------------------------------------------ */

const DRAG_CHANNEL = "application/x-cdg-canal";
const DRAG_CATEGORY = "application/x-cdg-categoria";
const COLLAPSED_KEY = "cdg:categorias-recolhidas";

/** Quais categorias você recolheu (só neste aparelho; não muda nada para a turma). */
function useCollapsed() {
  const [ids, setIds] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(COLLAPSED_KEY) || "[]");
    } catch {
      return [];
    }
  });
  const toggle = (id: string) =>
    setIds((cur) => {
      const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
      try {
        localStorage.setItem(COLLAPSED_KEY, JSON.stringify(next));
      } catch {
        /* sem armazenamento */
      }
      return next;
    });
  return [ids, toggle] as const;
}

type Section = { cat: Category | null; items: Channel[] };
const byPosition = (a: { position: number; id: string }, b: { position: number; id: string }) => a.position - b.position || (a.id < b.id ? -1 : 1);
const typed = (items: Channel[]) => [...items.filter((c) => c.type === "text"), ...items.filter((c) => c.type === "voice")];

function ChannelSections({ server, admin, activeId, reads }: { server: Server; admin: boolean; activeId: string | null; reads: Record<string, string> }) {
  const v = useVoice();
  const [collapsed, toggle] = useCollapsed();
  const [drag, setDrag] = useState<{ kind: "channel" | "category"; id: string } | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const cats = [...(server.categories ?? [])].sort(byPosition);
  const known = new Set(cats.map((c) => c.id));
  // categorias que eu escondi no guia ("Conferir canais"); a do canal aberto continua aparecendo
  const mine = useMine(server.id);
  const hidden = new Set(mine?.hidden_categories ?? []);
  const activeCat = server.channels.find((c) => c.id === activeId)?.category_id;
  const hiddenCount = cats.filter((c) => hidden.has(c.id) && c.id !== activeCat).length;
  const channels = [...server.channels].sort(byPosition);
  const sections: Section[] = [
    { cat: null, items: channels.filter((c) => !c.category_id || !known.has(c.category_id)) },
    ...cats.map((cat) => ({ cat, items: channels.filter((c) => c.category_id === cat.id) })),
  ];

  /** Grava a arrumação inteira. Já muda na tela na hora; se o servidor recusar, volta como estava. */
  async function save(next: Section[]) {
    const order = next.flatMap((sec) => typed(sec.items).map((c) => ({ id: c.id, category_id: sec.cat?.id ?? null })));
    const catOrder = next.flatMap((sec) => (sec.cat ? [sec.cat.id] : []));
    const before = useStore.getState().servers[server.id];
    if (before) {
      const pos = new Map(order.map((c, i) => [c.id, { position: i, category_id: c.category_id }]));
      const cpos = new Map(catOrder.map((id, i) => [id, i]));
      useStore.setState((st) => ({
        servers: {
          ...st.servers,
          [server.id]: {
            ...before,
            channels: before.channels.map((c) => ({ ...c, ...(pos.get(c.id) ?? {}) })),
            categories: (before.categories ?? []).map((c) => ({ ...c, position: cpos.get(c.id) ?? c.position })),
          },
        },
      }));
    }
    try {
      await api(`/servers/${server.id}/layout`, { method: "PUT", json: { categories: catOrder, channels: order } });
    } catch (e) {
      if (before) useStore.setState((st) => ({ servers: { ...st.servers, [server.id]: before } }));
      toast(errorText(e));
    }
  }

  function moveChannel(id: string, to: string | null, beforeId?: string) {
    const ch = server.channels.find((c) => c.id === id);
    if (!ch || id === beforeId) return;
    const next = sections.map((sec) => ({ cat: sec.cat, items: sec.items.filter((c) => c.id !== id) }));
    const target = next.find((sec) => (sec.cat?.id ?? null) === to);
    if (!target) return;
    const at = beforeId ? target.items.findIndex((c) => c.id === beforeId) : -1;
    if (at < 0) target.items.push({ ...ch, category_id: to });
    else target.items.splice(at, 0, { ...ch, category_id: to });
    void save(next);
  }

  function moveCategory(id: string, beforeId?: string) {
    if (id === beforeId) return;
    const loose = sections[0];
    const rest = sections.slice(1);
    const moving = rest.find((sec) => sec.cat?.id === id);
    if (!moving) return;
    const others = rest.filter((sec) => sec !== moving);
    const at = beforeId ? others.findIndex((sec) => sec.cat?.id === beforeId) : -1;
    if (at < 0) others.push(moving);
    else others.splice(at, 0, moving);
    void save([loose, ...others]);
  }

  /** Subir/descer um canal dentro da seção dele, entre os do mesmo tipo (no celular não dá para arrastar). */
  function nudge(ch: Channel, step: -1 | 1) {
    const sec = sections.find((x) => x.items.some((c) => c.id === ch.id));
    if (!sec) return;
    const same = typed(sec.items).filter((c) => c.type === ch.type);
    const i = same.findIndex((c) => c.id === ch.id);
    const swap = same[i + step];
    if (!swap) return;
    const items = typed(sec.items);
    const a = items.indexOf(ch);
    const b = items.indexOf(swap);
    [items[a], items[b]] = [items[b], items[a]];
    void save(sections.map((x) => (x === sec ? { cat: x.cat, items } : x)));
  }

  function channelMenu(ch: Channel): ContextItem[] {
    if (!admin) return [];
    const here = ch.category_id && known.has(ch.category_id) ? ch.category_id : null;
    return [
      { label: "Subir", onClick: () => nudge(ch, -1), sep: true },
      { label: "Descer", onClick: () => nudge(ch, 1) },
      ...(here ? [{ label: "Tirar da categoria", onClick: () => moveChannel(ch.id, null) }] : []),
      ...cats.filter((c) => c.id !== here).map((c) => ({ label: `Mover para ${c.name}`, onClick: () => moveChannel(ch.id, c.id) })),
    ];
  }

  function categoryMenu(e: React.MouseEvent, cat: Category) {
    const i = cats.findIndex((c) => c.id === cat.id);
    openContextMenu(
      e,
      [
        { label: collapsed.includes(cat.id) ? "Abrir categoria" : "Recolher categoria", onClick: () => toggle(cat.id) },
        ...(admin
          ? [
              { label: "Criar canal de texto aqui", onClick: () => openModal({ kind: "create-channel", serverId: server.id, type: "text", categoryId: cat.id }), sep: true },
              { label: "Criar canal de voz aqui", onClick: () => openModal({ kind: "create-channel", serverId: server.id, type: "voice", categoryId: cat.id }) },
              { label: "Renomear", onClick: () => openModal({ kind: "category", serverId: server.id, categoryId: cat.id }) },
              ...(i > 0 ? [{ label: "Subir categoria", onClick: () => moveCategory(cat.id, cats[i - 1].id) }] : []),
              ...(i < cats.length - 1 ? [{ label: "Descer categoria", onClick: () => moveCategory(cat.id, cats[i + 2]?.id) }] : []),
              {
                label: "Apagar categoria",
                danger: true,
                sep: true,
                onClick: async () => {
                  const ok = await ask({ title: `Apagar ${cat.name}?`, text: "Os canais dela continuam, só ficam sem categoria, no topo da lista.", ok: "Apagar", danger: true });
                  if (ok) await api(`/categories/${cat.id}`, { method: "DELETE" }).catch((err) => toast(errorText(err)));
                },
              },
            ]
          : []),
      ],
      cat.name,
    );
  }

  const end = () => {
    setDrag(null);
    setOver(null);
  };
  // arrastar um canal: solta em cima de outro canal (entra antes dele) ou no título da seção (vai para o fim)
  const channelDrop = (key: string, to: string | null, beforeId?: string) => ({
    onDragOver: (e: React.DragEvent) => {
      if (!admin || drag?.kind !== "channel" || !e.dataTransfer.types.includes(DRAG_CHANNEL)) return;
      e.preventDefault();
      e.stopPropagation();
      setOver(key);
    },
    onDrop: (e: React.DragEvent) => {
      if (drag?.kind !== "channel" || !e.dataTransfer.types.includes(DRAG_CHANNEL)) return;
      e.preventDefault();
      e.stopPropagation();
      moveChannel(drag.id, to, beforeId);
      end();
    },
  });

  const row = (c: Channel, to: string | null) => {
    const key = `ch:${c.id}`;
    return (
      <div
        key={c.id}
        draggable={admin}
        onDragStart={(e) => {
          // quem está na call também é arrastável (para levar a outra sala): esse arrastar não é do canal
          if (!admin || !(e.target as HTMLElement).closest("[data-nav-channel]")) return;
          e.dataTransfer.setData(DRAG_CHANNEL, c.id);
          e.dataTransfer.effectAllowed = "move";
          setDrag({ kind: "channel", id: c.id });
        }}
        onDragEnd={end}
        {...channelDrop(key, to, c.id)}
        className={`relative ${drag?.id === c.id ? "opacity-40" : ""}`}
      >
        {over === key && drag?.id !== c.id && <span className="pointer-events-none absolute inset-x-2 -top-px z-10 h-0.5 rounded-full bg-ember" />}
        {c.type === "text" ? (
          <TextRow server={server} channel={c} active={c.id === activeId} unread={c.id !== activeId && isUnread(c.id, c.last_message_id, reads)} adminItems={channelMenu(c)} />
        ) : (
          <VoiceRow server={server} channel={c} active={c.id === activeId} adminItems={channelMenu(c)} />
        )}
      </div>
    );
  };

  const [loose, ...rest] = sections;
  const looseText = loose.items.filter((c) => c.type === "text");
  const looseVoice = loose.items.filter((c) => c.type === "voice");
  const noCategories = cats.length === 0;
  return (
    <>
      {(noCategories || looseText.length > 0) && (
        <Group title="Texto" onAdd={admin ? () => openModal({ kind: "create-channel", serverId: server.id, type: "text" }) : undefined} drop={channelDrop("solto:texto", null)} lit={over === "solto:texto"}>
          {looseText.map((c) => row(c, null))}
        </Group>
      )}
      {(noCategories || looseVoice.length > 0) && (
        <Group title="Voz" onAdd={admin ? () => openModal({ kind: "create-channel", serverId: server.id, type: "voice" }) : undefined} drop={channelDrop("solto:voz", null)} lit={over === "solto:voz"}>
          {looseVoice.map((c) => row(c, null))}
        </Group>
      )}
      {rest.map(({ cat, items }) => {
        if (!cat) return null;
        if (hidden.has(cat.id) && cat.id !== activeCat) return null;
        // categoria vazia só aparece para quem arruma (os outros não teriam o que ver)
        if (!items.length && !admin) return null;
        const shut = collapsed.includes(cat.id);
        // recolhida: ainda mostra o canal aberto e a call em que você está
        const shown = shut ? typed(items).filter((c) => c.id === activeId || c.id === v.channelId) : typed(items);
        const key = `cat:${cat.id}`;
        return (
          <div key={cat.id} className={`mt-4 ${drag?.id === cat.id ? "opacity-40" : ""}`}>
            <div
              draggable={admin}
              onDragStart={(e) => {
                if (!admin) return;
                e.dataTransfer.setData(DRAG_CATEGORY, cat.id);
                e.dataTransfer.effectAllowed = "move";
                setDrag({ kind: "category", id: cat.id });
              }}
              onDragEnd={end}
              onDragOver={(e) => {
                if (!admin || !drag) return;
                if (!e.dataTransfer.types.includes(drag.kind === "channel" ? DRAG_CHANNEL : DRAG_CATEGORY)) return;
                e.preventDefault();
                setOver(key);
              }}
              onDrop={(e) => {
                if (!drag) return;
                e.preventDefault();
                if (drag.kind === "channel") moveChannel(drag.id, cat.id);
                else moveCategory(drag.id, cat.id);
                end();
              }}
              onContextMenu={(e) => categoryMenu(e, cat)}
              className={`group relative flex items-center rounded-[6px] pb-1 pl-0.5 pr-2 ${over === key ? (drag?.kind === "category" ? "" : "bg-ember/15") : ""}`}
            >
              {over === key && drag?.kind === "category" && <span className="pointer-events-none absolute inset-x-1 -top-1.5 h-0.5 rounded-full bg-ember" />}
              <button
                type="button"
                onClick={() => toggle(cat.id)}
                aria-expanded={!shut}
                className="label flex min-w-0 flex-1 items-center gap-0.5 text-left text-oat/40 hover:text-oat/75"
              >
                {shut ? <ChevronRight className="size-3 shrink-0" /> : <ChevronDown className="size-3 shrink-0" />}
                <span className="truncate">{cat.name}</span>
              </button>
              {admin && (
                <button
                  type="button"
                  onClick={() => openModal({ kind: "create-channel", serverId: server.id, type: "text", categoryId: cat.id })}
                  aria-label={`Criar canal em ${cat.name}`}
                  className="press grid size-6 place-items-center rounded-md text-oat/40 hover:bg-cocoa-4 hover:text-oat"
                >
                  <Plus className="size-3.5" />
                </button>
              )}
            </div>
            <div className="space-y-px">{shown.map((c) => row(c, cat.id))}</div>
            {admin && !items.length && !shut && <p className="px-2 py-1 text-[12.5px] text-oat/30">Arraste canais para cá.</p>}
          </div>
        );
      })}
      {hiddenCount > 0 && (
        <Link href={`/app/s/${server.id}/guia`} className="mt-4 flex items-center gap-2 rounded-[8px] px-2 py-1.5 text-[12.5px] text-oat/40 hover:bg-cocoa-3 hover:text-oat/75">
          <EyeOff className="size-3.5" /> {hiddenCount === 1 ? "1 categoria escondida" : `${hiddenCount} categorias escondidas`} · Conferir canais
        </Link>
      )}
    </>
  );
}

function Group({
  title,
  onAdd,
  children,
  drop,
  lit,
}: {
  title: string;
  onAdd?: () => void;
  children: React.ReactNode;
  drop?: { onDragOver: (e: React.DragEvent) => void; onDrop: (e: React.DragEvent) => void };
  lit?: boolean;
}) {
  return (
    <div className="mt-4">
      <div {...drop} className={`flex items-center rounded-[6px] px-2 pb-1 ${lit ? "bg-ember/15" : ""}`}>
        <span className="label flex-1 text-oat/40">{title}</span>
        {onAdd && (
          <button type="button" onClick={onAdd} aria-label={`Criar canal de ${title.toLowerCase()}`} className="press grid size-6 place-items-center rounded-md text-oat/40 hover:bg-cocoa-4 hover:text-oat">
            <Plus className="size-3.5" />
          </button>
        )}
      </div>
      <div className="space-y-px">{children}</div>
    </div>
  );
}

function TextRow({
  server,
  channel,
  active,
  unread: rawUnread,
  adminItems = [],
}: {
  server: Server;
  channel: Channel;
  active: boolean;
  unread: boolean;
  adminItems?: ContextItem[];
}) {
  const muted = useSilence((s) => isMuted(s, server.id, channel.id));
  const unread = rawUnread && !muted;
  return (
    <Link
      href={`/app/s/${server.id}/${channel.id}`}
      data-nav-channel
      onContextMenu={(e) =>
        openContextMenu(
          e,
          [
            { label: "Marcar como lida", onClick: () => markRead(channel.id, channel.last_message_id) },
            { label: useSilence.getState().channels.includes(channel.id) ? "Tirar o silêncio do canal" : "Silenciar canal", onClick: () => toggleChannelMute(channel.id) },
            { label: "Copiar link", onClick: () => void navigator.clipboard?.writeText(`${location.origin}/app/s/${server.id}/${channel.id}`).then(() => toast("Link copiado.")), sep: true },
            ...adminItems,
          ],
          `#${channel.name}`,
        )
      }
      className={`relative flex h-9 items-center gap-2 rounded-[9px] px-2 text-[15px] ${
        active ? "bg-cocoa-4 font-semibold text-oat" : unread ? "font-bold text-oat hover:bg-cocoa-3" : muted ? "text-oat/30 hover:bg-cocoa-3 hover:text-oat/60" : "text-oat/55 hover:bg-cocoa-3 hover:text-oat/90"
      }`}
    >
      {unread && <span className="absolute -left-2 top-1/2 h-2 w-1 -translate-y-1/2 rounded-r-full bg-oat" />}
      <Hash className="size-[17px] shrink-0 opacity-50" />
      <span className="truncate">{channel.name}</span>
      {muted && <BellOff className="ml-auto size-3.5 shrink-0 opacity-60" aria-label="Silenciado" />}
    </Link>
  );
}

const NO_ONE: DiscordVoiceMember[] = [];

function VoiceRow({ server, channel, active, adminItems = [] }: { server: Server; channel: Channel; active: boolean; adminItems?: ContextItem[] }) {
  const members = useStore((s) => s.voice[channel.id]) ?? [];
  // quem está na call do Discord ligada a esta (ponte de voz)
  const fromDiscord = useStore((s) => s.discordVoice[channel.id]) ?? NO_ONE;
  const music = useStore((s) => s.music[channel.id]);
  const me = useStore((s) => s.me);
  const v = useVoice();
  const here = v.channelId === channel.id;
  // solte alguém (arrastado da call) aqui para levar para esta sala
  const drop = useDropTarget((userId) => void moveToChannel(server, userId, channel.id, me?.id, v.join));
  return (
    <div {...drop.props} className={`rounded-[10px] ${drop.over ? "bg-ember/20 outline-2 outline-dashed outline-ember" : ""}`}>
      <Link
        href={`/app/s/${server.id}/${channel.id}`}
        data-nav-channel
        onContextMenu={adminItems.length ? (e) => openContextMenu(e, adminItems.map((x, i) => (i === 0 ? { ...x, sep: false } : x)), `🔊 ${channel.name}`) : undefined}
        onDoubleClick={async () => {
          // já está em outra call: um clique a mais por engano não pode tirar você de lá
          if (v.channelId && v.channelId !== channel.id) {
            const cur = server.channels.find((c) => c.id === v.channelId)?.name;
            const ok = await ask({
              title: "Trocar de call?",
              text: `Você está ${cur ? `na call 🔊 ${cur}` : "em outra call"}. Entrar em 🔊 ${channel.name} tira você de lá. Para pôr música na sua call, não precisa trocar: use /tocar em qualquer chat.`,
              ok: "Trocar de call",
            });
            if (!ok) return;
          }
          void v.join(channel.id);
        }}
        className={`flex h-9 items-center gap-2 rounded-[9px] px-2 text-[15px] ${
          active ? "bg-cocoa-4 font-semibold text-oat" : here ? "text-oat" : "text-oat/55 hover:bg-cocoa-3 hover:text-oat/90"
        }`}
        title="Clique para ver, clique duas vezes para entrar"
      >
        <Volume2 className={`size-[17px] shrink-0 ${here ? "text-moss" : "opacity-50"}`} />
        <span className="truncate">{channel.name}</span>
        {channel.user_limit ? (
          <span
            className={`ml-auto rounded-[5px] bg-cocoa-0 px-1 text-[11px] tabular-nums ${members.length >= channel.user_limit ? "text-rust" : "text-oat/45"}`}
            title={`Até ${channel.user_limit} pessoas`}
          >
            {String(members.length).padStart(2, "0")}/{String(channel.user_limit).padStart(2, "0")}
          </span>
        ) : (
          members.length > 0 && <span className="ml-auto text-[11.5px] tabular-nums text-oat/40">{members.length}</span>
        )}
      </Link>
      {(members.length > 0 || music || fromDiscord.length > 0) && (
        <ul className="mb-1 ml-7 mt-0.5 space-y-px">
          {members.map((m) => (
            <VoiceMemberRow key={m.user_id} m={m} serverId={server.id} />
          ))}
          {music && <DjRow music={music} />}
          {fromDiscord.map((m) => (
            <DiscordMemberRow key={`dc${m.id}`} m={m} />
          ))}
        </ul>
      )}
    </div>
  );
}

/** Quem está na call do Discord ligada (ponte de voz): escuta e fala com a call daqui. */
function DiscordMemberRow({ m }: { m: DiscordVoiceMember }) {
  const avatar = m.avatar ? { url: m.avatar, still: m.avatar.replace(/\.gif(\?|$)/, ".png$1"), animated: m.avatar.includes(".gif") } : null;
  return (
    <li className="flex h-8 items-center gap-2 rounded-[8px] px-1.5 text-[13.5px] text-oat/70" title={`${m.name} está na call pelo Discord`}>
      <Avatar name={m.name} avatar={avatar} accent="#5865f2" size={22} />
      <span className="min-w-0 flex-1 truncate">{m.name}</span>
      <span className="shrink-0 rounded-[5px] bg-[#5865f2] px-1 text-[9.5px] font-bold uppercase tracking-wide text-white">Discord</span>
      {m.deaf ? <HeadphoneOff className="size-3.5 text-rust" aria-label="Sem som" /> : m.mute && <MicOff className="size-3.5 text-rust" aria-label="Mudo" />}
    </li>
  );
}

/** O bot de música: aparece na call enquanto toca alguma coisa. */
function DjRow({ music }: { music: NowPlaying }) {
  return (
    <li
      className="flex h-8 items-center gap-2 rounded-[8px] px-1.5 text-[13.5px] text-oat/70"
      title={`${music.playing ? "Tocando" : "Pausado"}: ${music.title}${music.author ? ` · ${music.author}` : ""} (pedido por ${music.owner_name})`}
      aria-label={`DJ da call ${music.playing ? "tocando" : "pausado"}: ${music.title}`}
    >
      <span className={`grid size-[22px] shrink-0 place-items-center rounded-full bg-ember text-white ${music.playing ? "ring-2 ring-moss" : ""}`}>
        <Music2 className="size-3" />
      </span>
      <span className="min-w-0 flex-1 truncate">
        <span className="font-semibold text-oat/90">DJ</span> · {music.title}
      </span>
      {music.playing ? <span aria-hidden className="eq-bars shrink-0"><i /><i /><i /></span> : <Pause className="size-3.5 opacity-60" />}
      <span className="shrink-0 rounded-[5px] bg-ember/80 px-1 text-[9.5px] font-bold uppercase tracking-wide text-white">bot</span>
    </li>
  );
}

function VoiceMemberRow({ m, serverId }: { m: VoiceMember; serverId: string }) {
  const user = useUser(m.user_id);
  const v = useVoice();
  const me = useStore((s) => s.me);
  const server = useStore((s) => s.servers[serverId]);
  const game = useStore((s) => s.games[m.user_id]);
  const speaking = v.call.peers.find((p) => p.identity === m.user_id)?.speaking;
  const name = useNameInServer(serverId, m.user_id);
  if (!user) return null;
  // você pode se arrastar para outra sala; admin arrasta os outros
  const canDrag = m.user_id === me?.id || canModerate(server, me?.id, m.user_id);
  return (
    <li>
      <button
        type="button"
        {...dragProps(m.user_id, canDrag)}
        onClick={(e) => openProfile(user.id, e.currentTarget, serverId)}
        onContextMenu={(e) => openUserMenu(e, user.id, serverId)}
        title={game ? `Jogando ${game.name}` : undefined}
        className="group flex h-8 w-full items-center gap-2 rounded-[8px] px-1.5 text-left text-[13.5px] text-oat/70 hover:bg-cocoa-3 hover:text-oat"
      >
        <Avatar name={name} avatar={user.avatar} accent={user.accent} size={22} ring={speaking ? "var(--color-moss)" : undefined} />
        <span className="min-w-0 flex-1 truncate">{name}</span>
        {m.away && <Clock className="size-3.5 text-honey" aria-label="Já volto" />}
        {m.stream && <span className="rounded-[5px] bg-rust px-1 text-[9.5px] font-bold uppercase tracking-wide text-oat">ao vivo</span>}
        {m.video && <Video className="size-3.5 opacity-60" />}
        {m.sdeaf ? (
          <HeadphoneOff className="size-3.5 text-honey" aria-label="Sem som (admin)" />
        ) : m.smute ? (
          <MicOff className="size-3.5 text-honey" aria-label="Mutado por um admin" />
        ) : m.deaf ? (
          <HeadphoneOff className="size-3.5 text-rust" aria-label="Sem som" />
        ) : (
          !m.mic && <MicOff className="size-3.5 text-rust" aria-label="Mudo" />
        )}
      </button>
    </li>
  );
}
