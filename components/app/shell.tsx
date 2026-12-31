"use client";

import { FirstSteps } from "@/components/app/first-steps";
import { PersistentPlayer } from "./music-player";
import { ShortcutsHost } from "./shortcuts";
import { MessageAlerts } from "./avisos";
import { ContextMenuHost } from "./context-menu";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useStore } from "@/lib/store";
import { useRoute, useUI } from "@/lib/ui";
import { accentVars } from "@/lib/theme";
import { FONTS, lighter, paletteVars, themeImageUrl, tintColor, useLook } from "@/lib/aparencia";
import { todayBR } from "@/lib/efeitos";
import { appEventsFor } from "@/lib/eventos-app";
import { watchAway } from "@/lib/longe";
import { serverEvents } from "@/lib/eventos-servidor";
import { EventBanner, EventLayer } from "./efeitos";
import { SeloAlert } from "./selos";
import { TroteBar } from "./trote";
import { ServerRail } from "./rail";
import { HomeSidebar, ServerSidebar } from "./sidebars";
import { UserBar, VoiceBar } from "./user-bar";
import { ChatView } from "./chat";
import { FriendsView } from "./friends";
import { ForwardHost, SavedView } from "./salvas";
import { VoiceView } from "./voice-view";
import { HallView } from "./hall";
import { ShowsView } from "./shows";
import { MemberList } from "./members";
import { ProfilePopover } from "./profile";
import { UserMenu } from "./user-menu";
import { UpdateBanner } from "./update-banner";
import { GameInviteAlert, HypeAlert, StreamInviteAlert } from "./hype";
import { ControleHost } from "./controle";
import { NoiteAlert, NoitesView } from "./noites";
import { PalpitaoView, PalpiteAlert } from "./palpitao";
import { FantasyAlerts } from "./fantasy/alertas";
import { RetroView } from "./retro";
import { FantasyView } from "./fantasy/view";
import { GuideAuto, GuideView } from "./guia";
import { MascoteBoasVindas } from "./mascote";
import { GameReporter } from "./jogo-app";
import { MusicReporter } from "./ouvindo";
import { ActivityAsk } from "./pergunta-atividade";
import { AutoStatus } from "./auto-status";
import { Modals } from "./modals";
import { UnlockCelebration } from "./flair";
import { ScreenGuard } from "./screen-guard";
import { WhatsNew } from "./whats-new";
import { AskHost } from "./bits";


