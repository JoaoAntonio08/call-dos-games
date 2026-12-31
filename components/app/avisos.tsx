"use client";

import { AutoStatusSettings } from "./auto-status";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { create } from "zustand";
import { AtSign, Bell, Gamepad2, MessageCircle, Play, Volume2, X } from "lucide-react";
import { api, API_URL, errorText } from "@/lib/api";
import { alertPermission, systemAlert, type PhoneAlert } from "@/lib/aviso-sistema";
import { currentSub } from "@/lib/push";
import { takeNotes } from "@/lib/silencio-aviso";
import { oneAtATime, refreshSub, turnOnSub } from "@/lib/push-conta";
import { clientKind, markRead, nameInChannel, useStore } from "@/lib/store";
import { toast, useRoute } from "@/lib/ui";
import type { Me, Media, Message, User } from "@/lib/types";
import { Avatar, Toggle } from "./bits";
import { Barra } from "@/components/app/lista";
import { openMenuAt, type MenuItem } from "./context-menu";
import { channelMutedAt, cleanUntil, MUTE_FOR, mutedAt, nextExpiry, pruneMutes, serverMutedAt, untilOf, untilText, withMute, withoutMute, type MuteFor, type Mutes } from "@/lib/silencio";

/* ------------------------------------------------------------------ */
/* Avisos de mensagem: som e pop-up por tipo, silenciar, marcar lida    */
/* ------------------------------------------------------------------ */

/** O que fazer quando chega uma mensagem de um tipo. */
export type AlertMode = "ambos" | "som" | "popup" | "nada";
export type SoundId = "gota" | "cristal" | "bolha" | "arcade" | "sininho" | "classico";
type Kind = "dm" | "mention" | "server" | "call" | "friend";

interface Silence {
  /** legado: as versões antigas tinham só liga/desliga */
  enabled: boolean;
  servers: string[];
  channels: string[];
  /** silêncio com hora para acabar: id -> até quando (ms) */
  until: Record<string, number>;
  dm: AlertMode;
  mention: AlertMode;
  server: AlertMode;
  /** alguém abriu uma call vazia ou começou um minijogo */
  call: AlertMode;
  /** um amigo começou um jogo no PC */
  friend: AlertMode;
  dmSound: SoundId;
  serverSound: SoundId;
  /** 0 a 1 */
  volume: number;
  /** com o app minimizado ou em outra janela, usa o aviso do Windows */
  osPopup: boolean;
  /** com o app fechado, o aviso diz só quem mandou, sem o texto */
  hideText: boolean;
}

const DEFAULTS: Silence = {
  enabled: true,
  servers: [],
  channels: [],
  until: {},
  dm: "ambos",
  mention: "ambos",
  server: "ambos",
  call: "ambos",
  friend: "ambos",
  dmSound: "cristal",
  serverSound: "gota",
  volume: 0.6,
  osPopup: true,
  hideText: false,
};
const KEY = "cdg:avisos";
const MODES: AlertMode[] = ["ambos", "som", "popup", "nada"];
function load(): Silence {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || "{}") as Partial<Silence>;
    const s = { ...DEFAULTS, ...saved };
    // quem tinha desligado os avisos na versão antiga continua sem aviso
    if (saved.enabled === false && !saved.dm) s.dm = s.mention = s.server = "nada";
    for (const k of ["dm", "mention", "server", "call", "friend"] as const) if (!MODES.includes(s[k])) s[k] = DEFAULTS[k];
    if (!(s.dmSound in SOUNDS)) s.dmSound = DEFAULTS.dmSound;
    if (!(s.serverSound in SOUNDS)) s.serverSound = DEFAULTS.serverSound;
    s.until = cleanUntil(s.until);
    const now = pruneMutes(s, Date.now());
    if (now) Object.assign(s, now);
    s.volume = Math.max(0, Math.min(1, Number(s.volume) || 0));
    return s;
  } catch {
    return DEFAULTS;
  }
}
export const useSilence = create<Silence>(() => (typeof window === "undefined" ? DEFAULTS : load()));
function save(next: Partial<Silence>) {
  useSilence.setState(next);
  try {
    localStorage.setItem(KEY, JSON.stringify(useSilence.getState()));
  } catch {
    /* sem armazenamento: vale só nesta aba */
  }
}

export const isMuted = (s: Mutes, serverId: string | null | undefined, channelId: string) => mutedAt(s, serverId, channelId, Date.now());
export const isServerMuted = (s: Mutes, serverId: string) => serverMutedAt(s, serverId, Date.now());
export const isChannelMuted = (s: Mutes, channelId: string) => channelMutedAt(s, channelId, Date.now());

type MuteWhat = "servidor" | "canal" | "conversa";
const listOf = (what: MuteWhat) => (what === "servidor" ? "servers" : "channels");
const MUTE_LABEL: Record<MuteFor, string> = { "1h": "Por 1 hora", "8h": "Por 8 horas", amanha: "Até amanhã, 8h", sempre: "Sempre" };
const cap = (t: string) => t[0].toUpperCase() + t.slice(1);
/** "Servidor silenciado", "Conversa silenciada" */
const quiet = (what: MuteWhat) => `${cap(what)} silenciad${what === "conversa" ? "a" : "o"}`;

