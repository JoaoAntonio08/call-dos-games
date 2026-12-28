"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowDown, ArrowUp, Ban, BadgeCheck, Bell, Bot, Compass, MessageSquareQuote, ChartColumn, Copy, DoorOpen, Download as DownloadIcon, Gamepad2, Gem, Gauge, Hash, IdCard, ImagePlus, KeyRound, Keyboard, LayoutTemplate,
  Link2, Loader2, Lock, LogOut, PartyPopper, MailPlus, Mic, Monitor, Music2, Palette, Play, ScrollText, Share2, ShieldAlert, ShieldCheck, Smile, Sparkles, Store, Trash2, Trophy, Upload, UserRound, Users, Volume2, Webhook,
  type LucideIcon,
} from "lucide-react";
import { API_URL, api, errorText, getToken, upload } from "@/lib/api";
import { logout, useStore } from "@/lib/store";
import { ask, closeModal, toast, useUI } from "@/lib/ui";
import { useVoice, type VoicePrefs } from "@/lib/voice";
import { withServerLook, type AchievementTrack, type Achievements, type Flair, type Me, type Rarity, type SecretAchievement, type Server } from "@/lib/types";
import { BADGES, bannerClass, cardLookOf, FLAIR_SLOTS, MAX_BADGES, nameStyle, RARITY, rarityOf, rewardLabel, ringClass } from "@/lib/badges";
import { MemberRow } from "./members";
import { BadgeIcon, BadgeRow, Plate } from "./badges";
import { ProfileEffect, RarityTag, RewardPreview } from "./flair";
import { ShortcutsTab } from "./shortcuts";
import { ThemeSong } from "./profile";
import { GuideEditor, GuideModal } from "./guia";
import { orderedPages, savePages } from "./sidebars";
import { LojaTab } from "./loja";
import { AnimImg, Avatar, CloseButton, FormError, Modal, Section, ServerIcon, Toggle, Tip } from "./bits";
import { keyName } from "./user-bar";
import { BotsTab, DiscordTab, SteamSettings } from "./integracoes";
import { DesktopAppSettings, DesktopGameSettings, hasDesktopApp } from "./jogo-app";
import { ListeningSettings } from "./ouvindo";
import { ChannelAccess, RolesTab } from "./cargos";
import { AccessTab, InvitesTab } from "./acesso";
import { BANNER_COLORS, GamesEditor, ServerPreviewCard, TraitsEditor } from "./vitrine";
import { ROLE_ICONS, ServerTag } from "./estilo-cargo";
import { AuditTab, AutoModTab, BansTab, MembersTable, SecurityTab } from "./moderacao";
import { BotBuilder } from "./bot-builder";
import { NotificationsTab } from "./avisos";
import { PainelTab } from "./painel";
import { BaralhoTab } from "./baralho";
import { CaptionSettings } from "./legenda";
import { PlatformTab, UsageTab } from "./uso";
import {
  DEFAULT_THEME,
  FONTS,
  MAX_BLUR,
  PALETTES,
  WALLS,
  luminance,
  takeUndo,
  themeImageUrl,
  tintColor,
  useLook,
  useWallImage,
  wallCss,
  type LookDensity,
  type LookFont,
  type LookRadius,
  type LookStyle,
  type LookTint,
  type LookWall,
} from "@/lib/aparencia";
import { cleanDim, prepareWallImage, WALL_DIM_MAX, WALL_DIM_MIN, WALL_IMAGE_TYPES, wallImageStyle } from "@/lib/fundo-imagem";
import { LogoMark } from "./intro";
import { Room } from "livekit-client";
import { DOWNLOADS, SITE_URL } from "@/lib/changelog";
import { saveDevice, savedDevices } from "@/lib/use-call";
import { pickSavedDevice } from "@/lib/devices";
import { shareLink } from "@/lib/share";
import { MicTest } from "@/components/room/mic-test";
import { DevicesSection } from "./aparelhos";
import { HuntSpot } from "./cacada";
import { HuntArt } from "./cacada-itens";
import { EventPrefsSection, ServerEventsEditor } from "./efeitos";
import { Lista } from "@/components/app/lista";
import { Cor } from "@/components/app/seletores";

export function Modals() {
  const modal = useUI((s) => s.modal);
  const servers = useStore((s) => s.servers);
  if (!modal) return null;
  switch (modal.kind) {
    case "create-server":
      return <CreateServer />;
    case "invite":
      return servers[modal.serverId] ? <Invite server={servers[modal.serverId]} /> : null;
    case "create-channel":
      return servers[modal.serverId] ? <CreateChannel server={servers[modal.serverId]} type={modal.type} categoryId={modal.categoryId} /> : null;
    case "category":
      return servers[modal.serverId] ? <CategoryForm server={servers[modal.serverId]} categoryId={modal.categoryId} /> : null;
    case "guide":
      return servers[modal.serverId] ? <GuideModal server={servers[modal.serverId]} /> : null;
    case "settings":
      return <UserSettings tab={modal.tab} />;
    case "server-settings":
      return servers[modal.serverId] ? <ServerSettings server={servers[modal.serverId]} tab={modal.tab} /> : null;
  }
}

/* ------------------------------------------------------------------ */
/* criar ou entrar num servidor                                        */
/* ------------------------------------------------------------------ */

function CreateServer() {
  const router = useRouter();
  const me = useStore((s) => s.me)!;
  const [mode, setMode] = useState<"create" | "join">("create");
  const [name, setName] = useState(`Casa de ${me.display_name}`);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      let s: Server;
      if (mode === "create") s = await api<Server>("/servers", { json: { name } });
      else {
        const c = code.trim().replace(/.*\/convite\//, "").replace(/[^a-z0-9-]/gi, "").toLowerCase();
        // servidor com regras ou que aprova a entrada: a página do convite mostra essas etapas
        const p = await api<{ rules: string[]; join_mode: string }>(`/invites/${c}`);
        if (p.rules.length || p.join_mode === "pedido") {
          closeModal();
          router.push(`/convite/${c}`);
          return;
        }
        s = await api<Server>(`/invites/${c}/join`, { method: "POST" });
      }
      useStore.setState((st) => ({ servers: { ...st.servers, [s.id]: s }, serverOrder: st.serverOrder.includes(s.id) ? st.serverOrder : [...st.serverOrder, s.id] }));
      closeModal();
      router.push(`/app/s/${s.id}`);
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={closeModal} label="Criar servidor" className="w-[min(460px,100%)]">
      <form onSubmit={submit} className="p-6">
        <div className="flex items-start justify-between">
          <h2 className="font-display text-[30px] leading-tight">{mode === "create" ? "Um cantinho novo" : "Entrar com convite"}</h2>
          <CloseButton onClick={closeModal} />
        </div>
        <p className="mt-1 text-[14px] text-oat/55">
          {mode === "create" ? "Servidor é a casa da turma: canais de texto, de voz, soundboard e emojis só de vocês." : "Cole o link ou o código que mandaram para você."}
        </p>
        <div className="mt-5">
          {mode === "create" ? (
            <label className="block">
              <span className="mb-1.5 block text-[13px] font-semibold text-oat/70">Nome do servidor</span>
              <input className="field" value={name} onChange={(e) => setName(e.target.value)} maxLength={48} autoFocus required />
            </label>
          ) : (
            <label className="block">
              <span className="mb-1.5 block text-[13px] font-semibold text-oat/70">Convite</span>
              <input className="field" value={code} onChange={(e) => setCode(e.target.value)} placeholder="https://…/convite/abcd2345 ou abcd2345" autoFocus required />
            </label>
          )}
        </div>
        <FormError>{error}</FormError>
        <button type="submit" disabled={busy} className="btn-ember mt-5 h-11 w-full text-[15px]">
          {busy ? "Só um instante…" : mode === "create" ? "Criar servidor" : "Entrar"}
        </button>
        <button type="button" onClick={() => (setMode(mode === "create" ? "join" : "create"), setError(""))} className="link-u mx-auto mt-4 block text-[13.5px] text-oat/55 hover:text-oat">
          {mode === "create" ? "Recebeu um convite? Entrar num servidor" : "Prefiro criar o meu"}
        </button>
      </form>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* convite                                                             */
/* ------------------------------------------------------------------ */

function Invite({ server }: { server: Server }) {
  const [made, setMade] = useState<{ key: string; code: string } | null>(null);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [expires, setExpires] = useState<number | null>(168);
  // o código vale para este servidor e esta validade: trocou a validade, some até o novo chegar
  const want = `${server.id}:${expires}`;
  const code = made?.key === want ? made.code : null;

  useEffect(() => {
    let alive = true;
    api<{ code: string }>(`/servers/${server.id}/invites`, { json: { expires_hours: expires } })
      .then((r) => alive && setMade({ key: `${server.id}:${expires}`, code: r.code }))
      .catch((e) => alive && setError(errorText(e)));
    return () => {
      alive = false;
    };
  }, [server.id, expires]);

  const link = code ? `${location.origin}/convite/${code}` : "";

  return (
    <Modal open onClose={closeModal} label="Convidar" className="w-[min(480px,100%)]">
      <div className="p-6">
        <div className="flex items-start justify-between">
          <h2 className="font-display text-[28px] leading-tight">
            Chama a turma pra <span className="italic">{server.name}</span>
          </h2>
          <CloseButton onClick={closeModal} />
        </div>
        <p className="mt-1 text-[14px] text-oat/55">
          {server.invites_paused ? "Os convites estão pausados pela moderação. Quando voltarem, o link aparece aqui." : "Manda esse link no grupo. Quem abrir cria a conta (ou entra) e já cai aqui dentro."}
        </p>
        <div className="mt-5 flex gap-2">
          <input readOnly value={link || "Gerando convite…"} className="field h-11 flex-1 text-[14px]" onFocus={(e) => e.target.select()} />
          <button
            type="button"
            disabled={!code}
            onClick={async () => {
              const r = await shareLink(link, `Entra no ${server.name}`);
              if (r === "copied") {
                setCopied(true);
                window.setTimeout(() => setCopied(false), 1800);
              } else if (r === "failed") {
                toast("Não deu para copiar. Selecione o link e copie na mão.");
              }
            }}
            className={`press flex h-11 w-[110px] items-center justify-center gap-2 rounded-[12px] text-[14px] font-semibold ${copied ? "bg-moss text-white" : "btn-ember"}`}
          >
            {copied ? (
              <>
                <Copy className="size-4" /> Copiado
              </>
            ) : (
              <>
                {/* no celular abre o compartilhar do sistema */}
                <Share2 className="size-4 sm:hidden" />
                <Copy className="hidden size-4 sm:block" />
                <span className="sm:hidden">Enviar</span>
                <span className="hidden sm:inline">Copiar</span>
              </>
            )}
          </button>
        </div>
        <FormError>{error}</FormError>
        <div className="mt-4 flex items-center gap-2 text-[13px] text-oat/55">
          Vale por
          <Lista value={String(expires)} onChange={(e) => setExpires(e.target.value === "null" ? null : Number(e.target.value))} className="rounded-[8px] bg-cocoa-0 px-2 py-1 text-oat outline-none">
            <option value="24">1 dia</option>
            <option value="168">7 dias</option>
            <option value="null">para sempre</option>
          </Lista>
        </div>
        {code && <ActiveInvites server={server} current={code} />}
      </div>
    </Modal>
  );
}

type ActiveInvite = { code: string; uses: number; max_uses: number | null; expires_at: string | null; by: string | null; mine: boolean };

/** Convites que ainda valem: para achar um link antigo de novo, ou cancelar um que vazou. */
function ActiveInvites({ server, current }: { server: Server; current: string }) {
  const [list, setList] = useState<ActiveInvite[] | null>(null);
  const [arming, setArming] = useState<string | null>(null);
  const load = useCallback(() => {
    api<ActiveInvite[]>(`/servers/${server.id}/invites`)
      .then((r) => setList(r.filter((i) => i.code !== current)))
      .catch(() => setList([]));
  }, [server.id, current]);
  useEffect(load, [load]);
  if (!list?.length) return null;
  const when = (iso: string | null) => (iso ? `até ${new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "short" })}` : "sem prazo");
  return (
    <div className="mt-6 border-t border-white/[0.06] pt-4">
      <p className="mb-2 text-[13px] font-semibold text-oat/60">Convites que ainda valem</p>
      <ul className="max-h-[180px] space-y-1 overflow-y-auto">
        {list.map((i) => (
          <li key={i.code} className="flex items-center gap-2 rounded-[10px] bg-cocoa-3 px-3 py-2 text-[13px]">
            <span className="font-mono text-oat">{i.code}</span>
            <span className="min-w-0 flex-1 truncate text-oat/50">
              {i.mine ? "seu" : i.by ?? "alguém"} · {i.uses} {i.uses === 1 ? "entrada" : "entradas"} · {when(i.expires_at)}
            </span>
            <button
              type="button"
              onClick={async () => {
                const url = `${location.origin}/convite/${i.code}`;
                const r = await shareLink(url, `Entra no ${server.name}`);
                if (r === "copied") toast("Link copiado.");
                else if (r === "failed") toast(url);
              }}
              className="press rounded-[8px] px-2 py-1 font-semibold text-oat/70 hover:bg-cocoa-4 hover:text-oat"
            >
              Copiar
            </button>
            <button
              type="button"
              onClick={async () => {
                // primeiro clique arma, o segundo cancela (quem tiver o link não entra mais por ele)
                if (arming !== i.code) {
                  setArming(i.code);
                  return;
                }
                setArming(null);
                await api(`/servers/${server.id}/invites/${i.code}`, { method: "DELETE" }).catch((e) => toast(errorText(e)));
                load();
              }}
              onBlur={() => setArming(null)}
              className={`press rounded-[8px] px-2 py-1 font-semibold hover:bg-rust/20 ${arming === i.code ? "bg-rust text-oat" : "text-[#ff8f92]"}`}
              title="Quem tiver o link não consegue mais entrar por ele"
            >
              {arming === i.code ? "Confirmar" : "Cancelar"}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* criar canal                                                         */
/* ------------------------------------------------------------------ */

function CreateChannel({ server, type: initial, categoryId }: { server: Server; type: "text" | "voice"; categoryId?: string }) {
  const router = useRouter();
  const [type, setType] = useState(initial);
  const [category, setCategory] = useState(categoryId ?? "");
  const categories = server.categories ?? [];
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <Modal open onClose={closeModal} label="Criar canal" className="w-[min(440px,100%)]">
      <form
        className="p-6"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            const c = await api<{ id: string }>(`/servers/${server.id}/channels`, { json: { name, type, category_id: category || null } });
            closeModal();
            router.push(`/app/s/${server.id}/${c.id}`);
          } catch (err) {
            setError(errorText(err));
            setBusy(false);
          }
        }}
      >
        <div className="flex items-start justify-between">
          <h2 className="font-display text-[28px]">Canal novo</h2>
          <CloseButton onClick={closeModal} />
        </div>
        <div className="mt-4 grid grid-cols-2 gap-2">
          {(["text", "voice"] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setType(t)}
              className={`press flex items-center gap-2.5 rounded-[12px] border-2 p-3 text-left ${type === t ? "border-ember bg-ember/10" : "border-transparent bg-cocoa-3 hover:bg-cocoa-4"}`}
            >
              {t === "text" ? <Hash className="size-5 text-oat/60" /> : <Volume2 className="size-5 text-oat/60" />}
              <span>
                <span className="block text-[14.5px] font-semibold">{t === "text" ? "Texto" : "Voz"}</span>
                <span className="block text-[12px] text-oat/50">{t === "text" ? "mensagens, prints, memes" : "call, tela e atividades"}</span>
              </span>
            </button>
          ))}
        </div>
        <label className="mt-4 block">
          <span className="mb-1.5 block text-[13px] font-semibold text-oat/70">Nome</span>
          <input className="field" value={name} onChange={(e) => setName(e.target.value)} placeholder={type === "text" ? "fofoca" : "Cinema"} maxLength={40} autoFocus required />
        </label>
        {categories.length > 0 && (
          <label className="mt-4 block">
            <span className="mb-1.5 block text-[13px] font-semibold text-oat/70">Categoria</span>
            <Lista className="field h-10 text-[14px]" value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="">Sem categoria (no topo)</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Lista>
          </label>
        )}
        <FormError>{error}</FormError>
        <button type="submit" disabled={busy || !name.trim()} className="btn-ember mt-5 h-11 w-full text-[15px]">
          Criar canal
        </button>
      </form>
    </Modal>
  );
}

/** Criar ou renomear uma categoria de canais. */
function CategoryForm({ server, categoryId }: { server: Server; categoryId?: string }) {
  const current = server.categories?.find((c) => c.id === categoryId);
  const [name, setName] = useState(current?.name ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <Modal open onClose={closeModal} label={current ? "Renomear categoria" : "Criar categoria"} className="w-[min(400px,100%)]">
      <form
        className="p-6"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            if (current) await api(`/categories/${current.id}`, { method: "PATCH", json: { name } });
            else await api(`/servers/${server.id}/categories`, { json: { name } });
            closeModal();
          } catch (err) {
            setError(errorText(err));
            setBusy(false);
          }
        }}
      >
        <div className="flex items-start justify-between">
          <h2 className="font-display text-[26px]">{current ? "Renomear categoria" : "Categoria nova"}</h2>
          <CloseButton onClick={closeModal} />
        </div>
        <p className="mt-1 text-[13.5px] text-oat/55">Agrupa canais de texto e voz. Cada um recolhe as categorias só para si.</p>
        <label className="mt-4 block">
          <span className="mb-1.5 block text-[13px] font-semibold text-oat/70">Nome</span>
          <input className="field" value={name} onChange={(e) => setName(e.target.value)} placeholder="Conversa" maxLength={40} autoFocus required />
        </label>
        <FormError>{error}</FormError>
        <button type="submit" disabled={busy || !name.trim()} className="btn-ember mt-5 h-11 w-full text-[15px]">
          {current ? "Salvar" : "Criar categoria"}
        </button>
      </form>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* moldura das configurações (abas à esquerda)                         */
