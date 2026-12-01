"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Gamepad2, Megaphone, MonitorUp, Volume2, X } from "lucide-react";
import { api, errorText } from "@/lib/api";
import { useStore } from "@/lib/store";
import { toast } from "@/lib/ui";
import { chime, useVoice } from "@/lib/voice";
import type { User } from "@/lib/types";
import { Avatar } from "./bits";
import { useOpenDm } from "./friends";

interface Hype {
  server_id: string;
  server_name: string;
  channel_id: string;
  channel_name: string;
  in_call: number;
  by: User;
}

/** Botão de hype: avisa todo mundo do servidor para entrar na call. */
export async function sendHype(channelId: string) {
  try {
    const r = await api<{ notified: number }>(`/channels/${channelId}/hype`, { method: "POST" });
    toast(r.notified ? `📣 Chamado! ${r.notified === 1 ? "1 pessoa avisada" : `${r.notified} pessoas avisadas`}.` : "📣 Chamado! (ainda não tem mais ninguém no servidor)");
    askNotifications();
  } catch (e) {
    toast(errorText(e));
  }
}

/** Pede para avisar com o app minimizado (só pergunta uma vez, e só depois de um clique). */
export function askNotifications() {
  try {
    if ("Notification" in window && Notification.permission === "default") void Notification.requestPermission();
  } catch {
    /* sem notificações */
  }
}

export function HypeButton({ channelId, compact }: { channelId: string; compact?: boolean }) {
  const [busy, setBusy] = useState(false);
  const off = useStore((s) => Object.values(s.servers).find((sv) => sv.channels.some((c) => c.id === channelId))?.hype_cooldown === 0);
  if (off) return null;
  return (
    <button
      type="button"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        await sendHype(channelId);
        setBusy(false);
      }}
      title="Hype: chama todo mundo do servidor para a call"
      aria-label="Chamar a turma para a call (hype)"
      className={
        compact
          ? "press flex h-8 items-center gap-1.5 rounded-[9px] px-2.5 text-[13px] font-semibold text-honey hover:bg-cocoa-4"
          : "btn-ember inline-flex h-10 items-center gap-2 px-5 text-[14.5px]"
      }
    >
      <Megaphone className="size-4" />
      <span className={compact ? "hidden sm:inline" : ""}>{compact ? "Hype" : "Chamar a turma"}</span>
    </button>
  );
}

/** O aviso que aparece para quem foi chamado. */
export function HypeAlert() {
  const [hype, setHype] = useState<Hype | null>(null);
  const v = useVoice();
  const router = useRouter();
  const joinVolume = v.prefs.joinVolume;
  const inChannel = v.channelId;

  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent).detail as Hype;
      if (inChannel === d.channel_id) return; // já está lá
      setHype(d);
      chime("self", joinVolume);
      window.setTimeout(() => chime("ping", joinVolume), 450);
      try {
        if (document.hidden && "Notification" in window && Notification.permission === "granted") {
          const n = new Notification(`📣 ${d.by.display_name} está chamando a turma`, {
            body: `Entra na call ${d.channel_name} em ${d.server_name}!`,
            tag: `hype-${d.server_id}`,
          });
          n.onclick = () => {
            window.focus();
            router.push(`/app/s/${d.server_id}/${d.channel_id}`);
            n.close();
          };
        }
      } catch {
        /* sem notificações */
      }
    };
    window.addEventListener("cdg:hype", on);
    return () => window.removeEventListener("cdg:hype", on);
  }, [inChannel, joinVolume, router]);

  // some sozinho depois de meio minuto
  useEffect(() => {
    if (!hype) return;
    const t = window.setTimeout(() => setHype(null), 30_000);
    return () => window.clearTimeout(t);
  }, [hype]);

  if (!hype) return null;
  const u = hype.by;
  return (
    <div role="alert" className="slide-in fixed right-4 top-4 z-[65] w-[min(360px,calc(100vw-32px))] overflow-hidden rounded-[18px] bg-cocoa-0 shadow-[0_18px_50px_rgb(0_0_0/0.5)]">
      <div className="h-1.5 bg-gradient-to-r from-ember via-honey to-rust" />
      <div className="flex gap-3 p-4">
        <Avatar name={u.display_name} avatar={u.avatar} accent={u.accent} size={44} />
        <div className="min-w-0 flex-1">
          <p className="label text-honey">📣 Hype em {hype.server_name}</p>
          <p className="mt-1 text-[14.5px] leading-snug">
            <b>{u.display_name}</b> está chamando a turma para a call <b>🔊 {hype.channel_name}</b>
            {hype.in_call > 1 ? ` (já tem ${hype.in_call} lá)` : ""}!
          </p>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              className="btn-ember inline-flex h-9 items-center gap-1.5 px-4 text-[13.5px]"
              onClick={() => {
                router.push(`/app/s/${hype.server_id}/${hype.channel_id}`);
                void v.join(hype.channel_id);
                setHype(null);
                askNotifications();
              }}
            >
              <Volume2 className="size-4" /> Entrar na call
            </button>
            <button
              type="button"
              className="h-9 rounded-[10px] px-3 text-[13.5px] font-semibold text-oat/60 hover:bg-cocoa-3 hover:text-oat"
              onClick={() => {
                setHype(null);
                askNotifications();
              }}
            >
              Agora não
            </button>
          </div>
        </div>
        <button type="button" onClick={() => setHype(null)} className="self-start rounded-md p-1 text-oat/40 hover:text-oat" aria-label="Fechar aviso">
          <X className="size-4" />
        </button>
      </div>
    </div>
  );
}