export function mute(what: MuteWhat, id: string, how: MuteFor) {
  const now = Date.now();
  const until = untilOf(how, now);
  save(withMute(useSilence.getState(), listOf(what), id, until));
  toast(`${quiet(what)} ${until === null ? "até você tirar" : untilText(until, now)}: sem aviso e sem bolinha de não lida.`);
}
export function unmute(what: MuteWhat, id: string) {
  save(withoutMute(useSilence.getState(), listOf(what), id));
  toast(`${cap(what)} sem silêncio de novo.`);
}

/** Itens de silêncio para o menu do botão direito: escolher por quanto tempo, mudar depois ou tirar. */
export function muteItems(e: React.MouseEvent, what: MuteWhat, id: string, title?: string): MenuItem[] {
  const { clientX: x, clientY: y } = e;
  const s = useSilence.getState();
  const on = what === "servidor" ? isServerMuted(s, id) : isChannelMuted(s, id);
  const pick = () => openMenuAt(x, y, MUTE_FOR.map((how) => ({ label: MUTE_LABEL[how], onClick: () => mute(what, id, how) })), title ? `Silenciar ${title}` : `Silenciar ${what}`);
  if (!on) return [{ label: `Silenciar ${what}…`, onClick: pick }];
  const until = untilText(s.until[id], Date.now());
  return [
    { label: until ? `Tirar o silêncio (${until})` : "Tirar o silêncio", onClick: () => unmute(what, id) },
    { label: "Mudar o tempo do silêncio…", onClick: pick },
  ];
}

/** Marca como lido tudo de um servidor (ou um canal). */
export function markServerRead(serverId: string) {
  const sv = useStore.getState().servers[serverId];
  if (!sv) return;
  for (const c of sv.channels) if (c.type === "text") markRead(c.id, c.last_message_id);
}

/* ------------------------------------------------------------------ sons (sintetizados, sem arquivo) */

type Note = { f: number; to?: number; at: number; dur: number; type?: OscillatorType; gain?: number };
export const SOUNDS: Record<SoundId, { label: string; notes: Note[] }> = {
  gota: { label: "Gota", notes: [{ f: 1480, to: 740, at: 0, dur: 0.22 }, { f: 1760, to: 1100, at: 0.07, dur: 0.18, gain: 0.45 }] },
  cristal: {
    label: "Cristal",
    notes: [
      { f: 1568, at: 0, dur: 0.9, type: "triangle" },
      { f: 2093, at: 0.08, dur: 1, type: "triangle", gain: 0.8 },
      { f: 3136, at: 0.08, dur: 0.6, gain: 0.25 },
    ],
  },
  bolha: { label: "Bolha", notes: [{ f: 380, to: 920, at: 0, dur: 0.13 }, { f: 520, to: 1250, at: 0.11, dur: 0.14, gain: 0.8 }] },
  arcade: {
    label: "Arcade",
    notes: [
      { f: 988, at: 0, dur: 0.08, type: "square", gain: 0.35 },
      { f: 1319, at: 0.08, dur: 0.3, type: "square", gain: 0.35 },
    ],
  },
  sininho: {
    label: "Sininho",
    notes: [
      { f: 1046.5, at: 0, dur: 1.3 },
      { f: 2637, at: 0, dur: 0.5, gain: 0.3 },
      { f: 1318.5, at: 0.12, dur: 1.2, gain: 0.8 },
    ],
  },
  classico: { label: "Clássico", notes: [{ f: 880, at: 0, dur: 0.45 }] },
};

let ctx: AudioContext | null = null;
export function playAlert(id: SoundId, volume: number) {
  if (volume <= 0) return;
  try {
    ctx ??= new AudioContext();
    const c = ctx;
    if (c.state === "suspended") void c.resume();
    const out = c.createGain();
    out.gain.value = Math.min(1, volume);
    out.connect(c.destination);
    for (const n of (SOUNDS[id] ?? SOUNDS.classico).notes) {
      const o = c.createOscillator();
      const g = c.createGain();
      o.type = n.type ?? "sine";
      const t = c.currentTime + 0.01 + n.at;
      o.frequency.setValueAtTime(n.f, t);
      if (n.to) o.frequency.exponentialRampToValueAtTime(n.to, t + n.dur * 0.8);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.2 * (n.gain ?? 1), t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t + n.dur);
      o.connect(g).connect(out);
      o.start(t);
      o.stop(t + n.dur + 0.05);
    }
  } catch {
    /* sem áudio */
  }
}

/* ------------------------------------------------------------------ pop-ups */

interface Popup {
  id: number;
  kind: Kind;
  channelId: string;
  title: string;
  where: string;
  body: string;
  path: string;
  avatar: Media | null;
  accent: string;
  /** quantas mensagens juntou (mesmo canal em seguida) */
  count: number;
  /** nome da foto quando o título não é o nome da pessoa (aviso de call) */
  person?: string;
}
const usePopups = create<{ list: Popup[] }>(() => ({ list: [] }));
let popupSeq = 0;
function pushPopup(p: Omit<Popup, "id" | "count">) {
  usePopups.setState((s) => {
    const same = s.list.find((x) => x.channelId === p.channelId && x.kind === p.kind);
    // mesma conversa: atualiza o cartão que já está na tela em vez de empilhar
    const rest = s.list.filter((x) => x !== same);
    return { list: [...rest, { ...p, id: ++popupSeq, count: (same?.count ?? 0) + 1 }].slice(-3) };
  });
}
const closePopup = (id: number) => usePopups.setState((s) => ({ list: s.list.filter((x) => x.id !== id) }));