/* ------------------------------------------------------------------ */

/** Uma aba do menu de configurações. Id começando com "#" vira o título de um grupo (como no Discord). */
export type SettingsTab = [string, string] | [string, string, LucideIcon];
/** Começa um grupo no menu: os itens seguintes ficam embaixo desse título. */
export const group = (title: string): SettingsTab => [`#${title}`, title];

function SettingsFrame({
  title,
  tabs,
  tab,
  setTab,
  children,
  footer,
}: {
  title: string;
  tabs: SettingsTab[];
  tab: string;
  setTab: (t: string) => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  return (
    <Modal open onClose={closeModal} label={title} className="flex h-[min(760px,calc(100svh-24px))] w-[min(1000px,100%)] flex-col overflow-hidden sm:flex-row">
      <nav className="flex shrink-0 gap-1 overflow-x-auto bg-cocoa-1 p-3 sm:w-[232px] sm:flex-col sm:gap-0.5 sm:overflow-y-auto sm:p-4">
        {!tabs[0]?.[0].startsWith("#") && <p className="label hidden px-2 pb-1 text-oat/40 sm:block">{title}</p>}
        {tabs.map(([id, label, Icon], i) =>
          id.startsWith("#") ? (
            <p key={id} className={`label hidden px-2 pb-1 text-oat/40 sm:block ${i ? "mt-3 border-t border-oat/[0.06] pt-3" : ""}`}>
              {label}
            </p>
          ) : (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`press flex shrink-0 items-center gap-2.5 rounded-[9px] px-2.5 py-1.5 text-left text-[14.5px] font-medium ${tab === id ? "bg-cocoa-4 text-oat" : "text-oat/60 hover:bg-cocoa-3 hover:text-oat"}`}
            >
              {Icon && <Icon className="hidden size-[17px] shrink-0 sm:block" aria-hidden />}
              <span className="truncate">{label}</span>
            </button>
          ),
        )}
        {footer && <div className="mt-auto hidden sm:block">{footer}</div>}
      </nav>
      <div className="relative min-h-0 flex-1 overflow-y-auto px-5 py-6 sm:px-8">
        <CloseButton onClick={closeModal} className="absolute right-4 top-4" />
        {children}
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* baixar o app (sem passar pelo GitHub)                               */
/* ------------------------------------------------------------------ */

function DownloadsTab() {
  const share = async (title: string, url: string) => {
    const r = await shareLink(url, title);
    if (r === "copied") toast("Link copiado. É só colar no WhatsApp.");
    else if (r === "failed") toast(url);
  };
  return (
    <div className="max-w-xl">
      <H>Baixar o app</H>
      <p className="-mt-2 mb-5 text-[14px] text-oat/60">
        Os arquivos baixam direto daqui. Para mandar para alguém, copie o link do arquivo ou mande o link do site.
      </p>
      <ul className="space-y-3">
        {DOWNLOADS.map((d) => (
          <li key={d.id} className="rounded-[14px] bg-cocoa-3 p-4">
            <div className="flex flex-wrap items-center gap-3">
              <div className="min-w-0 flex-1">
                <p className="font-semibold">
                  {d.label} <span className="font-normal text-oat/50">· versão {d.version}</span>
                </p>
                <p className="mt-0.5 text-[13px] text-oat/55">{d.note}</p>
              </div>
              <a href={d.url} download={d.file} className="btn-ember inline-flex h-9 items-center gap-1.5 px-4 text-[13.5px]">
                <DownloadIcon className="size-4" /> Baixar
              </a>
              <button type="button" onClick={() => void share(`Call dos Games para ${d.label}`, d.url)} className="btn-quiet inline-flex h-9 items-center gap-1.5 px-3 text-[13.5px]">
                <Share2 className="size-4" /> Link
              </button>
            </div>
          </li>
        ))}
        <li className="rounded-[14px] bg-cocoa-3 p-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="min-w-0 flex-1">
              <p className="font-semibold">Navegador</p>
              <p className="mt-0.5 text-[13px] text-oat/55">{SITE_URL.replace("https://", "")}, sempre na versão mais nova.</p>
            </div>
            <button type="button" onClick={() => void share("Call dos Games", SITE_URL)} className="btn-quiet inline-flex h-9 items-center gap-1.5 px-3 text-[13.5px]">
              <Copy className="size-4" /> Copiar link do site
            </button>
          </div>
        </li>
      </ul>
    </div>
  );
}

function H({ children }: { children: React.ReactNode }) {
  return <h2 className="mb-6 pr-10 font-display text-[30px] leading-tight">{children}</h2>;
}

/** Botão que abre o seletor de arquivo. */
function FileButton({ accept, onFile, children, className = "btn-quiet h-9 px-3.5 text-[13.5px]" }: { accept: string; onFile: (f: File) => void; children: React.ReactNode; className?: string }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" onClick={() => ref.current?.click()} className={`flex items-center gap-2 ${className}`}>
        {children}
      </button>
      <input
        ref={ref}
        type="file"
        accept={accept}
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) onFile(f);
        }}
      />
    </>
  );
}

/* ------------------------------------------------------------------ */
/* configurações da pessoa                                             */
/* ------------------------------------------------------------------ */

const THEMES: [string, string][] = [
  ["#5865f2", "#1f2023"],
  ["#eb459e", "#2a1640"],
  ["#f23f43", "#3b1d1d"],
  ["#f0b232", "#3a2410"],
  ["#23a55a", "#0f2a1d"],
  ["#00a8fc", "#0b1f33"],
  ["#9b59b6", "#1a1030"],
  ["#ff7a45", "#2b1310"],
];

/** Seletor de cor livre. Enquanto a pessoa arrasta, a cor muda só aqui; grava uma vez quando ela para
 *  (antes gravava a cada movimento do mouse: dezenas de envios por segundo, e o app travava). */
function ColorInput({ value, onCommit, className, label, children }: { value: string; onCommit: (c: string) => void; className?: string; label: string; children?: React.ReactNode }) {
  // o rascunho vale enquanto a cor salva ainda é a de quando começou a arrastar; quando a nova chega, some sozinho
  const [draft, setDraft] = useState<{ color: string; from: string } | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const pending = useRef<string | null>(null);
  const commit = useRef(onCommit);
  useEffect(() => {
    commit.current = onCommit;
  });
  useEffect(
    () => () => {
      window.clearTimeout(timer.current);
      if (pending.current) commit.current(pending.current);
    },
    [],
  );
  const shown = draft && draft.from === value ? draft.color : value;
  return (
    <Cor
      value={shown}
      aria-label={label}
      onChange={(e) => {
        const color = e.target.value;
        setDraft({ color, from: value });
        pending.current = color;
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => {
          pending.current = null;
          commit.current(color);
        }, 350);
      }}
      className={className}
    >
      {children}
    </Cor>
  );
}

/** Bolinhas de cor + "outra cor" (seletor livre). */
function Swatches({ value, colors, onPick, round = true }: { value: string; colors: string[]; onPick: (c: string) => void; round?: boolean }) {
  const shape = round ? "rounded-full" : "rounded-[11px]";
  return (
    <div className="flex flex-wrap gap-2">
      {colors.map((c) => (
        <button
          key={c}
          type="button"
          aria-label={`Cor ${c}`}
          aria-pressed={value === c}
          onClick={() => onPick(c)}
          className={`press size-9 ${shape}`}
          style={{ background: c, boxShadow: value === c ? "0 0 0 2px var(--color-cocoa-2), 0 0 0 4px var(--color-oat)" : undefined }}
        />
      ))}
      <ColorInput label="Outra cor" value={value || "#5865f2"} onCommit={onPick} className={`grid size-9 place-items-center ${shape} border-2 border-dashed border-oat/25 text-[11px] text-oat/50`}>
        +
      </ColorInput>
    </div>
  );
}

const ACCENTS = ["#5865f2", "#f23f43", "#f0b232", "#23a55a", "#1abc9c", "#00a8fc", "#9b59b6", "#eb459e", "#f2f3f5"];

function UserSettings({ tab: initial }: { tab?: string }) {
  const [tab, setTab] = useState(initial ?? "perfil");
  const platform = useStore((s) => !!s.me?.platform_admin);
  return (
    <SettingsFrame
      title="Suas configurações"
      tab={tab}
      setTab={setTab}
      tabs={[
        group("Você"),
        ["perfil", "Perfil", UserRound],
        ["conta", "Conta", KeyRound],
        ["conquistas", "Conquistas", Trophy],
        group("App"),
        ["voz", "Voz e vídeo", Mic],
        ["jogos", "Jogos e música", Gamepad2],
        ["avisos", "Notificações", Bell],
        ["aparencia", "Aparência", Palette],
        ["atalhos", "Atalhos", Keyboard],
        group("Extras"),
        ["loja", "Loja", Store],
        ["baixar", "Baixar o app", DownloadIcon],
        ...(hasDesktopApp() ? ([["app", "App de Windows", Monitor]] as SettingsTab[]) : []),
        ...(platform ? ([["plataforma", "Plataforma", ChartColumn]] as SettingsTab[]) : []),
      ]}
      footer={
        <>
          <button
            type="button"
            onClick={() => {
              closeModal();
              window.dispatchEvent(new Event("cdg:novidades"));
            }}
            className="mb-1 flex w-full items-center gap-2 rounded-[9px] px-2.5 py-1.5 text-[14px] text-oat/70 hover:bg-cocoa-4 hover:text-oat"
          >
            <Sparkles className="size-4" /> Novidades
          </button>
          <button
            type="button"
            onClick={() => {
              closeModal();
              void logout();
            }}
            className="flex w-full items-center gap-2 rounded-[9px] px-2.5 py-1.5 text-[14px] text-[#ff8f92] hover:bg-rust hover:text-oat"
          >
            <LogOut className="size-4" /> Sair da conta
          </button>
        </>
      }
    >
      {tab === "perfil" && <ProfileTab />}
      {tab === "voz" && <VoiceTab />}
      {tab === "jogos" && (
        <div className="max-w-xl">
          <H>Jogos e música</H>
          <SteamSettings />
          <DesktopGameSettings />
          <ListeningSettings />
        </div>
      )}
      {tab === "conta" && <AccountTab />}
      {tab === "loja" && <LojaTab />}
      {tab === "atalhos" && <ShortcutsTab />}
      {tab === "baixar" && <DownloadsTab />}
      {tab === "avisos" && <NotificationsTab />}
      {tab === "aparencia" && <LookTab goTo={setTab} />}
      {tab === "conquistas" && <AchievementsTab />}
      {tab === "app" && (
        <div className="max-w-xl">
          <H>App de Windows</H>
          <DesktopAppSettings />
        </div>
      )}
      {tab === "plataforma" && platform && <PlatformTab />}
      <HuntSpot place={`config:${tab}`} flow />
    </SettingsFrame>
  );
}