/** Linha do chat que registra o hype (para quem estava fora ver depois). */
export function HypeLine({ channelId, name, stamp, serverId }: { channelId: string; name: string; stamp: string; serverId?: string }) {
  const channel = useStore((s) => (serverId ? s.servers[serverId]?.channels.find((c) => c.id === channelId) : undefined));
  const router = useRouter();
  const v = useVoice();
  return (
    <div className="group flex items-center gap-3 px-4 py-1.5 text-[14px] text-oat/60 hover:bg-cocoa-2/40">
      <span className="w-10 text-center text-[16px]" aria-hidden>
        📣
      </span>
      <span className="min-w-0">
        <b className="text-oat">{name}</b> chamou a turma para a call{" "}
        {channel ? (
          <button
            type="button"
            onClick={() => {
              router.push(`/app/s/${serverId}/${channel.id}`);
              void v.join(channel.id);
            }}
            className="font-semibold text-ember-2 hover:underline"
          >
            🔊 {channel.name}
          </button>
        ) : (
          "de voz"
        )}
        <span className="ml-2 text-[11.5px] text-oat/30">{stamp}</span>
      </span>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* convite de jogo: "chama pra jogar"                                  */
/* ------------------------------------------------------------------ */

type GameInvite = { id: string; by: User; game: string; channel_id?: string; channel_name?: string; server_id?: string };

export async function inviteToPlay(userId: string, name: string, game: string) {
  try {
    await api(`/users/${userId}/game-invite`, { method: "POST" });
    toast(`🎮 Chamou ${name} pra jogar ${game}.`);
  } catch (e) {
    toast(errorText(e));
  }
}

/** Botão do perfil: aparece quando a pessoa está jogando algo. */
export function InviteToPlay({ userId, name }: { userId: string; name: string }) {
  const game = useStore((s) => s.games[userId]);
  const [busy, setBusy] = useState(false);
  if (!game) return null;
  return (
    <button
      type="button"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        await inviteToPlay(userId, name, game.name);
        setBusy(false);
      }}
      className="press mt-2 flex w-full items-center gap-2 rounded-[10px] bg-moss/15 px-2.5 py-2 text-left text-[13px] hover:bg-moss/25 disabled:opacity-60"
    >
      <Gamepad2 className="size-4 shrink-0 text-moss" />
      <span className="min-w-0 flex-1 truncate">
        Jogando <b>{game.name}</b>
      </span>
      <span className="shrink-0 font-semibold text-moss">Chamar pra jogar</span>
    </button>
  );
}

/* ------------------------------------------------------------------ */
/* convite para transmitir: "mostra a tela?"                            */
/* ------------------------------------------------------------------ */

type StreamInvite = { id: string; by: User; channel_id: string; channel_name: string; server_id: string };

/** Quem topou transmitir entra na call e a janela de compartilhar tela abre sozinha (o navegador ainda pede um clique para escolher a tela). */
let shareAskFor: string | null = null;
export function askToShareOn(channelId: string) {
  shareAskFor = channelId;
  window.dispatchEvent(new Event("cdg:pedir-tela"));
}
/** A call já está pronta neste canal? Então abre a janela uma vez só. */
export function takeShareAsk(channelId: string | null): boolean {
  if (!channelId || shareAskFor !== channelId) return false;
  shareAskFor = null;
  return true;
}

export async function inviteToStream(userId: string, name: string) {
  try {
    const r = await api<{ channel_name: string }>(`/users/${userId}/stream-invite`, { method: "POST" });
    toast(`📺 Pediu para ${name} mostrar a tela (call ${r.channel_name}).`);
  } catch (e) {
    toast(errorText(e));
  }
}