const KIND_LABEL: Record<Kind, string> = { dm: "Mensagem direta", mention: "Te mencionou", server: "Servidor", call: "Call", friend: "Amigo jogando" };
const KIND_ICON = { dm: MessageCircle, mention: AtSign, server: Bell, call: Volume2, friend: Gamepad2 };
const LIFE = 6500;

function PopupCard({ p, onOpen }: { p: Popup; onOpen: (p: Popup) => void }) {
  const [hover, setHover] = useState(false);
  const Icon = KIND_ICON[p.kind];
  useEffect(() => {
    if (hover) return;
    const t = window.setTimeout(() => closePopup(p.id), LIFE);
    return () => window.clearTimeout(t);
  }, [hover, p.id]);
  return (
    <div
      role="alert"
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      className="notif-in group pointer-events-auto relative w-[340px] max-w-[calc(100vw-32px)] overflow-hidden rounded-[16px] p-px shadow-[0_18px_50px_-12px_rgba(0,0,0,.7)]"
      style={{ background: `linear-gradient(135deg, ${p.accent}, color-mix(in srgb, ${p.accent} 25%, transparent) 55%, rgba(255,255,255,.08))` }}
    >
      <div className="relative overflow-hidden rounded-[15px] bg-cocoa-1/95 backdrop-blur-xl">
        <span aria-hidden className="notif-shine pointer-events-none absolute inset-0" />
        <span
          aria-hidden
          className="pointer-events-none absolute -left-10 -top-12 size-36 rounded-full opacity-30 blur-2xl"
          style={{ background: p.accent }}
        />
        <button type="button" onClick={() => onOpen(p)} className="relative flex w-full gap-3 p-3.5 pr-9 text-left">
          <span className="relative">
            <Avatar name={p.person ?? p.title} avatar={p.avatar} accent={p.accent} size={42} />
            <span className="absolute -bottom-1 -right-1 grid size-5 place-items-center rounded-full bg-ember text-white ring-2 ring-cocoa-1">
              <Icon className="size-3" />
            </span>
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex items-baseline gap-2">
              <span className="truncate text-[14.5px] font-bold text-oat">{p.title}</span>
              {p.count > 1 && <span className="shrink-0 rounded-full bg-ember px-1.5 text-[10.5px] font-bold text-white">{p.count}</span>}
            </span>
            <span className="block truncate text-[11.5px] font-semibold uppercase tracking-wide text-ember-2">{p.where}</span>
            <span className="mt-1 line-clamp-2 block text-[13.5px] leading-snug text-oat/80">{p.body}</span>
          </span>
        </button>
        <button
          type="button"
          onClick={() => closePopup(p.id)}
          aria-label="Fechar aviso"
          className="absolute right-2 top-2 grid size-6 place-items-center rounded-full text-oat/40 hover:bg-cocoa-4 hover:text-oat"
        >
          <X className="size-3.5" />
        </button>
        <span
          key={`${p.id}-${hover}`}
          aria-hidden
          className="notif-life absolute bottom-0 left-0 h-[3px] w-full origin-left"
          style={{ background: p.accent, animationDuration: `${LIFE}ms`, animationPlayState: hover ? "paused" : "running" }}
        />
      </div>
    </div>
  );
}