/** Tema (vidro ou sólido), cor do vidro e animação de abertura. Fica neste aparelho. */
/** O app inteiro: paleta pronta ou cor por cor, letra, cantos, balões e imagem de fundo. Tudo aplica na hora (é a prévia). */
function AppLookSections({ pill }: { pill: (on: boolean) => string }) {
  const look = useLook();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const tones = Array.from(new Set(PALETTES.flatMap((p) => [p.bg, p.panel, p.chat])));
  const pickDark = (key: "bg" | "panel" | "chat", c: string) => {
    if (luminance(c) > 0.32) {
      setError("Essa cor é clara demais para fundo (o texto do app é claro). Escolha uma mais escura.");
      return;
    }
    setError("");
    look.set({ [key]: c.toLowerCase() as `#${string}` });
  };
  const pickImage = async (f: File) => {
    setBusy(true);
    setError("");
    try {
      const r = await upload<{ id: string }>("/store/themes/imagem", f);
      look.set({ image: r.id });
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const fonts = Object.entries(FONTS) as [LookFont, (typeof FONTS)[LookFont]][];
  const radii: [LookRadius, string][] = [
    ["reto", "Retos"],
    ["padrao", "Padrão"],
    ["redondo", "Redondos"],
  ];
  const active = PALETTES.find((p) => p.bg === look.bg && p.panel === look.panel && p.chat === look.chat);
  return (
    <>
      <Section title="Cores do app" hint="O fundo, a barra lateral e o chat. Escolha uma paleta pronta ou ajuste cada parte; muda na hora.">
        <div className="mb-4 flex flex-wrap gap-2">
          <button type="button" aria-pressed={!look.bg && !look.panel && !look.chat} onClick={() => look.set({ bg: "", panel: "", chat: "" })} className={pill(!look.bg && !look.panel && !look.chat)}>
            Padrão
          </button>
          {PALETTES.map((p) => (
            <button
              key={p.name}
              type="button"
              aria-pressed={active === p}
              onClick={() => look.set({ bg: p.bg, panel: p.panel, chat: p.chat })}
              className={`press flex h-8 items-center gap-2 rounded-[6px] pl-1.5 pr-3 text-[13.5px] ${active === p ? "bg-cocoa-5 text-oat" : "bg-cocoa-3 text-oat/65 hover:text-oat"}`}
            >
              <span className="flex overflow-hidden rounded-[4px]" aria-hidden>
                {[p.bg, p.panel, p.chat].map((c) => (
                  <span key={c} className="h-5 w-2.5" style={{ background: c }} />
                ))}
              </span>
              {p.name}
            </button>
          ))}
        </div>
        {(
          [
            ["bg", "Fundo"],
            ["panel", "Barra lateral"],
            ["chat", "Chat"],
          ] as const
        ).map(([key, label]) => (
          <div key={key} className="mb-3">
            <p className="mb-1.5 flex items-center gap-2 text-[13px] text-oat/60">
              {label}
              {look[key] && (
                <button type="button" onClick={() => look.set({ [key]: "" })} className="link-u text-[12px] text-oat/45">
                  voltar ao padrão
                </button>
              )}
            </p>
            <Swatches value={look[key]} colors={tones} onPick={(c) => pickDark(key, c)} round={false} />
          </div>
        ))}
      </Section>
      <Section title="Letra">
        <div className="flex flex-wrap gap-1.5">
          {fonts.map(([id, f]) => (
            <button key={id} type="button" aria-pressed={look.font === id} onClick={() => look.set({ font: id })} className={pill(look.font === id)} style={{ fontFamily: f.css }}>
              {f.name}
            </button>
          ))}
        </div>
      </Section>
      <Section title="Cantos">
        <div className="flex flex-wrap gap-1.5">
          {radii.map(([id, name]) => (
            <button key={id} type="button" aria-pressed={look.radius === id} onClick={() => look.set({ radius: id })} className={pill(look.radius === id)}>
              {name}
            </button>
          ))}
        </div>
      </Section>
      <Section title="Mensagens">
        <label className="flex items-center justify-between gap-4 py-1">
          <span>
            <span className="block text-[14.5px]">Mensagens em balões</span>
            <span className="text-[12.5px] text-oat/50">Cada mensagem dentro de um balãozinho, como nos apps de celular.</span>
          </span>
          <Toggle checked={look.bubbles} onChange={(x) => look.set({ bubbles: x })} label="Mensagens em balões" />
        </label>
      </Section>
      <Section title="Imagem de fundo do app" hint="Fica atrás de tudo, com os painéis translúcidos por cima. Entra no tema da Loja, então quem aplicar o seu tema vê essa imagem.">
        <div className="flex flex-wrap items-start gap-4">
          {look.image && (
            <span
              className="block h-[72px] w-[128px] shrink-0 rounded-[8px] bg-cover bg-center"
              style={{ backgroundImage: `url("${themeImageUrl(look.image)}")`, filter: look.blur ? `blur(${Math.min(look.blur, 6)}px)` : undefined }}
              aria-hidden
            />
          )}
          <div className="min-w-[200px] flex-1">
            {look.image && (
              <label className="mb-3 block text-[14px]">
                <span className="flex justify-between">
                  Desfoque
                  <span className="tabular-nums text-oat/50">{look.blur}px</span>
                </span>
                <input
                  type="range"
                  className="range mt-2 w-full text-oat"
                  min={0}
                  max={MAX_BLUR}
                  step={1}
                  value={look.blur}
                  style={{ ["--fill" as string]: `${(look.blur / MAX_BLUR) * 100}%` }}
                  onChange={(e) => look.set({ blur: Number(e.target.value) })}
                  aria-label="Desfoque da imagem de fundo"
                />
              </label>
            )}
            <div className="flex flex-wrap gap-2">
              <FileButton accept="image/png,image/jpeg,image/webp" onFile={(f) => void pickImage(f)} className={pill(false)}>
                {busy ? <Loader2 className="size-4 animate-spin" /> : <ImagePlus className="size-4" />}
                {look.image ? "Trocar imagem" : "Escolher imagem"}
              </FileButton>
              {look.image && (
                <button type="button" className={pill(false)} onClick={() => look.set({ image: "" })}>
                  Tirar imagem
                </button>
              )}
            </div>
          </div>
        </div>
        <FormError>{error}</FormError>
      </Section>
    </>
  );
}

function LookTab({ goTo }: { goTo: (tab: string) => void }) {
  const look = useLook();
  const me = useStore((s) => s.me);
  const wallImg = useWallImage((s) => s.src);
  const [busy, setBusy] = useState(false);
  const [imgError, setImgError] = useState("");
  const [hasUndo, setHasUndo] = useState(() => typeof window !== "undefined" && !!takeUndo(true));
  // imagem própria de fundo: reduzida aqui no aparelho e guardada só nele; ao escolher, vale para os dois fundos
  const pickImage = async (f: File) => {
    if (busy) return;
    setBusy(true);
    setImgError("");
    try {
      const fail = useWallImage.getState().save(await prepareWallImage(f));
      if (fail) setImgError(fail);
      else useLook.getState().set({ img_server: true, img_dm: true });
    } catch (e) {
      setImgError(e instanceof Error ? e.message : "Não deu para usar essa imagem.");
    } finally {
      setBusy(false);
    }
  };
  const removeImage = () => {
    useWallImage.getState().clear();
    look.set({ img_server: false, img_dm: false });
    setImgError("");
  };
  // "do servidor": a cor que o app já aplicou (depende do servidor aberto)
  const color = look.tint === "servidor" ? "var(--glass-tint)" : tintColor(look.tint, undefined, me?.accent);
  const themes: [LookStyle, string][] = [
    ["estilizado", "Vidro"],
    ["normal", "Sólido"],
  ];
  const tints: [LookTint, string][] = [
    ["servidor", "Do servidor"],
    ["perfil", "Do meu perfil"],
  ];
  const densities: [LookDensity, string][] = [
    ["compacto", "Compacto"],
    ["padrao", "Padrão"],
    ["espacoso", "Espaçoso"],
  ];
  const pill = (on: boolean) => `press h-8 rounded-[6px] px-3 text-[13.5px] ${on ? "bg-cocoa-5 text-oat" : "bg-cocoa-3 text-oat/65 hover:text-oat"}`;
  return (
    <div className="max-w-xl">
      <H>Aparência</H>
      <Section title="Tema" hint="Vale só neste aparelho.">
        <div className="flex flex-wrap gap-3">
          {themes.map(([id, name]) => (
            <button
              key={id}
              type="button"
              aria-pressed={look.style === id}
              onClick={() => look.set({ style: id })}
              className={`press w-[150px] overflow-hidden rounded-[8px] border-2 bg-cocoa-3 text-left ${look.style === id ? "border-ember" : "border-transparent hover:border-oat/15"}`}
            >
              <span className="grid h-16 grid-cols-[18px_34px_1fr] gap-[3px] bg-cocoa-1 p-1.5" aria-hidden>
                {[22, 14, 9].map((pct, i) => (
                  <span
                    key={i}
                    className="rounded-[3px]"
                    style={{ background: id === "estilizado" ? `color-mix(in srgb, ${color} ${pct}%, #2b2d31)` : i === 2 ? "#313338" : "#2b2d31" }}
                  />
                ))}
              </span>
              <span className="block px-2.5 py-1.5 text-[13.5px]">{name}</span>
            </button>
          ))}
        </div>
      </Section>
      <Section title="Cor do vidro">
        <div className="mb-3 flex flex-wrap gap-1.5">
          {tints.map(([id, name]) => (
            <button key={id} type="button" aria-pressed={look.tint === id} onClick={() => look.set({ tint: id })} className={pill(look.tint === id)}>
              {name}
            </button>
          ))}
        </div>
        <Swatches value={look.tint.startsWith("#") ? look.tint : ""} colors={ACCENTS} onPick={(c) => look.set({ tint: c as `#${string}` })} />
      </Section>
      <Section title="Densidade" hint="Quanto espaço entre mensagens, canais e membros.">
        <div className="flex flex-wrap gap-1.5">
          {densities.map(([id, name]) => (
            <button key={id} type="button" aria-pressed={look.density === id} onClick={() => look.set({ density: id })} className={pill(look.density === id)}>
              {name}
            </button>
          ))}
        </div>
      </Section>
      <Section title="Cor de destaque" hint="Botões, links e marcações.">
        <div className="mb-3 flex flex-wrap gap-1.5">
          <button type="button" aria-pressed={!look.accent} onClick={() => look.set({ accent: "" })} className={pill(!look.accent)}>
            Padrão
          </button>
        </div>
        <Swatches value={look.accent} colors={ACCENTS} onPick={(c) => look.set({ accent: c as `#${string}` })} />
      </Section>
      <AppLookSections pill={pill} />
      <EventPrefsSection />
      <Section title="Fundo do chat" hint="Um para os servidores e outro para as conversas privadas. A cor segue a do vidro.">
        {(
          [
            ["wall_server", "img_server", "Servidores"],
            ["wall_dm", "img_dm", "Conversas privadas"],
          ] as const
        ).map(([key, imgKey, label]) => {
          const onImg = look[imgKey] && !!wallImg;
          return (
            <div key={key} className="mb-3">
              <p className="mb-1.5 text-[13px] text-oat/60">{label}</p>
              <div className="flex flex-wrap gap-2">
                {(Object.keys(WALLS) as LookWall[]).map((w) => {
                  const on = !onImg && look[key] === w;
                  return (
                    <button
                      key={w || "nenhum"}
                      type="button"
                      aria-pressed={on}
                      onClick={() => look.set({ [key]: w, [imgKey]: false })}
                      title={WALLS[w].name}
                      className={`press w-[88px] overflow-hidden rounded-[8px] border-2 text-left ${on ? "border-ember" : "border-transparent hover:border-oat/15"}`}
                    >
                      <span className="block h-12 bg-cocoa-3" style={{ background: wallCss(w) ? `${wallCss(w)}, var(--color-cocoa-3)` : undefined, ["--wall-tint" as string]: color }} aria-hidden />
                      <span className="block truncate bg-cocoa-2 px-2 py-1 text-[12px]">{WALLS[w].name}</span>
                    </button>
                  );
                })}
                {wallImg && (
                  <button
                    type="button"
                    aria-pressed={onImg}
                    onClick={() => look.set({ [imgKey]: true })}
                    title="Sua imagem"
                    className={`press w-[88px] overflow-hidden rounded-[8px] border-2 text-left ${onImg ? "border-ember" : "border-transparent hover:border-oat/15"}`}
                  >
                    <span className="block h-12" style={wallImageStyle(wallImg, look.img_dim)} aria-hidden />
                    <span className="block truncate bg-cocoa-2 px-2 py-1 text-[12px]">Sua imagem</span>
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </Section>
      <Section title="Sua imagem de fundo" hint="PNG, JPG ou WebP, até 10 MB. Fica só neste aparelho e não entra no tema da Loja.">
        {wallImg ? (
          <div className="flex flex-wrap items-start gap-4">
            <div className="flex h-[112px] w-[200px] shrink-0 flex-col justify-end gap-1 overflow-hidden rounded-[8px] p-2.5" style={wallImageStyle(wallImg, look.img_dim)}>
              <span className="text-[12.5px] font-medium text-oat">Prévia</span>
              <span className="text-[12px] text-oat/80">Assim fica o texto por cima.</span>
            </div>
            <div className="min-w-[200px] flex-1">
              <label className="block text-[14px]">
                <span className="flex justify-between">
                  Escurecer
                  <span className="tabular-nums text-oat/50">{Math.round(look.img_dim * 100)}%</span>
                </span>
                <input
                  type="range"
                  className="range mt-2 w-full text-oat"
                  min={WALL_DIM_MIN}
                  max={WALL_DIM_MAX}
                  step={0.05}
                  value={look.img_dim}
                  style={{ ["--fill" as string]: `${((look.img_dim - WALL_DIM_MIN) / (WALL_DIM_MAX - WALL_DIM_MIN)) * 100}%` }}
                  onChange={(e) => look.set({ img_dim: cleanDim(Number(e.target.value)) })}
                  aria-label="Escurecer a imagem de fundo"
                />
              </label>
              <div className="mt-3 flex flex-wrap gap-2">
                <FileButton accept={WALL_IMAGE_TYPES.join(",")} onFile={(f) => void pickImage(f)} className={pill(false)}>
                  {busy ? <Loader2 className="size-4 animate-spin" /> : <ImagePlus className="size-4" />}
                  Trocar imagem
                </FileButton>
                <button type="button" className={pill(false)} onClick={removeImage}>
                  Tirar imagem
                </button>
              </div>
            </div>
          </div>
        ) : (
          <FileButton accept={WALL_IMAGE_TYPES.join(",")} onFile={(f) => void pickImage(f)} className={pill(false)}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : <ImagePlus className="size-4" />}
            Escolher imagem
          </FileButton>
        )}
        <FormError>{imgError}</FormError>
      </Section>
      <Section title="Compartilhar" hint="O tema da Loja é exatamente isto: estilo, cores do app, letra, cantos, balões, densidade e fundos.">
        <div className="flex flex-wrap gap-2">
          <button type="button" className={pill(false)} onClick={() => goTo("loja")}>
            Publicar este visual na Loja
          </button>
          <button type="button" className={pill(false)} onClick={() => look.set({ ...DEFAULT_THEME, img_server: false, img_dm: false })}>
            Voltar ao padrão
          </button>
          {hasUndo && (
            <button
              type="button"
              className={pill(false)}
              onClick={() => {
                const prev = takeUndo();
                if (prev) look.set(prev);
                setHasUndo(false);
              }}
            >
              Voltar ao tema anterior
            </button>
          )}
        </div>
      </Section>
      <Section title="Abertura">
        <label className="flex items-center justify-between gap-4 py-1">
          <span>
            <span className="block text-[14.5px]">Animação ao abrir o app</span>
            <span className="text-[12.5px] text-oat/50">Clique ou aperte uma tecla para pular. No celular não toca sozinha: o sistema já abre com o ícone.</span>
          </span>
          <Toggle checked={look.intro} onChange={(x) => look.set({ intro: x })} label="Animação ao abrir o app" />
        </label>
        <div className="mt-2 flex items-center justify-between gap-4 py-1">
          <span className="text-[14.5px]">Rever a animação</span>
          <button type="button" onClick={() => look.playIntro()} className={pill(false)}>
            <LogoMark tint={color} className="mr-1.5 inline size-4 align-[-3px]" />
            Tocar
          </button>
        </div>
      </Section>
    </div>
  );
}

/** O que a pessoa já ganhou (o servidor conta as horas). */
function useAchievements() {
  const [data, setData] = useState<Achievements | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    api<Achievements>("/me/conquistas")
      .then((d) => live && setData(d))
      .catch((e) => live && setError(errorText(e)));
    return () => {
      live = false;
    };
  }, []);
  return { data, error };
}

const fmtAmount = (n: number, unit: string) => `${Number.isInteger(n) ? n : n.toFixed(1).replace(".", ",")}${unit ? ` ${unit}` : ""}`;

type AchFilter = "todas" | "call" | "jogos" | "fantasy" | "secretas" | "cacadas";
const ACH_FILTERS: { id: AchFilter; label: string }[] = [
  { id: "todas", label: "Todas" },
  { id: "call", label: "Call e tela" },
  { id: "jogos", label: "Jogos" },
  { id: "fantasy", label: "Fantasy" },
  { id: "secretas", label: "Secretas" },
  { id: "cacadas", label: "Caçadas" },
];

/** A etapa trancada mais perto de sair (pela fração que falta), para o "próxima" do topo. */
function nextStep(tracks: AchievementTrack[]) {
  let best: { track: AchievementTrack; at: number; label: string; left: number } | null = null;
  for (const t of tracks) {
    const st = t.steps.find((s) => !s.unlocked);
    if (!st) continue;
    const left = (st.at - t.value) / st.at;
    if (!best || left < best.left) best = { track: t, at: st.at, label: st.label, left };
  }
  return best;
}

function AchievementsTab() {
  const { data, error } = useAchievements();
  const me = useStore((s) => s.me)!;
  const [filter, setFilter] = useState<AchFilter>("todas");
  const [open, setOpen] = useState<string | null>(null);
  const tracks = data?.tracks ?? [];
  const secrets = data?.secrets ?? [];
  const secretsTotal = data?.secrets_total ?? 0;
  const hidden = Math.max(0, secretsTotal - secrets.length);
  const steps = tracks.flatMap((t) => t.steps);
  const done = steps.filter((s) => s.unlocked).length + secrets.length;
  const total = steps.length + secretsTotal;
  const byRarity = (Object.keys(RARITY) as Rarity[]).map((r) => ({
    r,
    n:
      steps.filter((s) => s.unlocked && (s.rarity ?? rarityOf(s.reward)) === r).length +
      secrets.filter((s) => (s.rarity ?? rarityOf(s.reward)) === r).length,
  }));
  const next = nextStep(tracks);
  const hunts = data?.cacadas ?? [];
  const shownTracks = filter === "todas" ? tracks : filter === "secretas" || filter === "cacadas" || filter === "fantasy" ? [] : tracks.filter((t) => (t.group ?? "call") === filter);
  const shownSecrets = filter === "todas" || filter === "secretas" ? secrets : secrets.filter((s) => (s.group ?? "jogos") === filter);
  const showMystery = filter === "todas" || filter === "secretas";
  const opened = [...secrets, ...(data?.specials ?? []), ...hunts.flatMap((h) => h.card ?? [])].find((s) => s.code === open);
  const pct = total ? done / total : 0;
  return (
    <div className="max-w-3xl">
      <H>Conquistas</H>
      <FormError>{error}</FormError>
      {!data && !error && <p className="text-[14px] text-oat/50">Carregando…</p>}
      {data && (
        <>
          <div className="mb-4 flex items-center gap-4 rounded-[16px] bg-cocoa-3 px-4 py-3.5">
            <div className="relative grid size-[68px] shrink-0 place-items-center">
              <svg viewBox="0 0 68 68" className="absolute inset-0 -rotate-90" aria-hidden>
                <circle cx="34" cy="34" r="29" fill="none" strokeWidth="6" className="stroke-cocoa-5" />
                <circle
                  cx="34"
                  cy="34"
                  r="29"
                  fill="none"
                  strokeWidth="6"
                  strokeLinecap="round"
                  className="stroke-ember transition-[stroke-dashoffset] duration-700"
                  strokeDasharray={2 * Math.PI * 29}
                  strokeDashoffset={2 * Math.PI * 29 * (1 - pct)}
                />
              </svg>
              <span className="relative text-[14px] font-semibold tabular-nums" aria-label={`${done} de ${total} conquistas`}>
                {done}/{total}
              </span>
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-[16px] font-semibold">Sua sala de troféus</p>
              <p className="mt-0.5 truncate text-[13px] text-oat/60">
                {next
                  ? `Próxima: ${next.label}, faltam ${fmtAmount(Math.max(0, next.at - next.track.value), next.track.unit)} em ${next.track.name.toLowerCase()}`
                  : "Você completou todas as trilhas. Sobram as secretas."}
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {byRarity.filter(({ n }) => n > 0).map(({ r, n }) => (
                  <span
                    key={r}
                    className="rounded-full px-2 py-0.5 text-[11.5px] font-semibold"
                    style={{ color: RARITY[r].color, background: `color-mix(in srgb, ${RARITY[r].color} 14%, transparent)` }}
                  >
                    {n} {RARITY[r].label.toLowerCase()}
                    {n === 1 ? "" : "s"}
                  </span>
                ))}
              </div>
            </div>
          </div>
          <p className="mb-3 text-[13px] text-oat/55">
            As horas contam sozinhas quando você está numa call com mais alguém, e as vitórias contam em qualquer minijogo. Escolha o que mostrar em Perfil → Enfeites de conquista.
          </p>
          <div className="mb-4 flex flex-wrap gap-1" role="tablist" aria-label="Filtrar conquistas">
            {ACH_FILTERS.map((f) => (
              <button
                key={f.id}
                role="tab"
                aria-selected={filter === f.id}
                onClick={() => setFilter(f.id)}
                className={`rounded-full px-3 py-1 text-[13px] transition-colors ${filter === f.id ? "bg-cocoa-4 font-semibold text-oat" : "text-oat/55 hover:bg-cocoa-3 hover:text-oat/80"}`}
              >
                {f.label}
              </button>
            ))}
          </div>
          {!!shownTracks.length && (
            <div className="mb-5 grid gap-3 sm:grid-cols-2">
              {shownTracks.map((t) => (
                <TrackCard key={t.id} track={t} />
              ))}
            </div>
          )}
          {(filter !== "cacadas" && (!!shownSecrets.length || showMystery)) && (
            <section className="mb-4">
              <div className="mb-2 flex items-baseline justify-between gap-3">
                <h3 className="text-[15px] font-semibold">Secretas</h3>
                <span className="text-[12.5px] text-oat/50">
                  {secrets.length} de {secretsTotal} encontradas
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                {shownSecrets.map((s) => (
                  <SecretTile key={s.code} card={s} open={open === s.code} onClick={() => setOpen(open === s.code ? null : s.code)} />
                ))}
                {showMystery &&
                  Array.from({ length: hidden }, (_, i) => (
                    <div key={`h${i}`} className="ach-mystery grid min-h-[92px] place-items-center rounded-[14px] p-3 text-center">
                      <span>
                        <Lock className="mx-auto size-5 text-oat/30" aria-hidden />
                        <span className="mt-1.5 block text-[12px] font-semibold text-oat/40">Ainda escondida</span>
                      </span>
                    </div>
                  ))}
              </div>
              {!shownSecrets.length && !showMystery && <p className="text-[13px] text-oat/50">Nenhuma encontrada por aqui ainda.</p>}
            </section>
          )}
          {filter === "fantasy" && !shownSecrets.length && (
            <p className="mb-4 text-[13px] text-oat/50">As conquistas do Fantasy são secretas: jogue a liga do servidor para descobrir.</p>
          )}
          {filter === "todas" && !!data.specials?.length && (
            <section className="mb-4">
              <h3 className="mb-2 text-[15px] font-semibold">Especiais</h3>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                {data.specials.map((s) => (
                  <SecretTile key={s.code} card={s} open={open === s.code} onClick={() => setOpen(open === s.code ? null : s.code)} />
                ))}
              </div>
            </section>
          )}
          {(filter === "todas" || filter === "cacadas") && !!hunts.length && (
            <section className="mb-4">
              <div className="mb-1 flex items-baseline justify-between gap-3">
                <h3 className="text-[15px] font-semibold">Caçada das datas</h3>
                <span className="text-[12.5px] text-oat/50">
                  {hunts.filter((h) => h.unlocked).length} de {hunts.length} encontradas
                </span>
              </div>
              <p className="mb-2 text-[13px] text-oat/55">Em cada data tem um item escondido em algum canto do app, só com a pontinha aparecendo.</p>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                {hunts.map((h) =>
                  h.card ? (
                    <SecretTile key={h.id} card={h.card} hunt={h.id} open={open === h.card.code} onClick={() => setOpen(open === h.card!.code ? null : h.card!.code)} />
                  ) : (
                    <div key={h.id} className="ach-mystery grid min-h-[92px] place-items-center rounded-[14px] p-3 text-center">
                      <span>
                        <Lock className="mx-auto size-5 text-oat/30" aria-hidden />
                        <span className="mt-1.5 block text-[12px] font-semibold text-oat/55">{h.date}</span>
                        {h.live && <span className="block text-[11.5px] font-semibold text-ember-2">Escondido agora</span>}
                      </span>
                    </div>
                  ),
                )}
              </div>
            </section>
          )}
          {opened && (
            <div className="mb-4">
              <SecretCard card={opened} me={me} />
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** Secreta encontrada na galeria: nome e como liberou; tocar abre a carta com a prévia dos enfeites. */
function SecretTile({ card, open, onClick, hunt }: { card: SecretAchievement; open: boolean; onClick: () => void; hunt?: string }) {
  const rarity: Rarity = card.rarity ?? rarityOf(card.reward);
  return (
    <button
      onClick={onClick}
      aria-expanded={open}
      className={`ach-card rar-${rarity} rounded-[14px] p-[1.5px] text-left transition-transform hover:-translate-y-0.5`}
      style={{ ["--rar" as string]: RARITY[rarity].color }}
    >
      <span className={`relative block h-full min-h-[89px] overflow-hidden rounded-[13px] p-3 ${open ? "bg-cocoa-4" : "bg-cocoa-2"}`}>
        <span className="ach-glow" aria-hidden />
        <b className="relative block text-[13.5px] font-semibold leading-snug">{card.name}</b>
        <span className={`relative mt-1 line-clamp-2 block text-[11.5px] text-oat/55 ${hunt ? "pr-9" : ""}`}>{card.how}</span>
        {hunt && <HuntArt id={hunt} className="absolute bottom-2 right-2 size-9" />}
      </span>
    </button>
  );
}

/** Carta de uma secreta (ou especial) já encontrada: moldura da raridade e a prévia de cada enfeite, com a sua cara. */
function SecretCard({ card, me }: { card: SecretAchievement; me: Me }) {
  const rarity: Rarity = card.rarity ?? rarityOf(card.reward);
  const rewards = card.rewards?.length ? card.rewards : [{ reward: card.reward, label: card.label, rarity }];
  return (
    <div className={`ach-card rar-${rarity} rounded-[16px] p-[1.5px]`} style={{ ["--rar" as string]: RARITY[rarity].color }}>
      <div className="relative h-full overflow-hidden rounded-[15px] bg-cocoa-2 p-3.5">
        <span className="ach-glow" aria-hidden />
        <div className="relative flex items-start justify-between gap-2">
          <b className="text-[15px] font-semibold leading-snug">{card.name}</b>
          <RarityTag rarity={rarity} />
        </div>
        <p className="relative mt-1 text-[12.5px] text-oat/60">{card.how}</p>
        {card.group !== "especial" && <BadgeToggle code={card.code} />}
        <div className="relative mt-3 space-y-2">
          {rewards.map((r) => (
            <div key={r.reward}>
              <p className="mb-1 text-[11.5px] text-oat/45">{rewardLabel(r.reward)}</p>
              <RewardPreview reward={r.reward} user={me} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** "Mostrar ao lado do nome": um selo por vez; escolher outra troca. */
function BadgeToggle({ code }: { code: string }) {
  const on = useStore((s) => s.me?.secret_badge?.code === code);
  const save = useSaveMe();
  return (
    <button
      type="button"
      onClick={() => void save({ secret_badge: on ? "" : code })}
      aria-pressed={on}
      className={`press relative mt-2.5 inline-flex h-8 items-center gap-1.5 rounded-[8px] px-3 text-[13px] font-semibold ${on ? "bg-oat text-cocoa-0" : "bg-cocoa-4 text-oat/80 hover:text-oat"}`}
    >
      <Sparkles className="size-3.5" aria-hidden />
      {on ? "No seu nome · tirar" : "Mostrar ao lado do nome"}
    </button>
  );
}

function TrackCard({ track: t }: { track: AchievementTrack }) {
  const pct = Math.min(100, (t.value / t.max) * 100);
  return (
    <section className="rounded-[14px] bg-cocoa-3 px-4 py-3.5">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="truncate text-[15px] font-semibold">{t.name}</h3>
        <span className="shrink-0 text-[12px] text-oat/50">
          {fmtAmount(t.value, t.unit)} de {fmtAmount(t.max, t.unit)}
        </span>
      </div>
      <div className="mt-2.5 h-1.5 rounded-full bg-cocoa-5" role="progressbar" aria-valuemin={0} aria-valuemax={t.max} aria-valuenow={t.value} aria-label={t.name}>
        <div className="h-full rounded-full bg-ember" style={{ width: `${pct}%` }} />
      </div>
      <ul className="mt-3 flex gap-1.5">
        {t.steps.map((st) => {
          const r = st.rarity ?? rarityOf(st.reward);
          return (
            <li
              key={st.reward}
              title={`${st.label} · ${RARITY[r].label}${st.unlocked ? " · liberado" : ` · em ${fmtAmount(st.at, t.unit)}`}`}
              className={`ach-tile rar-${r} flex min-w-0 flex-1 flex-col items-center gap-0.5 rounded-[9px] px-1 py-1.5 text-center ${st.unlocked ? "is-on" : ""}`}
              style={{ ["--rar" as string]: RARITY[r].color }}
            >
              <span className="size-2 rounded-full" style={{ background: RARITY[r].color, opacity: st.unlocked ? 1 : 0.35 }} aria-hidden />
              <span className={`text-[11.5px] tabular-nums ${st.unlocked ? "font-semibold text-oat" : "text-oat/45"}`}>
                {st.unlocked ? "✓" : <Lock className="inline size-3" aria-hidden />} {fmtAmount(st.at, t.unit)}
              </span>
            </li>
          );
        })}
      </ul>
      {(() => {
        const nx = t.steps.find((s) => !s.unlocked);
        return (
          <p className="mt-2 truncate text-[12px] text-oat/50">
            {nx ? `Próximo: ${nx.label}` : "Trilha completa"}
          </p>
        );
      })()}
    </section>
  );
}

/** Perfil → o que mostrar: "Normal" ou um enfeite já ganho. Os que faltam aparecem com cadeado e quanto falta. */
function FlairSection() {
  const me = useStore((s) => s.me)!;
  const { data } = useAchievements();
  const save = useSaveMe();
  const unlocked = new Set(data?.unlocked ?? []);
  const flair: Flair = me.flair ?? {};
  const needs = (reward: string) => {
    for (const t of data?.tracks ?? []) for (const st of t.steps) if (st.reward === reward) return `${fmtAmount(st.at, t.unit)} · ${t.name.toLowerCase()}`;
    return "";
  };
  const chip = (on: boolean) =>
    `press inline-flex h-8 items-center gap-1.5 rounded-[8px] px-3 text-[13px] disabled:cursor-not-allowed disabled:opacity-45 ${on ? "bg-ember text-white" : "bg-cocoa-0 text-oat/70 hover:text-oat"}`;
  return (
    <Section title="Enfeites de conquista" hint="A cor do pontinho é a raridade. Ganhe mais em Configurações → Conquistas.">
      {FLAIR_SLOTS.map(({ slot, title, options }) => {
        // secreta ou especial que você ainda não tem nem aparece
        const visible = options.filter((o) => unlocked.has(`${slot}:${o.value}`) || !o.secret);
        if (!visible.length) return null;
        return (
          <div key={slot} className="mb-3 last:mb-0">
            <p className="mb-1.5 text-[13px] text-oat/60">{title}</p>
            <div className="flex flex-wrap gap-1.5">
              <button type="button" aria-pressed={!flair[slot]} onClick={() => void save({ flair: { [slot]: "" } })} className={chip(!flair[slot])}>
                Normal
              </button>
              {visible.map((o) => {
                const reward = `${slot}:${o.value}`;
                const ok = unlocked.has(reward);
                const on = flair[slot] === o.value;
                return (
                  <button
                    key={o.value}
                    type="button"
                    aria-pressed={on}
                    disabled={!ok}
                    title={ok ? RARITY[o.rarity].label : `${RARITY[o.rarity].label} · libera com ${needs(reward)}`}
                    onClick={() => void save({ flair: { [slot]: o.value } })}
                    className={`${chip(on)} ${ok && o.rarity === "lendario" && !on ? "chip-lenda" : ""}`}
                  >
                    {ok ? <span className="size-2 shrink-0 rounded-full" style={{ background: RARITY[o.rarity].color }} aria-hidden /> : <Lock className="size-3.5" aria-hidden />}
                    {o.label}
                    <span className="sr-only">
                      {" "}
                      ({RARITY[o.rarity].label}
                      {ok ? "" : `, libera com ${needs(reward)}`})
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </Section>
  );
}

function useSaveMe() {
  return async (patch: Record<string, unknown>) => {
    try {
      const me = await api<Me>("/me", { method: "PATCH", json: patch });
      useStore.setState({ me });
      return true;
    } catch (e) {
      toast(errorText(e));
      return false;
    }
  };
}

function ProfileTab() {
  const me = useStore((s) => s.me)!;
  const save = useSaveMe();
  const [f, setF] = useState({ display_name: me.display_name, pronouns: me.pronouns, bio: me.bio, custom_status: me.custom_status });
  const [busy, setBusy] = useState<string | null>(null);
  const dirty = f.display_name !== me.display_name || f.pronouns !== me.pronouns || f.bio !== me.bio || f.custom_status !== me.custom_status;
  const look = cardLookOf(me);

  async function media(kind: "avatar" | "banner" | "join-sound", file: File | null) {
    setBusy(kind);
    try {
      const out = file ? await upload<Me>(`/me/${kind}`, file) : await api<Me>(`/me/${kind}`, { method: "DELETE" });
      useStore.setState({ me: out });
    } catch (e) {
      toast(errorText(e));
    }
    setBusy(null);
  }

  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_300px]">
      <div>
        <H>Seu perfil</H>
        <Section title="Foto e banner" hint="PNG, JPG, GIF ou WebP. GIF e WebP animados ficam animados: parados na lista, mexendo quando passam o mouse ou abrem seu perfil. Foto até 10 MB, banner até 15 MB.">
          <div className="flex flex-wrap gap-2">
            <FileButton accept="image/png,image/jpeg,image/gif,image/webp" onFile={(f) => void media("avatar", f)} className="btn-ember h-9 px-3.5 text-[13.5px]">
              <ImagePlus className="size-4" /> {busy === "avatar" ? "Enviando…" : "Trocar foto"}
            </FileButton>
            {me.avatar && (
              <button type="button" onClick={() => void media("avatar", null)} className="btn-quiet h-9 px-3.5 text-[13.5px]">
                Tirar foto
              </button>
            )}
            <FileButton accept="image/png,image/jpeg,image/gif,image/webp" onFile={(f) => void media("banner", f)}>
              <ImagePlus className="size-4" /> {busy === "banner" ? "Enviando…" : "Trocar banner"}
            </FileButton>
            {me.banner && (
              <button type="button" onClick={() => void media("banner", null)} className="btn-quiet h-9 px-3.5 text-[13.5px]">
                Tirar banner
              </button>
            )}
          </div>
        </Section>
        <Section title="Nome">
          <input className="field" value={f.display_name} maxLength={32} onChange={(e) => setF({ ...f, display_name: e.target.value })} />
        </Section>
        <Section title="Usuário" hint="Letras minúsculas, números, ponto e _. É assim que a turma te adiciona. Dá para trocar quando quiser, desde que ninguém esteja usando.">
          <UsernameField key={me.username} current={me.username} onSave={(username) => save({ username }).then((r) => r && toast(`Agora você é @${username}.`))} />
        </Section>
        <Section title="Pronomes">
          <input className="field" value={f.pronouns} maxLength={24} placeholder="ele/dele, ela/dela…" onChange={(e) => setF({ ...f, pronouns: e.target.value })} />
        </Section>
        <Section title="Frase de status" hint="Aparece embaixo do seu nome. Ex.: “farmando runas”, “vendo Frieren”.">
          <input className="field" value={f.custom_status} maxLength={80} onChange={(e) => setF({ ...f, custom_status: e.target.value })} />
        </Section>
        <Section title="Sobre mim">
          <textarea className="field min-h-[96px] resize-y" value={f.bio} maxLength={300} onChange={(e) => setF({ ...f, bio: e.target.value })} />
          <p className="mt-1 text-right text-[11.5px] text-oat/35">{f.bio.length}/300</p>
        </Section>
        <Section title="Cor do perfil">
          <div className="flex flex-wrap gap-2">
            {ACCENTS.map((c) => (
              <button
                key={c}
                type="button"
                aria-label={`Cor ${c}`}
                onClick={() => void save({ accent: c })}
                className="press size-9 rounded-full"
                style={{ background: c, boxShadow: me.accent === c ? "0 0 0 2px var(--color-cocoa-2), 0 0 0 4px var(--color-oat)" : undefined }}
              />
            ))}
            <ColorInput label="Outra cor" value={me.accent} onCommit={(accent) => void save({ accent })} className="grid size-9 place-items-center rounded-full border-2 border-dashed border-oat/25 text-[11px] text-oat/50">
              +
            </ColorInput>
          </div>
        </Section>
        <Section title="Tema do perfil" hint="Duas cores em degradê no seu cartão. Aparece para todo mundo que abrir seu perfil.">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void save({ theme: [] })}
              className={`press h-9 rounded-[11px] px-3 text-[13px] font-semibold ${me.theme.length ? "bg-cocoa-0 text-oat/60" : "bg-oat text-cocoa-0"}`}
            >
              Sem tema
            </button>
            {THEMES.map((t) => {
              const on = me.theme[0] === t[0] && me.theme[1] === t[1];
              return (
                <button
                  key={t.join()}
                  type="button"
                  aria-label={`Tema ${t.join(" e ")}`}
                  aria-pressed={on}
                  onClick={() => void save({ theme: t })}
                  className="press size-9 rounded-[11px]"
                  style={{ background: `linear-gradient(180deg, ${t[0]}, ${t[1]})`, boxShadow: on ? "0 0 0 2px var(--color-cocoa-2), 0 0 0 4px var(--color-oat)" : undefined }}
                />
              );
            })}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-3 text-[13px] text-oat/60">
            {(["Cima", "Baixo"] as const).map((label, i) => (
              <label key={label} className="flex items-center gap-2">
                <ColorInput
                  label={`Cor de ${label.toLowerCase()}`}
                  value={me.theme[i] ?? THEMES[0][i]}
                  onCommit={(color) => {
                    const next = [...(me.theme.length === 2 ? me.theme : THEMES[0])];
                    next[i] = color;
                    void save({ theme: next });
                  }}
                  className="size-8 rounded-[9px]"
                />
                {label}
              </label>
            ))}
          </div>
        </Section>
        <Section title="Estilo do cartão" hint="Como o tema e o banner cobrem o seu cartão de perfil.">
          <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Estilo do cartão">
            {(
              [
                ["", "Padrão", "Banner em cima, degradê embaixo."],
                ["cheio", "Cartão inteiro na cor", "Cor forte no cartão todo."],
                ["imagem", "Imagem no cartão inteiro", "O banner vira o fundo; a cor faz a vinheta."],
                ["transparente", "Transparente", "Só a imagem, com o texto por cima."],
              ] as const
            ).map(([id, label, hint]) => (
              <button
                key={id || "padrao"}
                type="button"
                role="radio"
                aria-checked={(me.theme_style ?? "") === id}
                onClick={() => void save({ theme_style: id })}
                className={`press rounded-[12px] border-2 p-3 text-left ${(me.theme_style ?? "") === id ? "border-ember bg-ember/10" : "border-transparent bg-cocoa-0 hover:bg-cocoa-4"}`}
              >
                <span className="block text-[14px] font-semibold">{label}</span>
                <span className="block text-[12.5px] text-oat/50">{hint}</span>
              </button>
            ))}
          </div>
          {(me.theme_style === "imagem" || me.theme_style === "transparente") && !me.banner && (
            <p className="mt-2 text-[12.5px] text-oat/50">Sem banner, o cartão fica inteiro na cor. Troque o banner lá em cima para ver a imagem.</p>
          )}
        </Section>
        <ThemeSongField />
        <Section title="Cor do nome" hint="A cor do seu nome no chat e na lista de membros.">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void save({ name_color: "" })}
              className={`press h-9 rounded-full px-3 text-[13px] font-semibold ${me.name_color ? "bg-cocoa-0 text-oat/60" : "bg-oat text-cocoa-0"}`}
            >
              Padrão
            </button>
            <Swatches value={me.name_color} colors={["#ff7aa2", "#ff8f5a", "#ffd166", "#7ee081", "#5ee0d6", "#6ec1ff", "#a99bff", "#f2f3f5"]} onPick={(c) => void save({ name_color: c })} />
          </div>
          <p className={`mt-2 text-[14px] font-semibold ${nameStyle(me).className}`} style={nameStyle(me).style}>
            {f.display_name || me.display_name} <span className="font-normal text-oat/40">fica assim no chat</span>
          </p>
        </Section>
        <FlairSection />
        <Section title="Insígnias" hint={`Escolha até ${MAX_BADGES}. Elas aparecem no seu perfil.`}>
          <div className="flex flex-wrap gap-1.5">
            {BADGES.map((b) => {
              const on = me.badges.includes(b.id);
              const full = !on && me.badges.length >= MAX_BADGES;
              return (
                <button
                  key={b.id}
                  type="button"
                  aria-pressed={on}
                  disabled={full}
                  onClick={() => void save({ badges: on ? me.badges.filter((x) => x !== b.id) : [...me.badges, b.id] })}
                  style={on ? undefined : { color: b.tone }}
                  className={`press inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold disabled:opacity-35 ${
                    on ? "bg-ember text-white" : "bg-cocoa-0 hover:bg-cocoa-4"
                  }`}
                >
                  <BadgeIcon id={b.id} />
                  <span className={on ? "" : "text-oat/75"}>{b.label}</span>
                </button>
              );
            })}
          </div>
        </Section>
        <Section title="Som de entrada" hint="Toca para a turma quando você entra numa call. MP3, OGG, WAV ou M4A, até 2 MB (fica melhor com 1 a 3 segundos).">
          <div className="flex flex-wrap items-center gap-2">
            <FileButton accept="audio/*,.mp3,.ogg,.wav,.m4a,.webm" onFile={(f) => void media("join-sound", f)}>
              <Upload className="size-4" /> {busy === "join-sound" ? "Enviando…" : me.join_sound ? "Trocar som" : "Escolher som"}
            </FileButton>
            {me.join_sound && (
              <>
                <button type="button" onClick={() => void new Audio(me.join_sound!).play()} className="btn-quiet flex h-9 items-center gap-2 px-3.5 text-[13.5px]">
                  <Play className="size-4" /> Ouvir
                </button>
                <button type="button" onClick={() => void media("join-sound", null)} className="btn-quiet h-9 px-3.5 text-[13.5px]">
                  Tirar
                </button>
              </>
            )}
          </div>
        </Section>
        {/* barra de salvar: só aparece quando tem mudança, flutuando no rodapé (antes ficava um retângulo vazio) */}
        {dirty && (
          <div className="glass-float enter-pop sticky bottom-3 mt-4 flex items-center justify-end gap-2 rounded-[12px] border border-oat/10 bg-cocoa-3 px-3 py-2.5 shadow-lg">
            <span className="mr-auto text-[13.5px] text-oat/70">Você tem alterações sem salvar</span>
            <button type="button" onClick={() => setF({ display_name: me.display_name, pronouns: me.pronouns, bio: me.bio, custom_status: me.custom_status })} className="link-u px-3 text-[14px] text-oat/60">
              Desfazer
            </button>
            <button type="button" onClick={() => void save(f).then((ok) => ok && toast("Perfil salvo."))} className="btn-ember h-10 px-5 text-[14px]">
              Salvar alterações
            </button>
          </div>
        )}
      </div>

      {/* prévia ao vivo do cartão */}
      <div className="lg:sticky lg:top-0 lg:self-start">
        <p className="label mb-3 text-oat/40">Prévia</p>
        <div className="relative overflow-hidden rounded-[18px] bg-cocoa-0" style={{ ["--dot-ring" as string]: look.ring ?? "var(--color-cocoa-0)", background: look.bg }}>
          {look.fullImage && me.banner && (
            <>
              <AnimImg media={me.banner} alt="" className="absolute inset-0 size-full object-cover" play />
              <span className="absolute inset-0" style={{ background: look.overlay }} />
            </>
          )}
          <ProfileEffect id={me.flair?.effect} />
          <div className={`relative h-[100px] ${look.fullImage ? "" : bannerClass(me)}`} style={{ background: look.fullImage ? "transparent" : look.bannerBg }}>
            {me.banner && !look.fullImage && !look.hideBanner && <AnimImg media={me.banner} alt="" className="size-full object-cover" play />}
            {me.theme_song && <ThemeSong key={me.theme_song.video_id + me.theme_song.start} song={me.theme_song} autoplay={false} />}
          </div>
          <div className="px-4 pb-4">
            <span className={`-mt-10 inline-block rounded-full p-1.5 ${ringClass(me)}`} style={{ background: look.ring ?? "var(--color-cocoa-0)" }}>
              <Avatar name={f.display_name || me.display_name} avatar={me.avatar} accent={me.accent} size={72} status={me.status} play deco={me.flair?.deco} />
            </span>
            <BadgeRow user={me} className="mt-1" />
            <Plate id={me.flair?.plate} className="mt-2" />
            <div className={`relative mt-2 rounded-[14px] p-3 ${look.panel}`}>
              <p className={`font-display text-[22px] font-semibold leading-tight ${nameStyle(me).className}`} style={{ ...nameStyle(me).style, color: me.name_color || undefined }}>
                {f.display_name || " "}
              </p>
              <p className="text-[13px] text-oat/55">
                @{me.username}
                {f.pronouns && ` · ${f.pronouns}`}
              </p>
              {f.custom_status && <p className="mt-2 text-[13px]">{f.custom_status}</p>}
              {f.bio && <p className="mt-2 whitespace-pre-wrap border-t border-oat/[0.08] pt-2 text-[13px] text-oat/80">{f.bio}</p>}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Tema musical: link do YouTube; o trecho começa no tempo do link (?t=) ou no que a pessoa escolher. */
function ThemeSongField() {
  const me = useStore((s) => s.me)!;
  const save = useSaveMe();
  const [link, setLink] = useState("");
  const [start, setStart] = useState("");
  const [busy, setBusy] = useState(false);
  const song = me.theme_song;
  const toSeconds = (t: string) => {
    const parts = t.trim().split(":").map(Number);
    if (!t.trim() || parts.some((n) => !Number.isFinite(n) || n < 0)) return null;
    return parts.reduce((acc, n) => acc * 60 + n, 0);
  };
  async function apply() {
    setBusy(true);
    const at = toSeconds(start);
    const ok = await save({ theme_song: link, ...(at !== null ? { theme_song_start: at } : {}) });
    setBusy(false);
    if (ok) {
      setLink("");
      setStart("");
      toast("Tema musical salvo. Abra seu perfil para ouvir.");
    }
  }
  const fmt = (n: number) => `${Math.floor(n / 60)}:${String(n % 60).padStart(2, "0")}`;
  return (
    <Section title="Tema musical" hint="Um trecho de até 1 minuto toca quando alguém abre o seu perfil. Quem não quiser ouvir desliga nas configurações de som.">
      {song && (
        <div className="mb-2 flex items-center gap-2 rounded-[12px] bg-cocoa-0 px-3 py-2 text-[13.5px]">
          <Music2 className="size-4 shrink-0 text-ember-2" aria-hidden />
          <span className="min-w-0 flex-1 truncate">{song.title || "Vídeo do YouTube"}</span>
          <span className="shrink-0 tabular-nums text-oat/45">a partir de {fmt(song.start)}</span>
          <button type="button" onClick={() => void save({ theme_song: "" })} className="link-u shrink-0 text-[13px] text-oat/60">
            Tirar
          </button>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <input className="field min-w-[220px] flex-1" value={link} onChange={(e) => setLink(e.target.value)} placeholder="Link do YouTube" aria-label="Link do YouTube do tema musical" />
        <input className="field w-[96px]" value={start} onChange={(e) => setStart(e.target.value)} placeholder="1:05" aria-label="Começa em (minuto:segundo)" inputMode="numeric" />
        <button type="button" disabled={busy || !link.trim()} onClick={() => void apply()} className="btn-ember h-10 px-4 text-[14px]">
          {busy ? "Salvando…" : song ? "Trocar" : "Salvar"}
        </button>
      </div>
      {start.trim() && toSeconds(start) === null && <p className="mt-1.5 text-[12.5px] text-[#ff8f92]">Use minuto:segundo, tipo 1:05.</p>}
    </Section>
  );
}

type Check = { state: "idle" | "checking" | "free" | "taken"; reason?: string };

function UsernameField({ current, onSave }: { current: string; onSave: (u: string) => Promise<unknown> }) {
  const [value, setValue] = useState(current);
  const [check, setCheck] = useState<Check>({ state: "idle" });
  const changed = value !== current && value.length > 0;
  const shown: Check = changed ? check : { state: "idle" };

  useEffect(() => {
    if (!changed) return;
    const t = window.setTimeout(async () => {
      try {
        const r = await api<{ ok: boolean; reason?: string }>(`/usernames/check?u=${encodeURIComponent(value)}`);
        setCheck(r.ok ? { state: "free" } : { state: "taken", reason: r.reason });
      } catch {
        setCheck({ state: "idle" });
      }
    }, 350);
    return () => window.clearTimeout(t);
  }, [value, changed]);

  return (
    <div>
      <div className="flex gap-2">
        <div className="relative flex-1">
          <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-oat/35">@</span>
          <input
            className="field pl-7"
            value={value}
            maxLength={32}
            aria-describedby="username-check"
            onChange={(e) => {
              const next = e.target.value.toLowerCase().replace(/[^a-z0-9_.]/g, "");
              setValue(next);
              setCheck({ state: "checking" });
            }}
          />
        </div>
        {changed && (
          <button type="button" disabled={shown.state !== "free"} onClick={() => void onSave(value)} className="btn-ember px-4 text-[14px]">
            Salvar
          </button>
        )}
      </div>
      <p id="username-check" role="status" className="mt-1.5 min-h-[18px] text-[12.5px]">
        {shown.state === "checking" && <span className="text-oat/45">Vendo se está livre…</span>}
        {shown.state === "free" && <span className="text-moss">@{value} está livre.</span>}
        {shown.state === "taken" && <span className="text-[#ff8f92]">{shown.reason}</span>}
      </p>
    </div>
  );
}

function AccountTab() {
  const me = useStore((s) => s.me)!;
  const [pw, setPw] = useState({ current: "", new: "" });
  const [error, setError] = useState("");
  const [ok, setOk] = useState("");
  return (
    <div className="max-w-xl">
      <H>Conta</H>
      <Section title="E-mail">
        <p className="text-[15px]">{me.email ?? "—"}</p>
        {me.has_google && <Tip>Conta ligada ao Google: dá para entrar pelo botão do Google.</Tip>}
      </Section>
      {!me.has_google && me.has_password && me.email && (
        <Section title="Ligar o Google" hint="Por segurança, confirme a senha desta conta e use no Google exatamente o mesmo e-mail verificado.">
          <GoogleLinkControl />
        </Section>
      )}
      <Section title={me.has_password ? "Trocar senha" : "Criar uma senha"} hint={me.has_password ? "As outras sessões abertas saem quando você troca." : "Assim você também consegue entrar com e-mail e senha."}>
        <form
          className="space-y-2"
          onSubmit={async (e) => {
            e.preventDefault();
            setError("");
            setOk("");
            try {
              await api("/auth/password", { json: pw });
              setPw({ current: "", new: "" });
              setOk("Senha salva.");
              useStore.setState((s) => ({ me: s.me ? { ...s.me, has_password: true } : s.me }));
            } catch (err) {
              setError(errorText(err));
            }
          }}
        >
          {me.has_password && <input className="field" type="password" placeholder="Senha atual" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} autoComplete="current-password" />}
          <input className="field" type="password" placeholder="Senha nova (8+ caracteres)" value={pw.new} onChange={(e) => setPw({ ...pw, new: e.target.value })} minLength={8} autoComplete="new-password" />
          <button type="submit" disabled={pw.new.length < 8} className="btn-ember h-10 px-5 text-[14px]">
            Salvar senha
          </button>
          <FormError>{error}</FormError>
          {ok && <p className="text-[13.5px] text-moss">{ok}</p>}
        </form>
      </Section>
      <DevicesSection />
      <Section title="Seus dados" hint="Um arquivo com seu perfil, servidores, amizades, mensagens que você mandou, figurinhas e emojis.">
        <div className="flex flex-wrap items-center gap-3">
          <ExportButton />
          <a href="/privacidade" className="text-[13.5px] font-semibold text-ember-2 hover:underline">
            Política de privacidade
          </a>
        </div>
      </Section>
      <DeleteAccount hasPassword={!!me.has_password} username={me.username} />
    </div>
  );
}

function ExportButton() {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          const token = getToken();
          const res = await fetch(`${API_URL}/me/export`, { headers: token ? { Authorization: `Bearer ${token}` } : {}, credentials: "include" });
          if (!res.ok) {
            const data = (await res.json().catch(() => ({}))) as { error?: string };
            throw new Error(data.error || "Não deu para gerar o arquivo agora.");
          }
          const url = URL.createObjectURL(await res.blob());
          const a = document.createElement("a");
          a.href = url;
          a.download = "call-dos-games-meus-dados.json";
          a.click();
          window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
        } catch (e) {
          toast(errorText(e));
        } finally {
          setBusy(false);
        }
      }}
      className="btn-quiet inline-flex h-10 items-center gap-2 px-4 text-[14px]"
    >
      {busy ? <Loader2 className="size-4 animate-spin" /> : <DownloadIcon className="size-4" />} Baixar meus dados
    </button>
  );
}

function DeleteAccount({ hasPassword, username }: { hasPassword: boolean; username: string }) {
  const [open, setOpen] = useState(false);
  const [secret, setSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <Section title="Apagar conta" hint="Seu perfil, amizades, figurinhas e emojis somem. As mensagens que você mandou ficam nas conversas, sem seu nome.">
      {!open ? (
        <button type="button" onClick={() => setOpen(true)} className="press h-10 rounded-[10px] px-4 text-[14px] font-semibold text-[#ff8f92] ring-1 ring-rust/50 hover:bg-rust hover:text-oat">
          Apagar minha conta
        </button>
      ) : (
        <form
          className="space-y-2 rounded-[14px] bg-rust/10 p-4 ring-1 ring-rust/40"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError("");
            try {
              await api("/me/delete", { json: hasPassword ? { password: secret } : { confirm: secret } });
              closeModal();
              await logout();
            } catch (x) {
              setError(errorText(x));
              setBusy(false);
            }
          }}
        >
          <p className="text-[14px] font-semibold">Isso não tem volta.</p>
          <p className="text-[13.5px] text-oat/70">
            {hasPassword ? "Digite sua senha para confirmar." : (
              <>
                Digite seu nome de usuário (<b className="text-oat">{username}</b>) para confirmar.
              </>
            )}{" "}
            Se você é dono de algum servidor, passe a posse ou apague o servidor antes.
          </p>
          <input
            autoFocus
            className="field h-10"
            type={hasPassword ? "password" : "text"}
            value={secret}
            onChange={(e) => setSecret(e.target.value)}
            autoComplete={hasPassword ? "current-password" : "off"}
            aria-label={hasPassword ? "Senha" : "Nome de usuário"}
          />
          <FormError>{error}</FormError>
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" className="btn-quiet h-10 px-4 text-[14px]" onClick={() => (setOpen(false), setSecret(""), setError(""))}>
              Cancelar
            </button>
            <button type="submit" disabled={busy || !secret} className="press h-10 rounded-[10px] bg-rust px-4 text-[14px] font-semibold text-oat disabled:opacity-40">
              {busy ? "Apagando…" : "Apagar de vez"}
            </button>
          </div>
        </form>
      )}
    </Section>
  );
}

function GoogleLinkControl() {
  const ref = useRef<HTMLDivElement>(null);
  const [password, setPassword] = useState("");
  const [clientId, setClientId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // a senha vai por ref: o botão do Google é montado uma vez só, e não a cada letra digitada
  const pass = useRef("");
  useEffect(() => {
    pass.current = password;
  }, [password]);
  const typed = password.length > 0;

  useEffect(() => {
    api<{ google_client_id: string | null }>("/auth/config")
      .then((c) => setClientId(c.google_client_id))
      .catch(() => setClientId(null));
  }, []);

  useEffect(() => {
    if (!clientId || !typed || !ref.current) return;
    const el = ref.current;
    el.replaceChildren();
    const render = () => {
      window.google!.accounts.id.initialize({
        client_id: clientId,
        callback: async ({ credential }) => {
          setBusy(true);
          setError("");
          try {
            await api("/auth/google/link", { json: { credential, password: pass.current } });
            useStore.setState((s) => ({ me: s.me ? { ...s.me, has_google: true } : s.me }));
            toast("Conta ligada ao Google.");
          } catch (err) {
            setError(errorText(err));
          } finally {
            setBusy(false);
          }
        },
      });
      window.google!.accounts.id.renderButton(el, { theme: "filled_black", size: "large", shape: "pill", text: "continue_with", locale: "pt-BR", width: 320 });
    };
    if (window.google) return render();
    let script = document.querySelector<HTMLScriptElement>('script[src="https://accounts.google.com/gsi/client"]');
    if (!script) {
      script = document.createElement("script");
      script.src = "https://accounts.google.com/gsi/client";
      script.async = true;
      document.head.appendChild(script);
    }
    script.addEventListener("load", render, { once: true });
    return () => script?.removeEventListener("load", render);
  }, [clientId, typed]);

  if (!clientId) return <Tip>O login com Google não está configurado neste servidor.</Tip>;
  return (
    <div className="space-y-3">
      <input className="field" type="password" placeholder="Senha atual" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
      {password && <div ref={ref} aria-busy={busy} className="min-h-11 [color-scheme:light]" />}
      <FormError>{error}</FormError>
    </div>
  );
}

function VoiceTab() {
  const v = useVoice();
  const [devices, setDevices] = useState<{ audioinput: MediaDeviceInfo[]; audiooutput: MediaDeviceInfo[]; videoinput: MediaDeviceInfo[] }>({ audioinput: [], audiooutput: [], videoinput: [] });
  const [listening, setListening] = useState(false);
  const room = v.call.room;

  useEffect(() => {
    void Promise.all([Room.getLocalDevices("audioinput", false), Room.getLocalDevices("audiooutput", false), Room.getLocalDevices("videoinput", false)])
      .then(([a, o, c]) => setDevices({ audioinput: a, audiooutput: o, videoinput: c }))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!listening) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      v.setPrefs({ pttKey: e.code });
      setListening(false);
    };
    window.addEventListener("keydown", onKey, { once: true });
    return () => window.removeEventListener("keydown", onKey);
  }, [listening, v]);

  const set = (p: Partial<VoicePrefs>) => v.setPrefs(p);
  const fill = (n: number) => ({ ["--fill" as string]: `${n * 100}%` });

  return (
    <div className="max-w-xl">
      <H>Voz e vídeo</H>
      <Section title="Modo de entrada">
        <div className="grid grid-cols-2 gap-2">
          {[
            [false, "Detecção de voz", "o mic fica aberto"],
            [true, "Apertar para falar", "segura uma tecla"],
          ].map(([val, label, hint]) => (
            <button
              key={String(val)}
              type="button"
              onClick={() => set({ ptt: val as boolean })}
              className={`press rounded-[12px] border-2 p-3 text-left ${v.prefs.ptt === val ? "border-ember bg-ember/10" : "border-transparent bg-cocoa-3 hover:bg-cocoa-4"}`}
            >
              <span className="block text-[14.5px] font-semibold">{label as string}</span>
              <span className="text-[12.5px] text-oat/50">{hint as string}</span>
            </button>
          ))}
        </div>
        {v.prefs.ptt && (
          <div className="mt-3 flex items-center gap-3">
            <span className="text-[14px] text-oat/70">Tecla:</span>
            <button type="button" onClick={() => setListening(true)} className={`press min-w-[90px] rounded-[10px] px-3 py-2 text-[14px] font-bold ${listening ? "bg-ember text-white" : "bg-cocoa-0"}`}>
              {listening ? "Aperte uma tecla…" : keyName(v.prefs.pttKey)}
            </button>
            <Tip>Funciona com a aba do navegador em foco.</Tip>
          </div>
        )}
      </Section>
      <Section title="Microfone">
        <label className="flex items-center justify-between gap-4 py-1">
          <span>
            <span className="block text-[14.5px] font-medium">Redução de ruído</span>
            <span className="text-[12.5px] text-oat/50">Corta ventilador, teclado e barulho de fundo.</span>
          </span>
          <Toggle checked={v.prefs.noiseSuppression} onChange={(x) => set({ noiseSuppression: x })} label="Redução de ruído" />
        </label>
        <label className="mt-3 flex items-center justify-between gap-4 py-1">
          <span>
            <span className="block text-[14.5px] font-medium">Entrar mutado</span>
            <span className="text-[12.5px] text-oat/50">O microfone começa desligado quando você entra numa call.</span>
          </span>
          <Toggle checked={v.prefs.startMuted} onChange={(x) => set({ startMuted: x })} label="Entrar mutado" />
        </label>
        <label className="mt-3 flex items-center justify-between gap-4 py-1">
          <span>
            <span className="block text-[14.5px] font-medium">Avisar quando eu falar mutado</span>
            <span className="text-[12.5px] text-oat/50">Com o microfone desligado na call, o app ouve só aqui no seu aparelho e avisa se você começar a falar.</span>
          </span>
          <Toggle checked={v.prefs.mutedHint} onChange={(x) => set({ mutedHint: x })} label="Avisar quando eu falar mutado" />
        </label>
        <label className="mt-3 flex items-center justify-between gap-4 py-1">
          <span>
            <span className="block text-[14.5px] font-medium">Nunca me mover para ausentes</span>
            <span className="text-[12.5px] text-oat/50">Mesmo parado na call (ouvindo música, vendo uma tela), você fica onde está. Vale só para você, neste aparelho.</span>
          </span>
          <Toggle checked={v.prefs.stayWhenAway} onChange={(x) => set({ stayWhenAway: x })} label="Nunca me mover para ausentes" />
        </label>
        <MicTest className="mt-4" noiseSuppression={v.prefs.noiseSuppression} />
      </Section>
      <Section title="Sons">
        <label className="block text-[14px]">
          <span className="flex justify-between">
            Efeitos sonoros (soundboard)
            <span className="tabular-nums text-oat/50">{Math.round(v.prefs.sfxVolume * 100)}%</span>
          </span>
          <input type="range" className="range mt-2 w-full text-oat" min={0} max={1} step={0.05} value={v.prefs.sfxVolume} style={fill(v.prefs.sfxVolume)} onChange={(e) => set({ sfxVolume: Number(e.target.value) })} aria-label="Volume dos efeitos sonoros" />
        </label>
        <label className="mt-4 block text-[14px]">
          <span className="flex justify-between">
            Entrada e saída da call
            <span className="tabular-nums text-oat/50">{Math.round(v.prefs.joinVolume * 100)}%</span>
          </span>
          <input type="range" className="range mt-2 w-full text-oat" min={0} max={1} step={0.05} value={v.prefs.joinVolume} style={fill(v.prefs.joinVolume)} onChange={(e) => set({ joinVolume: Number(e.target.value) })} aria-label="Volume de entrada e saída da call" />
        </label>
        <label className="mt-3 flex items-center justify-between gap-4 py-1">
          <span className="text-[14.5px] font-medium">Tocar o som de entrada personalizado de cada um</span>
          <Toggle checked={v.prefs.joinSounds} onChange={(x) => set({ joinSounds: x })} label="Sons de entrada" />
        </label>
        <label className="mt-3 flex items-center justify-between gap-4 py-1">
          <span>
            <span className="block text-[14.5px] font-medium">Tocar o tema musical dos perfis</span>
            <span className="text-[12.5px] text-oat/50">Quando você abre o perfil de alguém que escolheu uma música, toca um trecho de até 1 minuto.</span>
          </span>
          <Toggle checked={v.prefs.profileSongs} onChange={(x) => set({ profileSongs: x })} label="Tocar o tema musical dos perfis" />
        </label>
      </Section>
      <Section
        title="Clipes"
        hint="Na call, o app guarda os últimos ~40 segundos e o botão de tesoura (ou o atalho de clipar, Alt+C se você não trocou) salva o lance no canal de clipes. Com alguém em live, sai o vídeo da live; sem live, sai o áudio da call, ou a sua tela se você ligar “Só gravar minha tela para clipes” no botão de compartilhar (ninguém vê). No app de Windows, Alt+Shift+C clipa mesmo com o jogo na frente. Em PC mais fraco, desligue."
      >
        <label className="flex items-center justify-between gap-4 py-1">
          <span className="text-[14.5px] font-medium">Guardar os últimos segundos para clipar</span>
          <Toggle checked={v.prefs.clipBuffer} onChange={(x) => set({ clipBuffer: x })} label="Clipes" />
        </label>
        <label className="flex items-center justify-between gap-4 py-1">
          <span>
            <span className="block text-[14.5px] font-medium">Aceito o clipe de risada</span>
            <span className="block text-[12.5px] text-oat/50">
              Quando a call cai na gargalhada, o momento (com as vozes e a tela da call) vira clipe no chat do servidor. Só acontece se todo mundo na call
              tiver ligado isto: se você desligar, ninguém clipa a risada enquanto você estiver lá. Para perceber a risada, o app ouve só o seu
              microfone, aqui no seu aparelho.
            </span>
          </span>
          <Toggle checked={v.prefs.laughOk} onChange={(x) => set({ laughOk: x })} label="Aceito o clipe de risada" />
        </label>
      </Section>
      <Section title="Dispositivos" hint={room ? "Fica salvo neste aparelho e muda na hora." : "Fica salvo neste aparelho e vale a partir da próxima call."}>
        {(
          [
            ["audioinput", "Microfone"],
            ["audiooutput", "Saída de som"],
            ["videoinput", "Câmera"],
          ] as const
        ).map(([k, label]) =>
          devices[k].length ? (
            <label key={k} className="mb-3 block">
              <span className="mb-1 block text-[13px] text-oat/60">{label}</span>
              <Lista
                className="field h-10 !py-0"
                defaultValue={room?.getActiveDevice(k) ?? pickSavedDevice(savedDevices()[k], devices[k]) ?? ""}
                onChange={(e) => {
                  saveDevice(k, e.target.value, devices[k].find((d) => d.deviceId === e.target.value)?.label);
                  if (room) void room.switchActiveDevice(k, e.target.value).catch(() => {});
                }}
              >
                {devices[k].map((d, i) => (
                  <option key={d.deviceId || i} value={d.deviceId}>
                    {d.label || `${label} ${i + 1}`}
                  </option>
                ))}
              </Lista>
            </label>
          ) : null,
        )}
        {!devices.audioinput.length && <Tip>O navegador só mostra os aparelhos depois que você libera o microfone (entre numa call uma vez).</Tip>}
      </Section>
      <CaptionSettings />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* configurações do servidor                                           */
/* ------------------------------------------------------------------ */

function ServerSettings({ server, tab: initial }: { server: Server; tab?: string }) {
  const me = useStore((s) => s.me)!;
  const role = server.members.find((m) => m.user.id === me.id)?.role ?? "member";
  const admin = role !== "member";
  const [tab, setTab] = useState(initial ?? (admin ? "geral" : "sons"));
  // mesma organização do Discord: Servidor, Expressões, Pessoas, Apps e Moderação
  const usage = admin || !!server.my_perms?.includes("uso");
  const tabs: SettingsTab[] = [
    group(server.name),
    ...(admin ? ([["geral", "Perfil do servidor", UserRound], ["engajamento", "Engajamento", Sparkles], ["vantagens", "Vantagens", Gem]] as SettingsTab[]) : []),
    ["eu", "Seu perfil aqui", IdCard],
    ...(admin ? ([["canais", "Canais", Hash], ["painel", "Painel", ChartColumn]] as SettingsTab[]) : []),
    group("Expressões"),
    ["emojis", "Emoji", Smile],
    ["sons", "Painel de efeitos sonoros", Volume2],
    ["baralho", "Baralho da turma", MessageSquareQuote],
    ...(admin
      ? ([
          group("Pessoas"),
          ["membros", "Membros", Users],
          ["cargos", "Cargos", BadgeCheck],
          ["guia", "Guia do servidor", Compass],
          ["eventos", "Eventos", PartyPopper],
          ["convites", "Convites", MailPlus],
          ["acesso", "Acesso", DoorOpen],
          group("Apps"),
          ["bots", "Bots", Bot],
          ["webhooks", "Integrações", Webhook],
          ["discord", "Ponte com o Discord", Link2],
        ] as SettingsTab[])
      : []),
    ...(admin || usage ? [group("Moderação")] : []),
    ...(admin
      ? ([
          ["seguranca", "Configurações de Segurança", ShieldCheck],
          ["automod", "AutoMod", ShieldAlert],
          ["auditoria", "Registro de auditoria", ScrollText],
          ["banimentos", "Banimentos", Ban],
        ] as SettingsTab[])
      : []),
    ...(usage ? ([["uso", "Uso da transmissão", Gauge]] as SettingsTab[]) : []),
    ...(admin ? ([group("Modelo"), ["modelo", "Modelo do servidor", LayoutTemplate]] as SettingsTab[]) : []),
  ];
  return (
    <SettingsFrame title={server.name} tab={tab} setTab={setTab} tabs={tabs}>
      {tab === "geral" && <ServerGeneral server={server} owner={role === "owner"} />}
      {tab === "engajamento" && <ServerEngagement server={server} />}
      {tab === "vantagens" && <ServerPerks server={server} />}
      {tab === "eu" && <MyServerProfile server={server} />}
      {tab === "sons" && <SoundsTab server={server} admin={admin} />}
      {tab === "emojis" && <EmojisTab server={server} admin={admin} />}
      {tab === "baralho" && <BaralhoTab server={server} />}
      {tab === "canais" && <ChannelsTab server={server} />}
      {tab === "modelo" && <DiscordTemplateTab server={server} />}
      {tab === "membros" && <MembersTable server={server} owner={role === "owner"} />}
      {tab === "guia" && <GuideEditor server={server} />}
      {tab === "eventos" && <ServerEventsEditor server={server} />}
      {tab === "convites" && <InvitesTab server={server} />}
      {tab === "acesso" && <AccessTab server={server} />}
      {tab === "seguranca" && <SecurityTab server={server} />}
      {tab === "automod" && <AutoModTab server={server} />}
      {tab === "auditoria" && <AuditTab server={server} />}
      {tab === "banimentos" && <BansTab server={server} />}
      {tab === "cargos" && <RolesTab server={server} />}
      {tab === "bots" && <BotBuilder server={server} />}
      {tab === "webhooks" && <BotsTab server={server} />}
      {tab === "discord" && <DiscordTab server={server} />}
      {tab === "uso" && <UsageTab serverId={server.id} />}
      {tab === "painel" && <PainelTab serverId={server.id} />}
    </SettingsFrame>
  );
}

/** Frases que aparecem quando alguém entra no servidor. {nome} vira o nome da pessoa. */
function WelcomeLines({ server, onSave }: { server: Server; onSave: (lines: string[]) => Promise<unknown> }) {
  const saved = server.welcome_lines ?? [];
  const [text, setText] = useState(saved.join("\n"));
  const lines = text.split("\n").map((x) => x.trim()).filter(Boolean);
  const dirty = lines.join("\n") !== saved.join("\n");
  const sample = lines[0] ?? "{nome} puxou uma cadeira.";
  return (
    <Section title="Boas-vindas" hint="Uma frase por linha (até 12). {nome} vira o nome de quem chegou. Vazio usa as frases padrão.">
      <textarea
        className="field min-h-[96px] resize-y"
        value={text}
        placeholder={"{nome} chegou. Alguém passa a pipoca.\nOlha quem apareceu: {nome}!"}
        onChange={(e) => setText(e.target.value)}
      />
      <p className="mt-2 text-[13px] text-oat/55">
        <span aria-hidden>☕ </span>
        {sample.split("{nome}").join("Bia")}
      </p>
      {dirty && (
        <div className="mt-2 flex justify-end">
          <button type="button" onClick={() => void onSave(lines)} className="btn-ember h-9 px-4 text-[13.5px]">
            Salvar boas-vindas
          </button>
        </div>
      )}
    </Section>
  );
}

/** Usar a tag deste servidor ao lado do nome (vale em todo o app, uma tag por vez). */
function WearTag({ server }: { server: Server }) {
  const me = useStore((s) => s.me)!;
  const wearing = me.tag?.server_id === server.id;
  const other = me.tag && !wearing ? me.tag : null;
  async function wear(on: boolean) {
    try {
      const r = await api<Me>("/users/me/tag", { method: "PUT", json: { server_id: on ? server.id : null } });
      useStore.setState({ me: r });
      toast(on ? "Tag no seu nome." : "Tag tirada.");
    } catch (e) {
      toast(errorText(e));
    }
  }
  return (
    <Section title="Tag do servidor" hint={other ? `Hoje você usa a tag ${other.text}. Dá para usar uma por vez.` : "Aparece ao lado do seu nome em todo o app, até para quem não é daqui."}>
      <div className="flex items-center gap-3 rounded-[12px] bg-cocoa-3 px-3 py-2.5">
        <span className="flex min-w-0 flex-1 items-center gap-2 text-[14.5px] font-semibold">
          <span className="truncate">{me.display_name}</span>
          <ServerTag tag={server.tag} />
        </span>
        <Toggle checked={wearing} onChange={(v) => void wear(v)} label={`Usar a tag ${server.tag?.text}`} />
      </div>
    </Section>
  );
}

/** Vantagens que no Discord são pagas: tag do servidor, link personalizado e fundo do convite. */
function ServerPerks({ server }: { server: Server }) {
  const [tag, setTag] = useState(server.tag ?? { text: "", icon: "", color: "#e0457b" });
  const [vanity, setVanity] = useState(server.vanity ?? "");
  const [busy, setBusy] = useState(false);
  const tagDirty = JSON.stringify(tag) !== JSON.stringify(server.tag ?? { text: "", icon: "", color: "#e0457b" });
  async function run(fn: () => Promise<unknown>, ok: string) {
    try {
      await fn();
      toast(ok);
      return true;
    } catch (e) {
      toast(errorText(e));
      return false;
    }
  }
  const link = typeof location === "undefined" ? "" : `${location.origin}/convite/${server.vanity ?? ""}`;
  return (
    <div className="max-w-xl">
      <H>Vantagens</H>
      <p className="-mt-4 mb-6 text-[14px] text-oat/55">O que no Discord pede impulso ou Nitro, aqui vem de graça. Os cargos também ganharam degradê, holográfico e ícone (aba Cargos).</p>
      <Section title="Tag do servidor" hint="Até 4 letras ou números. Quem é daqui escolhe usar ao lado do nome em Seu perfil aqui.">
        <div className="flex flex-wrap items-center gap-2">
          <input
            value={tag.text}
            onChange={(e) => setTag({ ...tag, text: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 4) })}
            placeholder="CDG"
            aria-label="Letras da tag"
            className="field h-10 w-28 text-center font-bold tracking-widest"
          />
          <div className="flex flex-wrap gap-1">
            {["", ...ROLE_ICONS].map((i) => (
              <button key={i || "none"} type="button" aria-label={i ? `Ícone ${i}` : "Sem ícone"} aria-pressed={tag.icon === i} onClick={() => setTag({ ...tag, icon: i })} className={`press grid size-9 place-items-center rounded-[9px] text-[16px] ${tag.icon === i ? "bg-ember/25 ring-1 ring-ember" : "bg-cocoa-0 hover:bg-cocoa-4"}`}>
                {i || <span className="text-[11px] text-oat/50">—</span>}
              </button>
            ))}
          </div>
        </div>
        <div className="mt-3">
          <Swatches value={tag.color} colors={BANNER_COLORS} onPick={(c) => setTag({ ...tag, color: c })} />
        </div>
        <div className="mt-3 flex items-center gap-3 rounded-[12px] bg-cocoa-3 px-3 py-2.5 text-[14.5px] font-semibold">
          <span>Assim fica:</span>
          <span className="flex items-center gap-1.5">
            Bia <ServerTag tag={tag.text ? tag : null} />
            {!tag.text && <span className="text-[12.5px] font-normal text-oat/40">(sem tag)</span>}
          </span>
          {tagDirty && (
            <button
              type="button"
              disabled={busy || (tag.text.length > 0 && tag.text.length < 2)}
              onClick={async () => {
                setBusy(true);
                await run(() => api(`/servers/${server.id}/tag`, { method: "PUT", json: tag }), tag.text ? "Tag salva." : "Tag removida.");
                setBusy(false);
              }}
              className="btn-ember ml-auto h-9 px-4 text-[13.5px]"
            >
              {tag.text ? "Salvar tag" : "Remover tag"}
            </button>
          )}
        </div>
      </Section>
      <Section title="Link de convite personalizado" hint="Um link fácil de lembrar que nunca expira. Pausar os convites também pausa ele.">
        <div className="flex gap-2">
          <span className="flex h-11 items-center rounded-l-[12px] bg-cocoa-0 pl-3 text-[13.5px] text-oat/45">/convite/</span>
          <input
            value={vanity}
            onChange={(e) => setVanity(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 24))}
            placeholder="nome-da-turma"
            aria-label="Link personalizado"
            className="field -ml-2 h-11 flex-1 rounded-l-none !pl-1 text-[14px]"
          />
          {vanity !== (server.vanity ?? "") && (
            <button type="button" onClick={() => void run(() => api(`/servers/${server.id}/vanity`, { method: "PUT", json: { code: vanity } }), vanity ? "Link salvo." : "Link removido.")} className="btn-ember h-11 px-4 text-[14px]">
              Salvar
            </button>
          )}
        </div>
        {server.vanity && vanity === server.vanity && (
          <button
            type="button"
            onClick={async () => {
              const r = await shareLink(link, `Entra no ${server.name}`);
              if (r === "copied") toast("Link copiado.");
              else if (r === "failed") toast(link);
            }}
            className="mt-2 flex items-center gap-1.5 text-[13px] font-semibold text-ember-2 hover:underline"
          >
            <Copy className="size-3.5" /> {link}
          </button>
        )}
      </Section>
      <Section title="Fundo do convite" hint="A imagem que cobre a página quando alguém abre o convite. Animada também vale.">
        <div className="flex items-center gap-3">
          <div className="relative h-[72px] w-[128px] overflow-hidden rounded-[12px] bg-cocoa-0">
            {server.invite_bg ? <AnimImg media={server.invite_bg} alt="" className="size-full object-cover" play /> : <span className="grid size-full place-items-center text-[12px] text-oat/35">Sem fundo</span>}
          </div>
          <div className="flex flex-col gap-2">
            <FileButton accept="image/png,image/jpeg,image/gif,image/webp" onFile={(f) => void run(() => upload(`/servers/${server.id}/invite-bg`, f), "Fundo do convite trocado.")} className="btn-ember h-9 px-3.5 text-[13.5px]">
              <ImagePlus className="size-4" /> {server.invite_bg ? "Trocar fundo" : "Escolher imagem"}
            </FileButton>
            {server.invite_bg && (
              <button type="button" onClick={() => void run(() => api(`/servers/${server.id}/invite-bg`, { method: "DELETE" }), "Fundo tirado.")} className="text-left text-[13px] font-semibold text-oat/55 hover:text-oat">
                Tirar fundo
              </button>
            )}
          </div>
        </div>
      </Section>
    </div>
  );
}

/** Perfil só neste servidor: apelido, foto, capa, bio e plaquinha (cada pessoa monta o seu). */
function MyServerProfile({ server }: { server: Server }) {
  const me = useStore((s) => s.me)!;
  const mine = server.members.find((m) => m.user.id === me.id);
  const look = mine?.profile ?? null;
  const [nick, setNick] = useState(mine?.nickname ?? "");
  const [bio, setBio] = useState(look?.bio ?? "");
  const [busy, setBusy] = useState<string | null>(null);
  const { data } = useAchievements();
  const unlocked = new Set(data?.unlocked ?? []);
  const plates = FLAIR_SLOTS.find((x) => x.slot === "nameplate")?.options.filter((o) => unlocked.has(`nameplate:${o.value}`)) ?? [];
  const dirty = nick.trim() !== (mine?.nickname ?? "");
  const bioDirty = bio.trim() !== (look?.bio ?? "");
  const shown = withServerLook(me, mine);

  async function patch(json: Record<string, unknown>, done: string) {
    try {
      await api(`/servers/${server.id}/members/${me.id}`, { method: "PATCH", json });
      toast(done);
      return true;
    } catch (e) {
      toast(errorText(e));
      return false;
    }
  }
  async function media(kind: "avatar" | "banner", file: File | null) {
    setBusy(kind);
    try {
      if (file) await upload(`/servers/${server.id}/me/${kind}`, file);
      else await api(`/servers/${server.id}/me/${kind}`, { method: "DELETE" });
    } catch (e) {
      toast(errorText(e));
    }
    setBusy(null);
  }
  const chip = (on: boolean) => `press inline-flex h-8 items-center gap-1.5 rounded-[8px] px-3 text-[13px] ${on ? "bg-ember text-white" : "bg-cocoa-0 text-oat/70 hover:text-oat"}`;

  return (
    <div className="max-w-xl">
      <H>Seu perfil aqui</H>
      <p className="-mt-3 mb-5 text-[14px] text-oat/60">Só a turma de {server.name} vê. O que ficar em branco usa o seu perfil de sempre.</p>
      <div className="mb-6 rounded-[14px] bg-cocoa-2 p-2" style={{ ["--dot-ring" as string]: "var(--color-cocoa-2)" }}>
        <MemberRow user={shown} name={nick.trim() || me.display_name} status="online" sub={me.custom_status} />
      </div>
      {server.tag && <WearTag server={server} />}
      <Section title="Apelido">
        <div className="flex gap-2">
          <input className="field flex-1" value={nick} maxLength={32} placeholder={me.display_name} onChange={(e) => setNick(e.target.value)} />
          {dirty && (
            <button type="button" onClick={() => void patch({ nickname: nick.trim() }, nick.trim() ? `Aqui você é ${nick.trim()}.` : "Apelido tirado.")} className="btn-ember px-4 text-[14px]">
              Salvar
            </button>
          )}
        </div>
        {mine?.nickname && !dirty && (
          <button type="button" onClick={() => void patch({ nickname: "" }, "Apelido tirado.").then((ok) => ok && setNick(""))} className="mt-2 text-[13px] font-semibold text-oat/55 hover:text-oat">
            Tirar apelido
          </button>
        )}
      </Section>
      <Section title="Foto e capa daqui" hint="Mesmas regras do perfil: GIF e WebP animados valem.">
        <div className="flex flex-wrap gap-2">
          <FileButton accept="image/png,image/jpeg,image/gif,image/webp" onFile={(f) => void media("avatar", f)} className="btn-ember h-9 px-3.5 text-[13.5px]">
            <ImagePlus className="size-4" /> {busy === "avatar" ? "Enviando…" : "Foto daqui"}
          </FileButton>
          {look?.avatar && (
            <button type="button" onClick={() => void media("avatar", null)} className="btn-quiet h-9 px-3.5 text-[13.5px]">
              Voltar à foto de sempre
            </button>
          )}
          <FileButton accept="image/png,image/jpeg,image/gif,image/webp" onFile={(f) => void media("banner", f)}>
            <ImagePlus className="size-4" /> {busy === "banner" ? "Enviando…" : "Capa daqui"}
          </FileButton>
          {look?.banner && (
            <button type="button" onClick={() => void media("banner", null)} className="btn-quiet h-9 px-3.5 text-[13.5px]">
              Voltar à capa de sempre
            </button>
          )}
        </div>
      </Section>
      <Section title="Sobre mim daqui">
        <textarea className="field min-h-[84px] resize-y" value={bio} maxLength={300} placeholder={me.bio || "Ex.: aqui eu sou o goleiro do Fantasy."} onChange={(e) => setBio(e.target.value)} />
        <div className="mt-1 flex items-center justify-between">
          <span className="text-[11.5px] text-oat/35">{bio.length}/300</span>
          {bioDirty && (
            <button type="button" onClick={() => void patch({ bio: bio.trim() }, bio.trim() ? "Bio daqui salva." : "Voltou à bio de sempre.")} className="btn-ember h-8 px-3 text-[13px]">
              Salvar
            </button>
          )}
        </div>
      </Section>
      {plates.length > 0 && (
        <Section title="Plaquinha daqui" hint="O fundo do seu nome na lista de membros deste servidor.">
          <div className="flex flex-wrap gap-1.5">
            <button type="button" aria-pressed={!look?.flair?.nameplate} onClick={() => void patch({ flair: {} }, "Plaquinha de sempre.")} className={chip(!look?.flair?.nameplate)}>
              A de sempre
            </button>
            {plates.map((o) => (
              <button
                key={o.value}
                type="button"
                aria-pressed={look?.flair?.nameplate === o.value}
                onClick={() => void patch({ flair: { nameplate: o.value } }, `Plaquinha ${o.label} aqui.`)}
                className={chip(look?.flair?.nameplate === o.value)}
              >
                <span className="size-2 shrink-0 rounded-full" style={{ background: RARITY[o.rarity].color }} aria-hidden />
                {o.label}
              </button>
            ))}
          </div>
        </Section>
      )}
    </div>
  );
}

function ServerGeneral({ server, owner }: { server: Server; owner: boolean }) {
  const router = useRouter();
  const saved = { name: server.name, description: server.description, banner_color: server.banner_color ?? "", traits: server.traits ?? [], games: server.games ?? [] };
  const [edit, setEdit] = useState<typeof saved | null>(null);
  const f = edit ?? saved;
  const set = (p: Partial<typeof saved>) => setEdit({ ...f, ...p });
  const dirty = edit !== null && JSON.stringify(edit) !== JSON.stringify(saved);
  const [busy, setBusy] = useState<string | null>(null);

  async function patch(p: Record<string, unknown>) {
    try {
      await api(`/servers/${server.id}`, { method: "PATCH", json: p });
      return true;
    } catch (e) {
      toast(errorText(e));
      return false;
    }
  }
  async function media(kind: "icon" | "banner", file: File) {
    setBusy(kind);
    try {
      await upload(`/servers/${server.id}/${kind}`, file);
    } catch (e) {
      toast(errorText(e));
    }
    setBusy(null);
  }

  return (
    <div className="pb-16">
      <H>Perfil do servidor</H>
      <p className="-mt-4 mb-6 max-w-xl text-[14px] text-oat/55">Como o servidor aparece no convite e para quem chega. A prévia ao lado mostra na hora.</p>
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_280px]">
        <div className="min-w-0">
          <Section title="Nome">
            <input className="field" value={f.name} maxLength={48} onChange={(e) => set({ name: e.target.value })} />
          </Section>
          <Section title="Ícone" hint="Animado também vale.">
            <div className="flex items-center gap-4">
              <ServerIcon name={server.name} icon={server.icon} accent={server.accent} size={64} className="group" />
              <FileButton accept="image/png,image/jpeg,image/gif,image/webp" onFile={(file) => void media("icon", file)} className="btn-ember h-9 px-3.5 text-[13.5px]">
                <ImagePlus className="size-4" /> {busy === "icon" ? "Enviando…" : "Trocar ícone"}
              </FileButton>
            </div>
          </Section>
          <Section title="Faixa" hint="A cor do topo do cartão. Se tiver capa, a capa aparece por cima.">
            <Swatches value={f.banner_color} colors={BANNER_COLORS} onPick={(c) => set({ banner_color: c })} round={false} />
            <div className="mt-3">
              <FileButton accept="image/png,image/jpeg,image/gif,image/webp" onFile={(file) => void media("banner", file)}>
                <ImagePlus className="size-4" /> {busy === "banner" ? "Enviando…" : server.banner ? "Trocar capa" : "Usar uma imagem de capa"}
              </FileButton>
            </div>
          </Section>
          <Section title="Características" hint="Até 5, com um emoji cada. Ajudam quem chega a entender a vibe da turma.">
            <TraitsEditor value={f.traits} onChange={(traits) => set({ traits })} />
          </Section>
          <Section title="Descrição" hint="Aparece no convite e no cartão.">
            <textarea className="field min-h-[80px]" value={f.description} maxLength={200} onChange={(e) => set({ description: e.target.value })} />
          </Section>
          <Section title="Jogos" hint="O que a turma joga. Até 10.">
            <GamesEditor server={server} value={f.games} onChange={(games) => set({ games })} />
          </Section>
          <Section title="Cor do servidor" hint="Pinta os botões, links e destaques do app enquanto a turma está neste servidor.">
            <Swatches value={server.accent} colors={ACCENTS} round={false} onPick={(c) => void patch({ accent: c })} />
          </Section>
          {owner && (
            <Section title="Zona de perigo">
              <button
                type="button"
                onClick={async () => {
                  if (!(await ask({ title: `Apagar ${server.name}?`, text: "Todos os canais e mensagens vão junto, e não tem como desfazer.", ok: "Apagar servidor", danger: true, typeToConfirm: server.name }))) return;
                  try {
                    await api(`/servers/${server.id}`, { method: "DELETE" });
                    closeModal();
                    router.replace("/app");
                  } catch (e) {
                    toast(errorText(e));
                  }
                }}
                className="press flex h-10 items-center gap-2 rounded-[12px] border border-rust/60 px-4 text-[14px] font-semibold text-[#ff8f92] hover:bg-rust hover:text-oat"
              >
                <Trash2 className="size-4" /> Apagar servidor
              </button>
            </Section>
          )}
        </div>
        <div className="hidden lg:block">
          <div className="sticky top-0">
            <p className="label mb-3 text-oat/50">Prévia</p>
            <ServerPreviewCard server={server} draft={f} />
          </div>
        </div>
      </div>
      {dirty && (
        <div className="sticky bottom-0 mt-4 flex items-center gap-3 rounded-[14px] bg-cocoa-0 px-4 py-3 shadow-lg ring-1 ring-oat/10">
          <span className="flex-1 text-[14px] text-oat/75">Tem mudança sem salvar.</span>
          <button type="button" onClick={() => setEdit(null)} className="btn-quiet h-9 px-3 text-[13.5px]">
            Desfazer
          </button>
          <button
            type="button"
            onClick={async () => {
              if (await patch(f)) {
                setEdit(null);
                toast("Perfil do servidor salvo.");
              }
            }}
            className="btn-ember h-9 px-4 text-[13.5px]"
          >
            Salvar alterações
          </button>
        </div>
      )}
    </div>
  );
}

/** Engajamento, como no Discord: mensagens do sistema, canal de ausentes, notificação padrão (e o que já era da turma: Hall e hype). */
function ServerEngagement({ server }: { server: Server }) {
  const texts = server.channels.filter((c) => c.type === "text");
  const voices = server.channels.filter((c) => c.type === "voice");
  async function patch(p: Record<string, unknown>) {
    try {
      await api(`/servers/${server.id}`, { method: "PATCH", json: p });
    } catch (e) {
      toast(errorText(e));
    }
  }
  const pill = (on: boolean) => `press h-9 rounded-[10px] px-3 text-[14px] font-semibold ${on ? "bg-ember text-white" : "bg-cocoa-0 text-oat/70 hover:text-oat"}`;
  return (
    <div className="max-w-xl">
      <H>Engajamento</H>
      <Section title="Mensagens do sistema" hint="Onde o app avisa quem chegou e quem saiu.">
        <Lista value={server.system_channel ?? ""} onChange={(e) => void patch({ system_channel: e.target.value })} aria-label="Canal de mensagens do sistema" className="field h-10 text-[14px]">
          <option value="">Primeiro canal de texto{texts[0] ? ` (#${texts[0].name})` : ""}</option>
          {texts.map((c) => (
            <option key={c.id} value={c.id}>
              #{c.name}
            </option>
          ))}
        </Lista>
        <div className="mt-3 divide-y divide-oat/[0.06] rounded-[14px] bg-cocoa-3 px-4">
          {(
            [
              ["sys_welcome", "Mensagem de boas-vindas quando alguém entra", "Uma das frases de boas-vindas, escolhida ao acaso."],
              ["sys_wave", "Botão para a turma dar oi", "Quem vê a boas-vindas pode responder com um 👋 num toque."],
              ["sys_leave", "Avisar quando alguém sai do servidor", "Só quando a pessoa sai sozinha (expulsão e banimento ficam no registro)."],
            ] as const
          ).map(([key, label, hint]) => (
            <div key={key} className="flex items-center gap-3 py-3">
              <span className="min-w-0 flex-1">
                <span className="block text-[14px] font-semibold">{label}</span>
                <span className="block text-[12.5px] text-oat/50">{hint}</span>
              </span>
              <Toggle checked={server[key] ?? key !== "sys_leave"} onChange={(v) => void patch({ [key]: v })} label={label} />
            </div>
          ))}
        </div>
      </Section>
      <WelcomeLines server={server} onSave={(welcome_lines) => patch({ welcome_lines }).then(() => toast("Boas-vindas salvas."))} />
      <Section title="Canal de ausentes" hint="Quem fica em silêncio e sem mexer no app por esse tempo numa call vai para este canal sozinho.">
        <Lista value={server.afk_channel ?? ""} onChange={(e) => void patch({ afk_channel: e.target.value })} aria-label="Canal de ausentes" className="field h-10 text-[14px]">
          <option value="">Sem canal de ausentes</option>
          {voices.map((c) => (
            <option key={c.id} value={c.id}>
              🔊 {c.name}
            </option>
          ))}
        </Lista>
        {server.afk_channel && (
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-[13px] text-oat/55">Depois de</span>
            {[1, 5, 15, 30, 60].map((n) => (
              <button key={n} type="button" aria-pressed={(server.afk_timeout ?? 5) === n} onClick={() => void patch({ afk_timeout: n })} className={pill((server.afk_timeout ?? 5) === n)}>
                {n === 60 ? "1 h" : `${n} min`}
              </button>
            ))}
          </div>
        )}
      </Section>
      <Section title="Notificação padrão" hint="Vale para todo mundo do servidor. Menções e conversa direta avisam sempre; cada um ainda pode silenciar o servidor.">
        <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Notificação padrão">
          {(
            [
              ["all", "Todas as mensagens", "Som e aviso para tudo que chega."],
              ["mentions", "Só @menções", "O resto só acende a bolinha de não lida."],
            ] as const
          ).map(([id, title, text]) => {
            const on = (server.default_notify ?? "all") === id;
            return (
              <button key={id} type="button" role="radio" aria-checked={on} onClick={() => void patch({ default_notify: id })} className={`press rounded-[12px] px-4 py-3 text-left ring-1 ${on ? "bg-cocoa-4 ring-ember" : "bg-cocoa-3 ring-transparent hover:bg-cocoa-4"}`}>
                <span className="block text-[14px] font-semibold">{title}</span>
                <span className="block text-[12.5px] text-oat/55">{text}</span>
              </button>
            );
          })}
        </div>
      </Section>
      <Section title="Hall da Fama" hint="Quantas pessoas diferentes precisam reagir (sem contar quem escreveu) para a mensagem entrar no Hall.">
        <div className="flex flex-wrap gap-1.5">
          {[1, 2, 3, 4, 5, 7, 10].map((n) => (
            <button key={n} type="button" onClick={() => void patch({ hall_threshold: n })} className={`${pill(server.hall_threshold === n)} min-w-9 tabular-nums`}>
              {n}
            </button>
          ))}
        </div>
      </Section>
      <Section title="Hype" hint="O botão de hype chama todo mundo do servidor para a call. Aqui você escolhe de quanto em quanto tempo alguém pode chamar de novo.">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              [30, "30 s"],
              [60, "1 min"],
              [120, "2 min"],
              [300, "5 min"],
              [600, "10 min"],
              [1800, "30 min"],
              [0, "Desligado"],
            ] as const
          ).map(([n, label]) => (
            <button key={n} type="button" aria-pressed={(server.hype_cooldown ?? 120) === n} onClick={() => void patch({ hype_cooldown: n })} className={pill((server.hype_cooldown ?? 120) === n)}>
              {label}
            </button>
          ))}
        </div>
      </Section>
    </div>
  );
}

function SoundsTab({ server, admin }: { server: Server; admin: boolean }) {
  const me = useStore((s) => s.me)!;
  const [name, setName] = useState("");
  const [emoji, setEmoji] = useState("🔊");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <div className="max-w-2xl">
      <H>Soundboard</H>
      <p className="-mt-3 mb-5 text-[14px] text-oat/55">Sons que qualquer um toca para todo mundo na call. Até 60 por servidor, 2 MB cada (até 8 segundos tocam).</p>
      <form
        className="rounded-[14px] bg-cocoa-3 p-4"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!file) return setError("Escolha um arquivo de som.");
          setBusy(true);
          setError("");
          try {
            await upload(`/servers/${server.id}/sounds`, file, { name, emoji });
            setName("");
            setFile(null);
          } catch (err) {
            setError(errorText(err));
          }
          setBusy(false);
        }}
      >
        <div className="flex flex-wrap gap-2">
          <input className="field !w-16 text-center text-[20px]" value={emoji} onChange={(e) => setEmoji(e.target.value.slice(-2))} aria-label="Emoji do som" />
          <input className="field min-w-[160px] flex-1" value={name} onChange={(e) => setName(e.target.value)} placeholder="Nome (ex.: bruh, risada)" maxLength={32} required />
          <FileButton
            accept="audio/*,.mp3,.ogg,.wav,.m4a,.webm"
            onFile={(f) => {
              setFile(f);
              if (!name) setName(f.name.replace(/\.[^.]+$/, "").slice(0, 32));
            }}
            className="btn-quiet h-[46px] px-3.5 text-[13.5px]"
          >
            <Upload className="size-4" /> {file ? file.name.slice(0, 18) : "Arquivo"}
          </FileButton>
          <button type="submit" disabled={busy} className="btn-ember h-[46px] px-4 text-[14px]">
            {busy ? "Enviando…" : "Adicionar"}
          </button>
        </div>
        <FormError>{error}</FormError>
      </form>
      <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-3">
        {server.sounds.map((s) => (
          <div key={s.id} className="group flex items-center gap-2 rounded-[12px] bg-cocoa-3 p-2.5">
            <button type="button" onClick={() => void new Audio(s.url).play()} aria-label={`Ouvir ${s.name}`} className="press grid size-9 shrink-0 place-items-center rounded-[10px] bg-cocoa-5 text-[18px]">
              {s.emoji || "🔊"}
            </button>
            <span className="min-w-0 flex-1 truncate text-[14px] font-medium">{s.name}</span>
            {(admin || s.uploader_id === me.id) && (
              <button
                type="button"
                onClick={() => void api(`/sounds/${s.id}`, { method: "DELETE" }).catch((e) => toast(errorText(e)))}
                aria-label={`Apagar ${s.name}`}
                className="press hidden size-7 place-items-center rounded-[8px] text-rust hover:bg-rust/15 group-hover:grid"
              >
                <Trash2 className="size-4" />
              </button>
            )}
          </div>
        ))}
      </div>
      {!server.sounds.length && <p className="mt-6 text-[14px] text-oat/45">Nenhum som ainda. Comece pelo clássico “bruh”.</p>}
    </div>
  );
}

function EmojisTab({ server, admin }: { server: Server; admin: boolean }) {
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  return (
    <div className="max-w-2xl">
      <H>Emojis do servidor</H>
      <p className="-mt-3 mb-5 text-[14px] text-oat/55">
        Use no chat com <code className="rounded bg-cocoa-0 px-1">:nome:</code>. PNG, GIF ou WebP de até 1 MB, animados também.
      </p>
      <div className="flex flex-wrap gap-2 rounded-[14px] bg-cocoa-3 p-4">
        <div className="relative min-w-[180px] flex-1">
          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-oat/35">:</span>
          <input className="field px-6" value={name} onChange={(e) => setName(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ""))} placeholder="nome_do_emoji" maxLength={32} />
          <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-oat/35">:</span>
        </div>
        <FileButton
          accept="image/png,image/gif,image/webp,image/jpeg"
          className="btn-ember h-[46px] px-4 text-[14px]"
          onFile={async (f) => {
            setError("");
            const n = name || f.name.replace(/\.[^.]+$/, "").toLowerCase().replace(/[^a-z0-9_]/g, "_").slice(0, 32);
            try {
              await upload(`/servers/${server.id}/emojis`, f, { name: n });
              setName("");
            } catch (err) {
              setError(errorText(err));
            }
          }}
        >
          <Upload className="size-4" /> Subir emoji
        </FileButton>
        <FormError>{error}</FormError>
      </div>
      <div className="mt-5 grid grid-cols-3 gap-2 sm:grid-cols-4">
        {server.emojis.map((e) => (
          <div key={e.id} className="group flex items-center gap-2 rounded-[12px] bg-cocoa-3 p-2.5">
            <img src={e.url} alt={e.name} className="size-8 object-contain" />
            <span className="min-w-0 flex-1 truncate text-[13px]">:{e.name}:</span>
            {admin && (
              <button type="button" onClick={() => void api(`/emojis/${e.id}`, { method: "DELETE" }).catch((x) => toast(errorText(x)))} aria-label={`Apagar ${e.name}`} className="hidden text-rust group-hover:block">
                <Trash2 className="size-4" />
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

/** Atalhos do topo da lateral: mostrar ou esconder e mudar a ordem (também dá arrastando na lateral). */
function PagesSection({ server }: { server: Server }) {
  const pages = orderedPages(server);
  const hidden = server.pages_hidden ?? [];
  const keys = pages.map((p) => p.key);
  const swapAt = (i: number, j: number) => {
    const next = [...keys];
    [next[i], next[j]] = [next[j], next[i]];
    void savePages(server, next, hidden);
  };
  return (
    <Section title="Atalhos do topo" hint="O que aparece acima dos canais. Escondido, some para todo mundo. Na lateral dá para arrastar e usar o botão direito.">
      <ul className="divide-y divide-oat/[0.06] overflow-hidden rounded-[14px] bg-cocoa-0/60">
        {pages.map((p, i) => {
          const on = !hidden.includes(p.key);
          return (
            <li key={p.key} className="flex items-center gap-3 px-3 py-2">
              <span className={`flex min-w-0 flex-1 items-center gap-2 text-[14.5px] [&_svg]:size-[18px] [&_svg]:text-oat/45 ${on ? "" : "text-oat/40"}`}>
                {p.icon}
                {p.label}
                {p.key === "guia" && !server.guide?.enabled && <span className="text-[12px] text-oat/35">(só aparece com o guia ligado)</span>}
              </span>
              <button type="button" disabled={i === 0} onClick={() => swapAt(i, i - 1)} aria-label={`Subir ${p.label}`} className="press grid size-8 place-items-center rounded-md text-oat/50 hover:bg-cocoa-4 disabled:opacity-30">
                <ArrowUp className="size-4" />
              </button>
              <button type="button" disabled={i === pages.length - 1} onClick={() => swapAt(i, i + 1)} aria-label={`Descer ${p.label}`} className="press grid size-8 place-items-center rounded-md text-oat/50 hover:bg-cocoa-4 disabled:opacity-30">
                <ArrowDown className="size-4" />
              </button>
              <Toggle checked={on} onChange={(v) => void savePages(server, keys, v ? hidden.filter((k) => k !== p.key) : [...hidden, p.key])} label={`Mostrar ${p.label}`} />
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

function ChannelsTab({ server }: { server: Server }) {
  return (
    <div className="max-w-xl">
      <PagesSection server={server} />
      <H>Canais</H>
      <div className="space-y-2">
        {server.channels.map((c) => (
          <ChannelRow key={c.id} server={server} id={c.id} name={c.name} topic={c.topic} type={c.type} limit={c.user_limit ?? 0} />
        ))}
      </div>
    </div>
  );
}

type TemplateChannel = {
  id: string;
  name: string;
  type: "text" | "voice";
  category: string;
  category_position: number;
  position: number;
  private: boolean;
  user_limit: number;
};

type TemplatePreview = { name: string; fingerprint: string; channels: TemplateChannel[] };

function DiscordTemplateTab({ server }: { server: Server }) {
  const [code, setCode] = useState("");
  const [preview, setPreview] = useState<TemplatePreview | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [mode, setMode] = useState<"add" | "replace">("add");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState("");
  const [error, setError] = useState("");
  const groups = preview ? Array.from(new Set(preview.channels.map((channel) => channel.category))) : [];

  async function load() {
    setBusy(true);
    setError("");
    setResult("");
    setPreview(null);
    try {
      const data = await api<TemplatePreview>(`/servers/${server.id}/discord-template/preview`, { json: { template: code } });
      setPreview(data);
      setSelected(data.channels.filter((channel) => !channel.private).map((channel) => channel.id));
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy(false);
    }
  }

  async function runImport() {
    if (!preview || selected.length === 0) return;
    const confirmation = mode === "replace"
      ? `Substituir os ${server.channels.length} canais atuais de ${server.name}? A operação será recusada se houver mensagens, vínculos ou permissões próprias.`
      : `Adicionar ${selected.length} canais a ${server.name}?`;
    if (!(await ask({ title: confirmation, ok: mode === "replace" ? "Substituir" : "Adicionar", danger: mode === "replace" }))) return;
    setBusy(true);
    setError("");
    try {
      const outcome = await api<{ created: number; skipped: number }>(`/servers/${server.id}/discord-template/import`, {
        json: { template: code, selected, mode, fingerprint: preview.fingerprint },
      });
      setResult(`Criados ${outcome.created} canais. Já existentes ${outcome.skipped}.`);
      toast("Importação concluída.");
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="max-w-xl space-y-4">
      <H>Importar modelo do Discord</H>
      <p className="text-[13px] text-oat/60">Cole um link discord.new ou código. Categorias aparecem na prévia, mas os canais serão criados na lista do servidor.</p>
      <div className="flex gap-2">
        <input className="field flex-1" value={code} onChange={(event) => { setCode(event.target.value); setPreview(null); }} placeholder="https://discord.new/..." aria-label="Link ou código do modelo" />
        <button type="button" className="btn-ember px-4" disabled={busy || !code.trim()} onClick={() => void load()}>Ver prévia</button>
      </div>
      {preview && (
        <>
          <p className="text-[13px] text-oat/70">{preview.name} · {preview.channels.length} canais. Canais privados ficam bloqueados.</p>
          <div className="max-h-72 space-y-4 overflow-y-auto">
            {groups.map((category) => (
              <div key={category || "sem-categoria"}>
                <h3 className="mb-1 text-[13px] font-semibold text-oat">{category || "Sem categoria"}</h3>
                {preview.channels.filter((channel) => channel.category === category).map((channel) => (
                  <label key={channel.id} className="flex items-center gap-2 py-1 text-[13px] text-oat/75">
                    <input type="checkbox" disabled={channel.private} checked={selected.includes(channel.id)} onChange={(event) => setSelected((current) => event.target.checked ? [...current, channel.id] : current.filter((id) => id !== channel.id))} />
                    <span>{channel.type === "text" ? "#" : "🔊"} {channel.name}</span>
                    {channel.user_limit > 0 && <span>· limite {channel.user_limit}</span>}
                    {channel.private && <span className="text-rust">Privado no Discord</span>}
                  </label>
                ))}
              </div>
            ))}
          </div>
          <label className="flex items-center gap-2 text-[13px] text-oat">
            Modo
            <Lista className="field" value={mode} onChange={(event) => setMode(event.target.value as "add" | "replace")}>
              <option value="add">Adicionar sem duplicar</option>
              <option value="replace">Substituir canais vazios</option>
            </Lista>
          </label>
          <p className="text-[13px] text-oat/60">{selected.length} selecionados. {mode === "replace" ? `${server.channels.length} canais atuais serão verificados antes da substituição.` : "Canais existentes com o mesmo nome serão preservados."}</p>
          <button type="button" className="btn-ember px-4" disabled={busy || selected.length === 0} onClick={() => void runImport()}>{busy ? "Aguarde…" : "Confirmar importação"}</button>
        </>
      )}
      {error && <p role="alert" className="text-[13px] text-rust">{error}</p>}
      {result && <p role="status" className="text-[13px] text-oat">{result}</p>}
    </div>
  );
}

function ChannelRow({ server, id, name, topic, type, limit }: { server: Server; id: string; name: string; topic: string; type: "text" | "voice"; limit: number }) {
  const [f, setF] = useState({ name, topic, user_limit: limit });
  const dirty = f.name !== name || f.topic !== topic || f.user_limit !== limit;
  return (
    <div className="rounded-[12px] bg-cocoa-3 p-3">
      <div className="flex items-center gap-2">
        {type === "text" ? <Hash className="size-4 text-oat/45" /> : <Volume2 className="size-4 text-oat/45" />}
        <input className="field h-9 flex-1 !py-0" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} aria-label="Nome do canal" />
        <button
          type="button"
          onClick={async () => {
            if (!(await ask({ title: `Apagar ${type === "text" ? "#" : ""}${name}?`, text: "As mensagens vão junto.", ok: "Apagar", danger: true }))) return;
            await api(`/channels/${id}`, { method: "DELETE" }).catch((e) => toast(errorText(e)));
          }}
          aria-label="Apagar canal"
          className="press grid size-9 place-items-center rounded-[10px] text-rust hover:bg-rust/15"
        >
          <Trash2 className="size-4" />
        </button>
      </div>
      {type === "text" && <input className="field mt-2 h-9 !py-0 text-[13.5px]" value={f.topic} placeholder="Tópico do canal" onChange={(e) => setF({ ...f, topic: e.target.value })} />}
      {type === "voice" && (
        <label className="mt-2 flex items-center gap-2 text-[13px] text-oat/60">
          Limite de pessoas
          <input
            type="number"
            min={0}
            max={99}
            className="field h-8 !w-16 !py-0 text-center text-[13.5px]"
            value={f.user_limit}
            onChange={(e) => setF({ ...f, user_limit: Math.max(0, Math.min(99, Number(e.target.value) || 0)) })}
            aria-label={`Limite de pessoas em ${name}`}
          />
          <span className="text-[12px] text-oat/40">0 = sem limite. Admins e quem modera a call entram mesmo cheia.</span>
        </label>
      )}
      {dirty && (
        <button type="button" onClick={() => void api(`/channels/${id}`, { method: "PATCH", json: f }).catch((e) => toast(errorText(e)))} className="btn-ember mt-2 h-8 px-3 text-[13px]">
          Salvar
        </button>
      )}
      <ChannelAccess server={server} channelId={id} />
    </div>
  );
}