/** Botão do perfil: pedir para a pessoa transmitir a tela. */
export function InviteToStream({ userId, name }: { userId: string; name: string }) {
  const online = useStore((s) => (s.presence[userId]?.status ?? s.users[userId]?.status ?? "offline") !== "offline");
  const [busy, setBusy] = useState(false);
  if (!online) return null;
  return (
    <button
      type="button"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        await inviteToStream(userId, name);
        setBusy(false);
      }}
      className="press mt-2 flex w-full items-center gap-2 rounded-[10px] bg-ember/15 px-2.5 py-2 text-left text-[13px] hover:bg-ember/25 disabled:opacity-60"
    >
      <MonitorUp className="size-4 shrink-0 text-ember-2" />
      <span className="min-w-0 flex-1 truncate">Quer assistir algo?</span>
      <span className="shrink-0 font-semibold text-ember-2">Pedir pra transmitir</span>
    </button>
  );
}

/** Quem recebe o pedido de transmitir: cartão no canto. Topou: vai para a call e abre a janela de compartilhar tela. */
export function StreamInviteAlert() {
  const [inv, setInv] = useState<StreamInvite | null>(null);
  const v = useVoice();
  const router = useRouter();
  const joinVolume = v.prefs.joinVolume;
  // a função de entrar muda a cada render: fica numa ref para o ouvinte não ser refeito toda hora
  const voice = useRef(v);
  useEffect(() => {
    voice.current = v;
  });

  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent).detail as StreamInvite;
      setInv(d);
      chime("ping", joinVolume);
      try {
        if (document.hidden && "Notification" in window && Notification.permission === "granted") {
          const n = new Notification(`📺 ${d.by.display_name} quer ver sua tela`, { body: "Abra o app para responder.", tag: `tela-${d.by.id}` });
          n.onclick = () => {
            window.focus();
            n.close();
          };
        }
      } catch {
        /* sem notificações */
      }
    };
    // quem pediu: se a pessoa topou, entra junto na mesma call
    const onReply = (e: Event) => {
      const d = (e as CustomEvent).detail as { by: User; yes: boolean } & Partial<StreamInvite>;
      if (!d.yes) {
        toast(`${d.by.display_name} não pode transmitir agora.`);
        return;
      }
      toast(`📺 ${d.by.display_name} topou! Indo para a call ${d.channel_name ?? ""}.`);
      chime("join", joinVolume);
      if (d.channel_id && d.server_id) {
        router.push(`/app/s/${d.server_id}/${d.channel_id}`);
        if (voice.current.channelId !== d.channel_id) void voice.current.join(d.channel_id);
      }
    };
    window.addEventListener("cdg:tela-convite", on);
    window.addEventListener("cdg:tela-resposta", onReply);
    return () => {
      window.removeEventListener("cdg:tela-convite", on);
      window.removeEventListener("cdg:tela-resposta", onReply);
    };
  }, [joinVolume, router]);

  useEffect(() => {
    if (!inv) return;
    const t = window.setTimeout(() => setInv(null), 90_000);
    return () => window.clearTimeout(t);
  }, [inv]);

  if (!inv) return null;
  const u = inv.by;
  const answer = (yes: boolean) => {
    void api(`/game-invites/${encodeURIComponent(inv.id)}/reply`, { json: { yes } }).catch((e) => toast(errorText(e)));
    setInv(null);
    if (!yes) return;
    askToShareOn(inv.channel_id);
    router.push(`/app/s/${inv.server_id}/${inv.channel_id}`);
    if (v.channelId !== inv.channel_id) void v.join(inv.channel_id);
  };
  return (
    <div role="alert" className="slide-in fixed right-4 top-4 z-[66] w-[min(360px,calc(100vw-32px))] overflow-hidden rounded-[18px] bg-cocoa-0 shadow-[0_18px_50px_rgb(0_0_0/0.5)]">
      <div className="h-1.5 bg-gradient-to-r from-ember via-ember-2 to-ember" />
      <div className="flex gap-3 p-4">
        <Avatar name={u.display_name} avatar={u.avatar} accent={u.accent} size={44} />
        <div className="min-w-0 flex-1">
          <p className="label text-ember-2">📺 Pedido para transmitir</p>
          <p className="mt-1 text-[14.5px] leading-snug">
            <b>{u.display_name}</b> quer assistir sua tela na call <b>🔊 {inv.channel_name}</b>.
          </p>
          <div className="mt-3 flex gap-2">
            <button type="button" className="btn-ember inline-flex h-9 items-center gap-1.5 px-4 text-[13.5px]" onClick={() => answer(true)}>
              <MonitorUp className="size-4" /> Bora transmitir
            </button>
            <button type="button" className="btn-quiet h-9 px-3 text-[13.5px]" onClick={() => answer(false)}>
              Agora não
            </button>
          </div>
        </div>
        <button type="button" onClick={() => setInv(null)} aria-label="Fechar" className="self-start text-oat/40 hover:text-oat">
          <X className="size-4" />
        </button>
      </div>
    </div>
  );
}