function PopupStack({ onOpen }: { onOpen: (p: Popup) => void }) {
  const list = usePopups((s) => s.list);
  if (!list.length) return null;
  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-[90] flex flex-col items-end gap-2.5" aria-live="polite">
      {list.map((p) => (
        <PopupCard key={p.id} p={p} onOpen={onOpen} />
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ quem escuta as mensagens */

const mentionRe = (username: string) => new RegExp(`(^|[^\\w@])@(${username.replace(/\./g, "\\.")}|todos|everyone)(?![\\w.])`, "i");
const soundOk = (m: AlertMode) => m === "ambos" || m === "som";
const popupOk = (m: AlertMode) => m === "ambos" || m === "popup";

const faceOf = (u: User): PhoneAlert["from"] => ({ name: u.display_name, avatar: u.avatar?.still, accent: u.accent });

/** Passa para este aparelho os canais silenciados pelo botão do aviso. Nunca encurta um silêncio que já existe. */
async function applyNotes() {
  const now = Date.now();
  for (const [id, until] of Object.entries(cleanUntil(await takeNotes()))) {
    const s = useSilence.getState();
    if (until <= now || (s.channels.includes(id) && (s.until[id] ?? Infinity) >= until)) continue;
    save(withMute(s, "channels", id, until));
  }
}

/** Fica ouvindo as mensagens novas e avisa (som e/ou pop-up) do jeito que a pessoa escolheu. */
export function MessageAlerts() {
  const router = useRouter();
  const route = useRoute();
  const routeRef = useRef(route);
  const lastSound = useRef<Record<string, number>>({});
  useEffect(() => {
    routeRef.current = route;
  });

  // tocou no aviso do celular: o service worker traz o app para a frente e diz qual conversa abrir
  useEffect(() => {
    const sw = typeof navigator !== "undefined" ? navigator.serviceWorker : undefined;
    const on = (e: MessageEvent) => {
      const url = e.data?.type === "cdg:abrir" ? e.data.url : null;
      if (typeof url === "string" && /^\/app(\/|$)/.test(url)) router.push(url);
      if (e.data?.type === "cdg:silenciou") void applyNotes();
    };
    sw?.addEventListener("message", on);
    return () => sw?.removeEventListener("message", on);
  }, [router]);

  useEffect(() => {
    const go = (path: string) => router.push(path);
    const on = (e: Event) => {
      const m = (e as CustomEvent<Message>).detail;
      const st = useStore.getState();
      const me = st.me;
      const sil = useSilence.getState();
      if (!me || !m.author || m.author.id === me.id || m.ephemeral) return;
      const dm = st.dms.find((d) => d.id === m.channel_id);
      const server = dm ? undefined : Object.values(st.servers).find((s) => s.channels.some((c) => c.id === m.channel_id));
      if (!dm && !server) return;
      if (isMuted(sil, server?.id, m.channel_id)) return;
      const kind: Kind = dm ? "dm" : mentionRe(me.username).test(m.content) ? "mention" : "server";
      // o servidor escolheu "só @menções" como aviso padrão: o resto só acende a bolinha de não lida
      if (kind === "server" && server?.default_notify === "mentions") return;
      const mode = sil[kind];
      if (mode === "nada") return;
      const r = routeRef.current;
      const visible = document.hasFocus() && !document.hidden;
      const looking = visible && ((r.kind === "dm" && r.id === m.channel_id) || (r.kind === "server" && r.channelId === m.channel_id));
      if (looking) return;

      // som: no máximo um a cada 1,5 s por conversa, para uma conversa animada não virar sirene
      if (soundOk(mode)) {
        const now = Date.now();
        if (now - (lastSound.current[m.channel_id] ?? 0) > 1500) {
          lastSound.current[m.channel_id] = now;
          playAlert(kind === "server" ? sil.serverSound : sil.dmSound, sil.volume);
        }
      }
      if (!popupOk(mode)) return;

      const title = dm ? m.author.display_name : nameInChannel(m.channel_id, m.author.id, m.author.display_name);
      const chName = server?.channels.find((c) => c.id === m.channel_id)?.name ?? "canal";
      const where = dm ? KIND_LABEL.dm : `${kind === "mention" ? "Te mencionou · " : ""}#${chName} · ${server?.name ?? ""}`;
      const path = dm ? `/app/dm/${m.channel_id}` : `/app/s/${server?.id}/${m.channel_id}`;
      const body = (m.content || m.forward?.text || (m.attachments?.length ? "📎 Anexo" : "Mensagem nova")).slice(0, 180);
      const { avatar, accent } = m.author;
      const inApp = () => pushPopup({ kind, channelId: m.channel_id, title, where, body, path, avatar: avatar ?? null, accent: accent || "#5865f2" });
      const phone: PhoneAlert = {
        title: dm ? title : `${title} em #${chName}`,
        from: { name: title, avatar: avatar?.still, accent },
        mute: { id: m.channel_id, what: dm ? "conversa" : "canal", api: API_URL },
      };
      // app minimizado ou em outra janela: aviso do sistema (o som já tocou aqui, ele vem sem som)
      if (!visible && sil.osPopup) void systemAlert({ title: `${title} (${where})`, body, tag: `msg-${m.channel_id}`, path, phone }, clientKind() === "mobile", go).then((ok) => ok || inApp());
      else inApp();
    };
    window.addEventListener("cdg:message", on);
    return () => window.removeEventListener("cdg:message", on);
  }, [router]);

  // alguém abriu uma call ou começou um minijogo (o servidor já tirou quem está na call e quem não vê o canal)
  useEffect(() => {
    const go = (path: string) => router.push(path);
    const on = (e: Event) => {
      const d = (e as CustomEvent<CallAlert>).detail;
      const sil = useSilence.getState();
      if (isMuted(sil, d.server_id, d.channel_id) || sil.call === "nada") return;
      if (useStore.getState().me?.status === "dnd") return;
      const title = d.kind === "game" ? `${d.by.display_name} começou ${d.game}` : `${d.by.display_name} entrou na call`;
      const where = `🔊 ${d.channel_name} · ${d.server_name}`;
      const body = d.kind === "game" ? "Chega mais, ainda dá para entrar na partida." : "A call estava vazia. Bora?";
      const path = `/app/s/${d.server_id}/${d.channel_id}`;
      if (soundOk(sil.call)) playAlert(sil.serverSound, sil.volume);
      if (!popupOk(sil.call)) return;
      const visible = document.hasFocus() && !document.hidden;
      const inApp = () => pushPopup({ kind: "call", channelId: `call-${d.channel_id}`, title, where, body, path, avatar: d.by.avatar ?? null, accent: d.by.accent || "#5865f2", person: d.by.display_name });
      if (!visible && sil.osPopup) void systemAlert({ title, body: `${where}. ${body}`, tag: `call-${d.channel_id}`, path, phone: { from: faceOf(d.by), mute: { id: d.channel_id, what: "canal", api: API_URL } } }, clientKind() === "mobile", go).then((ok) => ok || inApp());
      else inApp();
    };
    window.addEventListener("cdg:call-alert", on);
    return () => window.removeEventListener("cdg:call-alert", on);
  }, [router]);

  // um amigo começou um jogo no PC
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<{ game: string; by: User }>).detail;
      const sil = useSilence.getState();
      if (sil.friend === "nada" || useStore.getState().me?.status === "dnd") return;
      if (soundOk(sil.friend)) playAlert(sil.serverSound, sil.volume);
      if (!popupOk(sil.friend)) return;
      const title = `${d.by.display_name} está jogando ${d.game}`;
      const body = "Chama para jogar junto?";
      const dm = useStore.getState().dms.find((x) => x.recipients.length === 1 && x.recipients[0].id === d.by.id);
      const path = dm ? `/app/dm/${dm.id}` : "/app";
      const inApp = () => pushPopup({ kind: "friend", channelId: `jogo-${d.by.id}`, title: `${d.by.display_name} está jogando`, where: d.game, body, path, avatar: d.by.avatar ?? null, accent: d.by.accent || "#5865f2", person: d.by.display_name });
      const visible = document.hasFocus() && !document.hidden;
      if (!visible && sil.osPopup) void systemAlert({ title, body, tag: `jogo-${d.by.id}`, path, phone: { from: faceOf(d.by) } }, clientKind() === "mobile", (p) => router.push(p)).then((ok) => ok || inApp());
      else inApp();
    };
    window.addEventListener("cdg:friend-playing", on);
    return () => window.removeEventListener("cdg:friend-playing", on);
  }, [router]);

  // com o app fechado vale o que o aparelho mandou: mudou silêncio ou o aviso de call, manda de novo
  useEffect(() => {
    let t: number | undefined;
    // ao abrir: a inscrição deste navegador passa para a sessão de agora
    void syncPush();
    const unsub = useSilence.subscribe((s, prev) => {
      if ((["servers", "channels", "until", "call", "friend", "dm", "mention", "hideText"] as const).every((k) => s[k] === prev[k])) return;
      window.clearTimeout(t);
      t = window.setTimeout(() => void syncPush(), 800);
    });
    return () => {
      unsub();
      window.clearTimeout(t);
    };
  }, []);

  // silêncio com hora marcada: na hora certa ele sai sozinho (e a bolinha de não lida volta)
  useEffect(() => {
    let t: number | undefined;
    const arm = () => {
      window.clearTimeout(t);
      const next = nextExpiry(useSilence.getState());
      if (next !== null) t = window.setTimeout(tick, Math.min(Math.max(next - Date.now(), 0) + 50, 2 ** 31 - 1));
    };
    const tick = () => {
      const left = pruneMutes(useSilence.getState(), Date.now());
      if (left) save(left);
      else arm();
    };
    tick();
    const unsub = useSilence.subscribe((s, prev) => s.until !== prev.until && arm());
    // o computador dormiu: o relógio do navegador atrasa, então confere ao voltar
    window.addEventListener("focus", tick);
    return () => {
      unsub();
      window.clearTimeout(t);
      window.removeEventListener("focus", tick);
    };
  }, []);

  // abriu a conversa: o aviso dela some
  useEffect(() => {
    const id = route.kind === "dm" ? route.id : route.kind === "server" ? route.channelId : null;
    if (id) usePopups.setState((s) => ({ list: s.list.filter((x) => x.channelId !== id) }));
  }, [route]);

  return (
    <PopupStack
      onOpen={(p) => {
        closePopup(p.id);
        router.push(p.path);
      }}
    />
  );
}