export function Shell() {
  const route = useRoute();
  const router = useRouter();
  const servers = useStore((s) => s.servers);
  const dms = useStore((s) => s.dms);
  const connected = useStore((s) => s.connected);
  const navOpen = useUI((s) => s.navOpen);
  const focusOn = useUI((s) => s.focus);
  const showMembers = useUI((s) => s.showMembers);
  const membersSheet = useUI((s) => s.membersSheet);
  const toastMsg = useUI((s) => s.toast);

  const server = route.kind === "server" ? servers[route.serverId] : undefined;
  const channel = server && route.kind === "server" ? server.channels.find((c) => c.id === route.channelId) : undefined;
  const dm = route.kind === "dm" ? dms.find((d) => d.id === route.id) : undefined;
  const page = route.kind === "server" ? route.page : undefined;

  // servidor sem canal na rota: abre o primeiro canal de texto (ou o último visitado)
  useEffect(() => {
    if (route.kind !== "server") return;
    if (!server) {
      if (Object.keys(servers).length || route.serverId) router.replace("/app");
      return;
    }
    if (!channel && !route.page) {
      let last: string | null = null;
      try {
        last = localStorage.getItem(`cdg:last:${server.id}`);
      } catch {
        /* sem armazenamento */
      }
      const target = server.channels.find((c) => c.id === last) ?? server.channels.find((c) => c.type === "text") ?? server.channels[0];
      if (target) router.replace(`/app/s/${server.id}/${target.id}`);
    } else if (channel) {
      try {
        localStorage.setItem(`cdg:last:${server.id}`, channel.id);
      } catch {
        /* sem armazenamento */
      }
    }
  }, [route, server, channel, servers, router]);

  useEffect(() => {
    if (route.kind === "dm" && !dm && dms.length >= 0) {
      const t = window.setTimeout(() => {
        if (!useStore.getState().dms.some((d) => d.id === route.id)) router.replace("/app");
      }, 1500);
      return () => window.clearTimeout(t);
    }
  }, [route, dm, dms.length, router]);

  // fecha a gaveta (celular) ao navegar
  const navSpot = route.kind === "server" ? (route.channelId ?? route.page) : route.kind === "dm" ? route.id : (route.page ?? "");
  useEffect(() => {
    useUI.setState({ navOpen: false });
  }, [route.kind, navSpot]);

  const tint = server?.accent;

  // aparência: estilizado (vidro tingido) ou normal; a cor do vidro é a escolhida, a do perfil ou a do servidor
  const lookStyle = useLook((s) => s.style);
  const lookTint = useLook((s) => s.tint);
  const density = useLook((s) => s.density);
  const accent = useLook((s) => s.accent);
  const myAccent = useStore((s) => s.me?.accent);
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.look = lookStyle === "estilizado" ? "glass" : "plain";
    root.style.setProperty("--glass-tint", tintColor(lookTint, tint, myAccent));
  }, [lookStyle, lookTint, tint, myAccent]);
  useEffect(() => {
    document.documentElement.dataset.density = density;
  }, [density]);
  // cor de destaque do app inteiro (inclusive modais e cartões, que abrem fora desta árvore):
  // a que a pessoa escolheu em Aparência; senão, a do servidor; senão, a padrão
  useEffect(() => {
    const vars = (accent ? { "--color-ember": accent, "--color-ember-2": lighter(accent) } : accentVars(tint)) as Record<string, string> | undefined;
    if (!vars) return;
    const root = document.documentElement.style;
    for (const [k, v] of Object.entries(vars)) root.setProperty(k, v);
    return () => {
      for (const k of Object.keys(vars)) root.removeProperty(k);
    };
  }, [accent, tint]);

  // o app inteiro: cores de fundo, barra lateral e chat, letra, cantos, balões e imagem de fundo
  const bg = useLook((s) => s.bg);
  const panel = useLook((s) => s.panel);
  const chatBg = useLook((s) => s.chat);
  const font = useLook((s) => s.font);
  const radius = useLook((s) => s.radius);
  const bubbles = useLook((s) => s.bubbles);
  const image = useLook((s) => themeImageUrl(s.image));
  const blur = useLook((s) => s.blur);
  useEffect(() => {
    const vars = paletteVars({ bg, panel, chat: chatBg });
    const root = document.documentElement.style;
    for (const [k, v] of Object.entries(vars)) root.setProperty(k, v);
    return () => {
      for (const k of Object.keys(vars)) root.removeProperty(k);
    };
  }, [bg, panel, chatBg]);
  useEffect(() => {
    const root = document.documentElement;
    if (font === "padrao") {
      delete root.dataset.font;
      root.style.removeProperty("--app-font");
    } else {
      root.dataset.font = font;
      root.style.setProperty("--app-font", FONTS[font].css);
    }
    if (radius === "padrao") delete root.dataset.radius;
    else root.dataset.radius = radius;
    if (bubbles) root.dataset.bubbles = "1";
    else delete root.dataset.bubbles;
    if (image) root.dataset.themeImg = "1";
    else delete root.dataset.themeImg;
  }, [font, radius, bubbles, image]);

  // eventos temáticos do app (pela data de Brasília; refaz a lista uma vez por hora)
  const [hour, setHour] = useState(() => Math.floor(Date.now() / 3600000));
  useEffect(() => {
    const t = window.setInterval(() => setHour(Math.floor(Date.now() / 3600000)), 60000);
    return () => window.clearInterval(t);
  }, []);
  const appEvents = useMemo(() => [...serverEvents(server, todayBR(hour * 3600000)), ...appEventsFor(hour * 3600000)], [hour, server]);

  // janela sem foco: os enfeites param (html[data-longe])
  useEffect(() => watchAway(), []);

  // título da aba
  useEffect(() => {
    document.title = channel
      ? `${channel.type === "text" ? "#" : ""}${channel.name} · ${server?.name}`
      : page && server
        ? `${page === "hall" ? "Hall da Fama" : page === "noites" ? "Noite da turma" : page === "retro" ? "Retrospectiva" : page === "fantasy" ? "Fantasy" : page === "guia" ? "Guia do servidor" : page === "palpitao" ? "Palpitão" : "Onde paramos"} · ${server.name}`
      : dm
        ? `${dm.recipients.map((u) => u.display_name).join(", ")} · Call dos Games`
        : "Call dos Games";
  }, [channel, server, dm, page]);

  let main: React.ReactNode = <FriendsView />;
  if (route.kind === "home" && route.page === "salvas") main = <SavedView />;
  if (route.kind === "dm" && dm) main = <ChatView channelId={dm.id} dm={dm} />;
  if (channel?.type === "text") main = <ChatView channelId={channel.id} server={server} channel={channel} />;
  if (channel?.type === "voice" && server) main = <VoiceView channel={channel} server={server} />;
  if (route.kind === "server" && !channel) main = <div className="flex-1 bg-cocoa-3" />;
  if (server && page === "hall") main = <HallView server={server} />;
  if (server && page === "lista") main = <ShowsView server={server} />;
  if (server && page === "noites") main = <NoitesView server={server} />;
  if (server && page === "retro") main = <RetroView server={server} />;
  if (server && page === "fantasy") main = <FantasyView server={server} />;
  if (server && page === "palpitao") main = <PalpitaoView key={server.id} server={server} />;
  if (server && page === "guia") main = <GuideView server={server} />;

  const members = server && channel?.type === "text" && showMembers;
  // cada tela tem sua rede de proteção: se uma quebrar, a call (que mora acima) não cai junto
  const screenKey = route.kind === "server" ? `s:${route.serverId}:${route.channelId ?? route.page ?? ""}` : route.kind === "dm" ? `d:${route.id}` : `h:${route.page ?? ""}`;
  // modo foco só vale na tela da call
  const focus = focusOn && channel?.type === "voice";

  return (
    <div className="shell-root flex h-svh overflow-hidden bg-cocoa-1">
      {image && <div className="theme-image" aria-hidden style={{ backgroundImage: `url("${image}")`, filter: blur ? `blur(${blur}px)` : undefined }} />}
      {/* navegação: fixa no desktop, gaveta no celular */}
      <div
        className={`fixed inset-y-0 left-0 z-40 flex transition-transform duration-200 md:static md:translate-x-0 ${navOpen ? "translate-x-0" : "-translate-x-full"} ${focus ? "md:hidden" : ""}`}
      >
        <ServerRail />
        <div className="shell-side flex w-[248px] flex-col bg-cocoa-2">
          <ScreenGuard resetKey={screenKey}>
            {server ? <ServerSidebar server={server} activeId={channel?.id ?? null} page={page} /> : <HomeSidebar activeDm={dm?.id ?? null} page={route.kind === "home" ? route.page : undefined} />}
            {server && <GuideAuto server={server} />}
          </ScreenGuard>
          <ScreenGuard compact>
            <VoiceBar />
          </ScreenGuard>
          <ScreenGuard compact>
            <UserBar />
          </ScreenGuard>
        </div>
      </div>
      {navOpen && <div className="fixed inset-0 z-30 bg-cocoa-0/60 md:hidden" onClick={() => useUI.setState({ navOpen: false })} />}

      <main className="shell-main flex min-w-0 flex-1 flex-col bg-cocoa-3">
        <EventBanner />
        <TroteBar />
        <ActivityAsk />
        <UpdateBanner />
        {!connected && (
          <div className="bg-honey/90 px-4 py-1.5 text-center text-[12.5px] font-semibold text-cocoa-0">Reconectando ao servidor da turma…</div>
        )}
        <div className="flex min-h-0 flex-1">
          <div className="flex min-w-0 flex-1 flex-col">
            <ScreenGuard resetKey={screenKey}>{main}</ScreenGuard>
          </div>
          {members && (
            <ScreenGuard resetKey={screenKey} compact>
              <MemberList server={server!} />
            </ScreenGuard>
          )}
        </div>
      </main>

      {/* membros em gaveta: no celular a lista do lado não cabe */}
      {server && membersSheet && (
        <>
          <div className="fixed inset-0 z-40 bg-cocoa-0/60 lg:hidden" onClick={() => useUI.setState({ membersSheet: false })} />
          <div className="sheet-right fixed inset-y-0 right-0 z-40 w-[min(320px,88vw)] shadow-2xl lg:hidden">
            <ScreenGuard resetKey={screenKey} compact>
              <MemberList server={server} sheet />
            </ScreenGuard>
          </div>
        </>
      )}

      <ScreenGuard resetKey={screenKey} compact>
        <ProfilePopover />
        <UserMenu />
        <HypeAlert />
        <EventLayer events={appEvents} />
        {server && <MascoteBoasVindas key={server.id} server={server} />}
        <SeloAlert />
        <GameInviteAlert />
        <StreamInviteAlert />
        <ControleHost />
        <NoiteAlert />
      <PalpiteAlert />
        <FantasyAlerts />
      </ScreenGuard>
      <ScreenGuard compact>
        <PersistentPlayer />
      </ScreenGuard>
      <ScreenGuard resetKey={screenKey} compact>
        <MessageAlerts />
        <ContextMenuHost />
        <GameReporter />
        <MusicReporter />
        <AutoStatus />
        <Modals />
        <ForwardHost />
        <WhatsNew />
        <ShortcutsHost />
        <FirstSteps />
        {/* conquista liberada: carta com a raridade e o que veio junto */}
        <UnlockCelebration />
      </ScreenGuard>
      <AskHost />
      {toastMsg && (
        <div key={toastMsg.id} role="status" className="slide-in glass-float toast-glass fixed bottom-5 left-1/2 z-[60] -translate-x-1/2 rounded-[12px] bg-oat px-4 py-2.5 text-[13.5px] font-semibold text-cocoa-0">
          {toastMsg.text}
        </div>
      )}
    </div>
  );
}