/** Quem recebe o convite: cartão no canto, com "Bora!" e "Agora não". Quem convidou fica sabendo da resposta. */
export function GameInviteAlert() {
  const [inv, setInv] = useState<GameInvite | null>(null);
  const v = useVoice();
  const router = useRouter();
  const openDm = useOpenDm();
  const joinVolume = v.prefs.joinVolume;

  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent).detail as GameInvite;
      setInv(d);
      chime("ping", joinVolume);
      try {
        if (document.hidden && "Notification" in window && Notification.permission === "granted") {
          const n = new Notification(`🎮 ${d.by.display_name} quer jogar ${d.game} com você`, { body: "Abra o app para responder.", tag: `jogo-${d.by.id}` });
          n.onclick = () => {
            window.focus();
            n.close();
          };
        }
      } catch {
        /* sem notificações */
      }
    };
    const onReply = (e: Event) => {
      const d = (e as CustomEvent).detail as { by: User; game: string; yes: boolean };
      toast(d.yes ? `🎮 ${d.by.display_name} topou jogar ${d.game}!` : `${d.by.display_name} não pode jogar agora.`);
      if (d.yes) chime("join", joinVolume);
    };
    window.addEventListener("cdg:jogo-convite", on);
    window.addEventListener("cdg:jogo-resposta", onReply);
    return () => {
      window.removeEventListener("cdg:jogo-convite", on);
      window.removeEventListener("cdg:jogo-resposta", onReply);
    };
  }, [joinVolume]);

  // o convite vale 5 minutos no servidor; o cartão some antes
  useEffect(() => {
    if (!inv) return;
    const t = window.setTimeout(() => setInv(null), 90_000);
    return () => window.clearTimeout(t);
  }, [inv]);

  if (!inv) return null;
  const u = inv.by;
  const answer = (yes: boolean) => {
    void api(`/game-invites/${encodeURIComponent(inv.id)}/reply`, { json: { yes } }).catch((e) => toast(errorText(e)));
    setInv(null);
    if (!yes) return;
    if (inv.channel_id && inv.server_id) {
      router.push(`/app/s/${inv.server_id}/${inv.channel_id}`);
      if (v.channelId !== inv.channel_id) void v.join(inv.channel_id);
    } else void openDm(u.id);
  };
  return (
    <div role="alert" className="slide-in fixed right-4 top-4 z-[66] w-[min(360px,calc(100vw-32px))] overflow-hidden rounded-[18px] bg-cocoa-0 shadow-[0_18px_50px_rgb(0_0_0/0.5)]">
      <div className="h-1.5 bg-gradient-to-r from-moss via-[#5ee0d6] to-moss" />
      <div className="flex gap-3 p-4">
        <Avatar name={u.display_name} avatar={u.avatar} accent={u.accent} size={44} />
        <div className="min-w-0 flex-1">
          <p className="label text-moss">🎮 Chamaram pra jogar</p>
          <p className="mt-1 text-[14.5px] leading-snug">
            <b>{u.display_name}</b> quer jogar <b>{inv.game}</b> com você
            {inv.channel_name ? (
              <>
                {" "}
                e está na call <b>🔊 {inv.channel_name}</b>
              </>
            ) : null}
            .
          </p>
          <div className="mt-3 flex gap-2">
            <button type="button" className="btn-ember inline-flex h-9 items-center gap-1.5 px-4 text-[13.5px]" onClick={() => answer(true)}>
              <Gamepad2 className="size-4" /> {inv.channel_name ? "Bora! Entrar na call" : "Bora!"}
            </button>
            <button type="button" className="btn-quiet h-9 px-3 text-[13.5px]" onClick={() => answer(false)}>
              Agora não
            </button>
          </div>
        </div>
        <button type="button" onClick={() => setInv(null)} aria-label="Fechar" className="self-start text-oat/40 hover:text-oat">
          <X className="size-4" />
        </button>
      </div>
    </div>
  );
}