/* ------------------------------------------------------------------ aba "Notificações" */

const MODE_LABEL: Record<AlertMode, string> = { ambos: "Som e pop-up", som: "Só som", popup: "Só pop-up", nada: "Nada" };

function ModePicker({ value, onChange, label }: { value: AlertMode; onChange: (m: AlertMode) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="grid grid-cols-4 gap-1 rounded-[11px] bg-cocoa-3 p-1">
      {MODES.map((m) => (
        <button
          key={m}
          type="button"
          role="radio"
          aria-checked={value === m}
          onClick={() => onChange(m)}
          className={`rounded-[8px] px-2 py-1.5 text-[12.5px] font-semibold transition-colors ${value === m ? "bg-ember text-white shadow" : "text-oat/60 hover:bg-cocoa-4 hover:text-oat"}`}
        >
          {MODE_LABEL[m]}
        </button>
      ))}
    </div>
  );
}

function SoundPicker({ value, onChange, label, volume }: { value: SoundId; onChange: (s: SoundId) => void; label: string; volume: number }) {
  return (
    <div>
      <p className="mb-1.5 text-[13px] font-medium text-oat/80">{label}</p>
      <div className="flex flex-wrap gap-1.5">
        {(Object.keys(SOUNDS) as SoundId[]).map((id) => (
          <button
            key={id}
            type="button"
            aria-pressed={value === id}
            onClick={() => {
              onChange(id);
              playAlert(id, Math.max(volume, 0.25));
            }}
            className={`press flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12.5px] font-semibold transition-colors ${value === id ? "bg-ember text-white" : "bg-cocoa-3 text-oat/70 hover:bg-cocoa-4 hover:text-oat"}`}
          >
            <Play className="size-3" /> {SOUNDS[id].label}
          </button>
        ))}
      </div>
    </div>
  );
}

const ROWS: { kind: Kind; title: string; hint: string }[] = [
  { kind: "dm", title: "Mensagens diretas", hint: "Quando alguém te chama no privado." },
  { kind: "mention", title: "Menções", hint: "Quando alguém escreve @seunome ou @todos num servidor." },
  { kind: "server", title: "Mensagens dos servidores", hint: "Qualquer mensagem nova nos canais que não estão silenciados." },
  { kind: "call", title: "Calls e minijogos", hint: "Quando alguém entra numa call vazia ou começa um minijogo. No máximo um aviso por call a cada 10 minutos." },
  { kind: "friend", title: "Amigos jogando", hint: "Quando um amigo começa um jogo no PC. No máximo um aviso por jogo a cada 3 horas." },
];

export function NotificationsTab() {
  const sil = useSilence();
  const servers = useStore((s) => s.servers);
  const me = useStore((s) => s.me);
  const [perm, setPerm] = useState(alertPermission);
  const mobile = clientKind() === "mobile";
  const dms = useStore((s) => s.dms);
  const mutedServers = sil.servers.filter((id) => servers[id] && isServerMuted(sil, id));
  const mutedChannels = sil.channels
    .filter((id) => isChannelMuted(sil, id))
    .map((id) => {
      const dm = dms.find((d) => d.id === id);
      if (dm) return { id, label: dm.recipients.map((u) => u.display_name).join(", ") || "Conversa", what: "conversa" as const };
      const sv = Object.values(servers).find((s) => s.channels.some((c) => c.id === id));
      const ch = sv?.channels.find((c) => c.id === id);
      return sv && ch ? { id, label: `#${ch.name} · ${sv.name}`, what: "canal" as const } : null;
    })
    .filter((x) => !!x);

  async function askPermission() {
    if (alertPermission() === "default") await Notification.requestPermission().catch(() => {});
    setPerm(alertPermission());
    return alertPermission();
  }

  /** No celular o teste é o aviso do próprio celular, o mesmo que chega com o app fora da frente. No PC, o cartão do app. */
  async function testAlert() {
    playAlert(sil.dmSound, sil.volume);
    if (mobile && sil.osPopup) {
      await askPermission();
      if (await systemAlert({ title: "Teste de aviso", body: "É assim que as mensagens chegam neste celular.", tag: "teste", path: "/app" }, true, () => {})) return;
    }
    pushPopup({
      kind: "dm",
      channelId: "teste",
      title: me?.display_name ?? "Você",
      where: "Teste de aviso",
      body: mobile ? "É assim que as mensagens novas aparecem com o app aberto." : "É assim que as mensagens novas vão aparecer. Passe o mouse para o aviso ficar parado.",
      path: "/app",
      avatar: me?.avatar ?? null,
      accent: me?.accent || "#5865f2",
    });
  }

  const osLabel = mobile ? "Aviso do celular com o app em segundo plano" : "Aviso do Windows com o app minimizado";
  return (
    <div className="max-w-xl">
      <AutoStatusSettings />
      <h2 className="mb-6 pr-10 font-display text-[30px] leading-tight">Notificações</h2>

      <section className="mb-8 space-y-5">
        <p className="label text-oat/55">Quando avisar</p>
        {ROWS.map((r) => (
          <div key={r.kind}>
            <p className="text-[14.5px] font-medium">{r.title}</p>
            <p className="mb-2 text-[12.5px] text-oat/45">{r.hint}</p>
            <ModePicker value={sil[r.kind]} onChange={(m) => save({ [r.kind]: m })} label={r.title} />
          </div>
        ))}
        <GameChoice field="share_playing" title="Avisar meus amigos quando eu jogar" hint="Vale para os jogos que aparecem no seu perfil. Invisível, ninguém é avisado." />
        <GameChoice
          field="share_games"
          title="Jogos em comum"
          hint="Guarda o nome dos jogos que você abre, para mostrar no perfil de um amigo os que vocês dois jogam. Desligar apaga a sua lista."
        />
        <GameChoice field="count_songs" title="Contar as músicas que eu ouço nas calls" hint="Para a sua retrospectiva mostrar as que você mais ouviu. Só você vê. Desligar apaga a conta." />
      </section>

      <section className="mb-8 space-y-4">
        <p className="label text-oat/55">Som</p>
        <SoundPicker label="Mensagens diretas e menções" value={sil.dmSound} onChange={(s) => save({ dmSound: s })} volume={sil.volume} />
        <SoundPicker label="Mensagens dos servidores" value={sil.serverSound} onChange={(s) => save({ serverSound: s })} volume={sil.volume} />
        <label className="block">
          <span className="mb-1.5 flex justify-between text-[13px] font-medium text-oat/80">
            Volume <span className="text-oat/45">{Math.round(sil.volume * 100)}%</span>
          </span>
          <Barra
            min={0}
            max={1}
            step={0.05}
            value={sil.volume}
            onChange={(e) => save({ volume: Number(e.target.value) })}
            onPointerUp={() => playAlert(sil.dmSound, sil.volume)}
            className="w-full text-oat"
            aria-label="Volume dos avisos"
          />
        </label>
      </section>

      <section className="mb-8">
        <p className="label mb-3 text-oat/55">Pop-up</p>
        <label className="flex items-center justify-between gap-4 py-1">
          <span>
            <span className="block text-[14.5px] font-medium">{osLabel}</span>
            <span className="block text-[12.5px] text-oat/45">{mobile ? "Quando você está em outro app e o Call dos Games continua aberto atrás." : "Com o app aberto na frente, o aviso aparece no canto da tela do próprio app."}</span>
          </span>
          <Toggle
            checked={sil.osPopup}
            onChange={(v) => {
              save({ osPopup: v });
              if (v) void askPermission();
            }}
            label={osLabel}
          />
        </label>
        {sil.osPopup && (perm === "denied" || perm === "sem-suporte") && (
          <p className="mt-2 rounded-[10px] bg-honey/15 px-3 py-2 text-[12.5px] text-honey">
            {!mobile
              ? "O navegador bloqueou as notificações deste site. Com a aba em segundo plano o aviso aparece quando você voltar; para ver fora da aba, libere as notificações no cadeado da barra de endereço."
              : perm === "denied"
                ? "O celular está bloqueando os avisos. Libere nas configurações do celular, em Notificações do Call dos Games (ou do navegador, se você usa pelo site)."
                : "Este navegador não mostra avisos do celular. No iPhone, abra pelo Safari, toque em Compartilhar e em Adicionar à Tela de Início, e use o app por lá."}
          </p>
        )}
        <button
          type="button"
          onClick={() => void testAlert()}
          className="btn-ember mt-4 px-4 py-2 text-[14px]"
        >
          Testar aviso
        </button>
      </section>

      <PushSection />

      <section>
        <p className="label mb-2 text-oat/55">Silenciados</p>
        <p className="mb-3 text-[12.5px] text-oat/45">Clique com o botão direito num servidor, canal ou conversa (no celular, segure o dedo) e escolha por quanto tempo: sem aviso e sem bolinha de não lida.</p>
        {mutedServers.length + mutedChannels.length === 0 ? (
          <p className="text-[13.5px] text-oat/40">Nada silenciado.</p>
        ) : (
          <ul className="space-y-1.5">
            {mutedServers.map((id) => (
              <li key={id} className="flex items-center justify-between rounded-[10px] bg-cocoa-3 px-3 py-2 text-[14px]">
                <span className="min-w-0 truncate">
                  {servers[id].name} <MutedUntil until={sil.until[id]} />
                </span>
                <button type="button" onClick={() => unmute("servidor", id)} className="shrink-0 pl-3 text-[12.5px] font-semibold text-ember-2 hover:underline">
                  Tirar o silêncio
                </button>
              </li>
            ))}
            {mutedChannels.map((c) => (
              <li key={c.id} className="flex items-center justify-between rounded-[10px] bg-cocoa-3 px-3 py-2 text-[14px]">
                <span className="min-w-0 truncate">
                  {c.label} <MutedUntil until={sil.until[c.id]} />
                </span>
                <button type="button" onClick={() => unmute(c.what, c.id)} className="shrink-0 pl-3 text-[12.5px] font-semibold text-ember-2 hover:underline">
                  Tirar o silêncio
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function MutedUntil({ until }: { until?: number }) {
  // eslint-disable-next-line react-hooks/purity -- só escolhe entre "hoje" e "amanhã"
  return <span className="text-[12.5px] text-oat/45">{until ? untilText(until, Date.now()) : "sempre"}</span>;
}

/** O que os meus amigos ficam sabendo dos meus jogos: o aviso de quando eu começo e a lista de jogos em comum. */
function GameChoice({ field, title, hint }: { field: "share_playing" | "share_games" | "count_songs"; title: string; hint: string }) {
  // a conta das músicas nasce desligada; as outras duas, ligadas
  const on = useStore((s) => (field === "count_songs" ? s.me?.count_songs === true : s.me?.[field] !== false));
  const [busy, setBusy] = useState(false);
  const change = async (v: boolean) => {
    setBusy(true);
    try {
      const me = await api<Me>("/me", { method: "PATCH", json: { [field]: v } });
      useStore.setState({ me });
    } catch (e) {
      toast(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex items-center justify-between gap-4">
      <span>
        <span className="block text-[14.5px] font-medium">{title}</span>
        <span className="block text-[12.5px] text-oat/45">{hint}</span>
      </span>
      <Toggle checked={on} disabled={busy} onChange={(v) => void change(v)} label={title} />
    </div>
  );
}

/* ------------------------------------------------------------------ avisos com o app fechado (Web Push) */

interface CallAlert {
  kind: "call" | "game";
  server_id: string;
  server_name: string;
  channel_id: string;
  channel_name: string;
  game: string;
  by: User;
}

/** O navegador dá conta? (o app de PC e o de Android avisam enquanto estão abertos ou na bandeja) */
export function pushSupported() {
  return typeof window !== "undefined" && clientKind() !== "desktop" && !(window as unknown as { cdgAndroid?: unknown }).cdgAndroid && "serviceWorker" in navigator && "PushManager" in window;
}

/** Android, mas fora do app instalado (o APK ou o "instalar" do Chrome). */
function androidBrowser() {
  let app = false;
  try {
    app = !!sessionStorage.getItem("cdg:app");
  } catch {
    /* sem armazenamento */
  }
  return /Android/i.test(navigator.userAgent) && !app && !window.matchMedia("(display-mode: standalone)").matches;
}

/** optIn só quando a pessoa liga o botão: abrir o app com outra conta não pode autorizar por ela. */
async function sendSub(sub: PushSubscription, optIn: boolean) {
  const j = sub.toJSON();
  const sil = useSilence.getState();
  const r = await api<{ linked?: boolean }>("/push/inscrever", {
    json: { endpoint: sub.endpoint, p256dh: j.keys?.p256dh ?? "", auth: j.keys?.auth ?? "", calls: sil.call !== "nada", friends: sil.friend !== "nada", muted_servers: sil.servers, muted_channels: sil.channels,
      mute_until: sil.until, messages: sil.dm !== "nada", mentions: sil.mention !== "nada", hide_text: sil.hideText, opt_in: optIn },
  });
  return r.linked !== false;
}

/** Devolve se este navegador está ligado para esta conta (null: não deu para saber agora). */
async function syncPush(): Promise<boolean | null> {
  await applyNotes(); // antes de mandar os silêncios daqui, que senão apagariam os do aviso no servidor
  if (!pushSupported()) return false;
  try {
    return await oneAtATime(async () => refreshSub(await currentSub(), sendSub));
  } catch {
    return null; // tenta de novo na próxima mudança
  }
}

function fromB64u(s: string) {
  const raw = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (s.length % 4)) % 4));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

/** "Avisos com o app fechado": liga o service worker e inscreve este navegador. */
export function PushSection() {
  const [state, setState] = useState<"carregando" | "sem-suporte" | "sem-chave" | "ligado" | "desligado">("carregando");
  const [busy, setBusy] = useState(false);
  const hideText = useSilence((s) => s.hideText);
  useEffect(() => {
    let alive = true;
    (async () => {
      if (!pushSupported()) return alive && setState("sem-suporte");
      const { key } = await api<{ key: string | null }>("/push/chave").catch(() => ({ key: null }));
      if (!key) return alive && setState("sem-chave");
      const on = (await syncPush()) ?? Boolean(await currentSub().catch(() => null));
      if (alive) setState(on ? "ligado" : "desligado");
    })();
    return () => {
      alive = false;
    };
  }, []);

  async function turnOn() {
    setBusy(true);
    try {
      const { key } = await api<{ key: string | null }>("/push/chave");
      if (!key) return setState("sem-chave");
      if ((await Notification.requestPermission()) !== "granted") {
        toast("O navegador não deixou mandar notificações. Libere no cadeado da barra de endereço.");
        return;
      }
      const reg = await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;
      await oneAtATime(async () =>
        turnOnSub(await reg.pushManager.getSubscription(), () => reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: fromB64u(key) }), sendSub),
      );
      setState("ligado");
      toast("Pronto: este aparelho avisa mesmo com o app fechado.");
    } catch (e) {
      toast(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  async function turnOff() {
    setBusy(true);
    try {
      await oneAtATime(async () => {
        const sub = await currentSub();
        if (!sub) return;
        await api("/push/cancelar", { json: { endpoint: sub.endpoint } }).catch(() => {});
        await sub.unsubscribe();
      });
      setState("desligado");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mb-8">
      <p className="label mb-3 text-oat/55">Com o app fechado</p>
      {state === "sem-suporte" ? (
        <p className="text-[13px] text-oat/50">
          {clientKind() === "desktop"
            ? "No app do PC os avisos chegam enquanto ele está aberto ou na bandeja (perto do relógio). Com a opção de continuar em segundo plano ligada, fechar pelo X deixa ele lá."
            : "Este aparelho não recebe avisos com o app fechado. No celular, abra o Call dos Games no Chrome (ou instale pela tela inicial) e ligue aqui."}
        </p>
      ) : state === "sem-chave" ? (
        <p className="text-[13px] text-oat/50">Com o app fechado ainda não chega nada: falta uma chave no servidor. Quem hospeda o Call dos Games precisa configurar (VAPID, no DEPLOY.md).</p>
      ) : (
        <label className="flex items-center justify-between gap-4 py-1">
          <span>
            <span className="block text-[14.5px] font-medium">Avisar mesmo com o app fechado</span>
            <span className="block text-[12.5px] text-oat/45">Mensagem direta, menção, call que abre, minijogo e amigo jogando, neste navegador ou celular. Se você já estiver lendo a conversa em outro aparelho, este fica quieto. Respeita os silêncios e o Não perturbe. Vale só para esta conta: ao sair dela, desliga.</span>
          </span>
          <Toggle checked={state === "ligado"} disabled={busy || state === "carregando"} onChange={(v) => void (v ? turnOn() : turnOff())} label="Avisar mesmo com o app fechado" />
        </label>
      )}
      {(state === "ligado" || state === "desligado") && androidBrowser() && (
        <p className="mt-2 rounded-[12px] bg-cocoa-3 px-3.5 py-3 text-[13px] leading-relaxed text-oat/70">
          Você está no navegador, e por aqui o aviso aparece com o nome dele. Para chegar como <b className="font-semibold text-oat">Call dos Games</b>, instale o app em Configurações → Baixar o app, abra por ele e ligue os avisos lá dentro.
        </p>
      )}
      {state === "ligado" && (
        <label className="mt-3 flex items-center justify-between gap-4 py-1">
          <span>
            <span className="block text-[14.5px] font-medium">Esconder o texto da mensagem</span>
            <span className="block text-[12.5px] text-oat/45">O aviso diz só quem mandou. Bom para a tela bloqueada.</span>
          </span>
          <Toggle checked={hideText} onChange={(v) => save({ hideText: v })} label="Esconder o texto da mensagem" />
        </label>
      )}
    </section>
  );
}
