"use client";

// Passar o controle: quem assiste à transmissão pede, quem transmite libera (o app de PC, Windows ou Linux, confirma numa
// janela dele) e aí os comandos de teclado, mouse e controle de quem assiste chegam no jogo de quem transmite.
// O site só leva e traz; as travas de verdade (só com o jogo na frente, sem teclas de sistema, Ctrl+Shift+F12,
// prazo de 30 min, jogos com anti-cheat de fora) ficam no app (desktop-tauri/src-tauri/src/controle.rs).
//
// Recados no canal de dados da call, tópico "controle", sempre só para a outra pessoa:
//   quem assiste → quem transmite: pedido | cancela | ev {ev} | devolve
//   quem transmite → quem assiste: liberado {jogo, pad} | negado {motivo} | fim {motivo}
import { useEffect, useRef, useState } from "react";
import { create } from "zustand";
import { RoomEvent, Track, type RemoteParticipant, type Room, type TrackPublication } from "livekit-client";
import { Gamepad2, Crosshair, Undo2, X } from "lucide-react";
import { nameInChannel } from "@/lib/store";
import { toast } from "@/lib/ui";
import { chime, useVoice } from "@/lib/voice";
import type { Peer } from "@/lib/use-call";
import { NEUTRAL_PAD, cancelApplies, grantStillValid, padState, pointInVideo, type ControlEvent } from "@/lib/controle";

interface Desk {
  controleIniciar?: (quem: string) => Promise<{ jogo: string; pad: boolean; atalho?: string }>;
  controleEvento?: (ev: ControlEvent) => Promise<boolean>;
  controleParar?: (motivo?: string) => Promise<void>;
  onControleParou?: (cb: (motivo: string) => void) => () => void;
}
const desk = (): Desk | undefined => (typeof window === "undefined" ? undefined : (window as unknown as { cdgDesktop?: Desk }).cdgDesktop);

interface Who {
  identity: string;
  name: string;
}

interface ControlState {
  /** quem transmite: pedidos esperando resposta */
  asks: Who[];
  /** quem transmite: com quem está o controle agora */
  giving: (Who & { game: string; key: string }) | null;
  /** quem assiste: o controle que está comigo */
  playing: (Who & { game: string; pad: boolean; paused?: boolean }) | null;
  /** quem assiste: de quem pedi */
  asking: string | null;
}

export const useControl = create<ControlState>(() => ({ asks: [], giving: null, playing: null, asking: null }));

const enc = new TextEncoder();
const dec = new TextDecoder();
let roomNow: Room | null = null;
// Cada coisa que invalida um pedido (cancelou, saiu, parou de transmitir, trocou de call) muda o número.
// Quem libera guarda o número de antes da confirmação do sistema e confere de novo depois dela.
let grantGen = 0;
const invalidateGrants = () => {
  grantGen++;
};
// de quem é a confirmação aberta agora: só o cancelamento ou a saída dessa pessoa a invalidam
let pendingFor: string | null = null;

function send(to: string, msg: Record<string, unknown>, reliable = true) {
  if (!roomNow) return;
  void roomNow.localParticipant.publishData(enc.encode(JSON.stringify(msg)), { reliable, topic: "controle", destinationIdentities: [to] }).catch(() => {});
}

const errText = (e: unknown) => (typeof e === "string" ? e : e instanceof Error ? e.message : "Não deu certo.");

const MOTIVOS: Record<string, string> = {
  atalho: "retomou o controle",
  prazo: "pegou o controle de volta (acabaram os 30 minutos)",
  "jogo-fechou": "fechou o jogo",
  parou: "pegou o controle de volta",
  saiu: "pegou o controle de volta",
  devolveu: "recebeu o controle de volta",
};

/* ------------------------------------------------------------------ dos dois lados: ouve o canal */

/** Fica montado no app inteiro: responde pedidos (quem transmite) e recebe respostas (quem assiste). */
export function ControleHost() {
  const v = useVoice();
  const room = v.call.room;
  const giving = useControl((s) => s.giving);
  const asks = useControl((s) => s.asks);
  const joinVolume = v.prefs.joinVolume;

  useEffect(() => {
    roomNow = room;
    if (!room) return;
    let lastOk = true;
    const nameOf = (p: RemoteParticipant) => nameInChannel(room.name.replace(/^cdg-/, ""), p.identity, p.name || "Alguém");
    const onData = (data: Uint8Array, p?: RemoteParticipant, _k?: unknown, topic?: string) => {
      if (topic !== "controle" || !p) return;
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(dec.decode(data));
      } catch {
        return;
      }
      const s = useControl.getState();
      switch (msg.type) {
        /* ---- chegou em quem transmite ---- */
        case "pedido": {
          const d = desk();
          if (!room.localParticipant.isScreenShareEnabled) return send(p.identity, { type: "negado", motivo: "A transmissão já acabou." });
          if (!d) return send(p.identity, { type: "negado", motivo: "Quem transmite está no navegador. Passar o controle só funciona transmitindo pelo app de PC (Windows ou Linux)." });
          if (!d.controleIniciar) return send(p.identity, { type: "negado", motivo: "O app de quem transmite está desatualizado: precisa atualizar (2.1.0 ou mais novo) e reabrir." });
          if (s.giving) return send(p.identity, { type: "negado", motivo: `O controle já está com ${s.giving.name}.` });
          if (s.asks.some((a) => a.identity === p.identity)) return;
          useControl.setState({ asks: [...s.asks, { identity: p.identity, name: nameOf(p) }].slice(-4) });
          chime("ping", joinVolume);
          return;
        }
        case "cancela":
          // quem não pediu nem está jogando não cancela nada (nem o pedido dos outros)
          if (!cancelApplies(p.identity, s.asks.map((a) => a.identity), s.giving?.identity ?? null)) return;
          if (pendingFor === p.identity) invalidateGrants();
          // desistiu bem na hora em que foi liberado: o controle volta
          if (s.giving?.identity === p.identity) void desk()?.controleParar?.("saiu").catch(() => {});
          useControl.setState({ asks: s.asks.filter((a) => a.identity !== p.identity) });
          return;
        case "ev":
          // só quem recebeu o controle manda comando; o app ainda confere tudo de novo
          if (s.giving?.identity !== p.identity || !msg.ev || typeof msg.ev !== "object") return;
          desk()
            ?.controleEvento?.(msg.ev as ControlEvent)
            .then((ok) => {
              // o jogo saiu da frente (ou voltou): quem joga fica sabendo por que nada acontece
              if (ok !== lastOk) send(p.identity, { type: "pausa", on: !ok });
              lastOk = ok;
            })
            .catch((e) => {
              if (errText(e) === "sem-controle") stopGiving();
            });
          return;
        case "devolve":
          if (s.giving?.identity === p.identity) void desk()?.controleParar?.("devolveu").catch(() => {});
          return;
        /* ---- chegou em quem assiste ---- */
        case "liberado":
          if (s.asking !== p.identity) return;
          useControl.setState({
            asking: null,
            playing: { identity: p.identity, name: nameOf(p), game: String(msg.jogo || "o jogo").slice(0, 80), pad: msg.pad === true },
          });
          chime("join", joinVolume);
          return;
        case "negado":
          if (s.asking !== p.identity) return;
          useControl.setState({ asking: null });
          toast(String(msg.motivo || `${nameOf(p)} não liberou o controle agora.`).slice(0, 160));
          return;
        case "pausa":
          if (s.playing?.identity === p.identity) useControl.setState({ playing: { ...s.playing, paused: msg.on === true } });
          return;
        case "fim":
          if (s.playing?.identity !== p.identity) return;
          useControl.setState({ playing: null });
          toast(`🎮 ${nameOf(p)} ${MOTIVOS[String(msg.motivo)] ?? "pegou o controle de volta"}.`);
          return;
      }
    };
    // quem estava jogando saiu da call, ou quem transmitia saiu
    const onLeft = (p: RemoteParticipant) => {
      const s = useControl.getState();
      if (pendingFor === p.identity) invalidateGrants();
      if (s.giving?.identity === p.identity) void desk()?.controleParar?.("saiu").catch(() => {});
      useControl.setState({
        asks: s.asks.filter((a) => a.identity !== p.identity),
        playing: s.playing?.identity === p.identity ? null : s.playing,
        asking: s.asking === p.identity ? null : s.asking,
      });
    };
    // parou de transmitir: o controle volta na hora
    const onUnpub = (pub: TrackPublication) => {
      if (pub.source !== Track.Source.ScreenShare) return;
      invalidateGrants();
      if (useControl.getState().giving) void desk()?.controleParar?.("parou").catch(() => {});
      useControl.setState({ asks: [] });
    };
    room.on(RoomEvent.DataReceived, onData);
    room.on(RoomEvent.ParticipantDisconnected, onLeft);
    room.on(RoomEvent.LocalTrackUnpublished, onUnpub);
    return () => {
      room.off(RoomEvent.DataReceived, onData);
      room.off(RoomEvent.ParticipantDisconnected, onLeft);
      room.off(RoomEvent.LocalTrackUnpublished, onUnpub);
      // saiu da call: ninguém fica com o controle
      invalidateGrants();
      if (useControl.getState().giving) void desk()?.controleParar?.("saiu").catch(() => {});
      useControl.setState({ asks: [], playing: null, asking: null });
      if (roomNow === room) roomNow = null;
    };
  }, [room, joinVolume]);

  // o app avisa quando o controle voltou (atalho, prazo, jogo fechado, devolvido): quem jogava fica sabendo
  useEffect(() => desk()?.onControleParou?.((motivo) => stopGiving(motivo)), []);

  return (
    <>
      {asks[0] && !giving && <AskCard who={asks[0]} />}
      {giving && <GivingBar />}
    </>
  );
}

function stopGiving(motivo = "parou") {
  const g = useControl.getState().giving;
  if (!g) return;
  send(g.identity, { type: "fim", motivo });
  useControl.setState({ giving: null });
}

/** Quem transmite: "Fulano pediu o controle". */
function AskCard({ who }: { who: Who }) {
  const [busy, setBusy] = useState(false);
  const drop = () => useControl.setState((s) => ({ asks: s.asks.filter((a) => a.identity !== who.identity) }));
  const answer = async (yes: boolean) => {
    if (!yes) {
      send(who.identity, { type: "negado", motivo: "Não liberou o controle agora." });
      drop();
      return;
    }
    const d = desk();
    if (!d?.controleIniciar) return;
    setBusy(true);
    const gen = ++grantGen;
    const roomAt = roomNow;
    pendingFor = who.identity;
    try {
      // o app mostra a confirmação do sistema (Windows ou Linux); só segue se a pessoa apertar "Sim" lá
      const r = await d.controleIniciar(who.name);
      // a confirmação pode demorar: confere se o pedido ainda vale (mesma call, ainda transmitindo, a pessoa ainda lá e pedindo)
      const valid = grantStillValid({
        gen,
        genNow: grantGen,
        sameRoom: !!roomAt && roomNow === roomAt,
        sharing: !!roomAt?.localParticipant.isScreenShareEnabled,
        present: !!roomAt?.remoteParticipants.has(who.identity),
        stillAsked: useControl.getState().asks.some((a) => a.identity === who.identity),
      });
      if (!valid) {
        void d.controleParar?.("parou").catch(() => {});
        send(who.identity, { type: "negado", motivo: "O pedido não vale mais." });
        drop();
        return;
      }
      useControl.setState((s) => ({ giving: { ...who, game: r.jogo, key: r.atalho || "Ctrl+Shift+F12" }, asks: s.asks.filter((a) => a.identity !== who.identity) }));
      send(who.identity, { type: "liberado", jogo: r.jogo, pad: r.pad });
      for (const other of useControl.getState().asks) send(other.identity, { type: "negado", motivo: `O controle ficou com ${who.name}.` });
      useControl.setState({ asks: [] });
    } catch (e) {
      const m = errText(e);
      if (m !== "recusado") toast(m);
      send(who.identity, { type: "negado", motivo: m === "recusado" ? "Não liberou o controle agora." : m });
      drop();
    } finally {
      if (pendingFor === who.identity) pendingFor = null;
      setBusy(false);
    }
  };
  return (
    <div role="alert" className="slide-in fixed right-4 top-4 z-[66] w-[min(360px,calc(100vw-32px))] overflow-hidden rounded-[18px] bg-cocoa-0 shadow-[0_18px_50px_rgb(0_0_0/0.5)]">
      <div className="h-1.5 bg-gradient-to-r from-moss via-ember-2 to-moss" />
      <div className="flex gap-3 p-4">
        <Gamepad2 className="size-9 shrink-0 text-moss" />
        <div className="min-w-0 flex-1">
          <p className="label text-moss">🎮 Pedido do controle</p>
          <p className="mt-1 text-[14.5px] leading-snug">
            <b>{who.name}</b> quer jogar no seu PC pela transmissão.
          </p>
          <p className="mt-1 text-[12.5px] leading-snug text-oat/55">Só o jogo aberto, só com ele na frente. Um atalho de teclado retoma a qualquer hora (a janela do app diz qual).</p>
          <div className="mt-3 flex gap-2">
            <button type="button" disabled={busy} className="btn-ember inline-flex h-9 items-center gap-1.5 px-4 text-[13.5px] disabled:opacity-60" onClick={() => void answer(true)}>
              <Gamepad2 className="size-4" /> {busy ? "Confirme na janela do app…" : "Liberar"}
            </button>
            <button type="button" disabled={busy} className="btn-quiet h-9 px-3 text-[13.5px]" onClick={() => void answer(false)}>
              Agora não
            </button>
          </div>
        </div>
        <button type="button" onClick={() => void answer(false)} aria-label="Fechar" className="self-start text-oat/40 hover:text-oat">
          <X className="size-4" />
        </button>
      </div>
    </div>
  );
}

/** Quem transmite: faixa lembrando que alguém está jogando, com o botão de retomar. */
function GivingBar() {
  const g = useControl((s) => s.giving);
  if (!g) return null;
  return (
    <div role="status" className="fixed left-1/2 top-3 z-[66] flex -translate-x-1/2 items-center gap-3 rounded-full bg-cocoa-0/95 py-1.5 pl-4 pr-1.5 text-[13px] shadow-[0_10px_30px_rgb(0_0_0/0.45)]">
      <Gamepad2 className="size-4 shrink-0 text-moss" />
      <span className="truncate">
        <b>{g.name}</b> está jogando {g.game} · <span className="text-oat/55">{g.key} retoma</span>
      </span>
      <button type="button" className="press rounded-full bg-ember/20 px-3 py-1 font-semibold text-ember-2 hover:bg-ember/30" onClick={() => void desk()?.controleParar?.("parou").catch(() => {})}>
        Retomar
      </button>
    </div>
  );
}

/* ------------------------------------------------------------------ quem assiste */

/** Por cima da tela de outra pessoa: o botão de pedir e, com o controle na mão, a área que captura os comandos. */
export function ControleOverlay({ peer }: { peer: Peer }) {
  const playing = useControl((s) => s.playing);
  const asking = useControl((s) => s.asking);
  if (peer.isLocal) return null;
  if (playing?.identity === peer.identity) return <PlayLayer />;
  if (playing) return null;
  const mine = asking === peer.identity;
  return (
    <div className="absolute left-3 top-3 z-10 flex items-center gap-1.5">
      <button
        type="button"
        disabled={!!asking}
        onClick={() => {
          useControl.setState({ asking: peer.identity });
          send(peer.identity, { type: "pedido" });
          // sem resposta em 1 minuto: desiste
          window.setTimeout(() => {
            if (useControl.getState().asking === peer.identity) {
              useControl.setState({ asking: null });
              send(peer.identity, { type: "cancela" });
              toast(`${peer.name} não respondeu ao pedido do controle.`);
            }
          }, 60_000);
        }}
        className="press flex items-center gap-1.5 rounded-full bg-cocoa-0/80 px-3 py-1.5 text-[12px] font-semibold text-oat hover:bg-cocoa-0 disabled:opacity-70"
        title="Pedir para jogar no PC de quem transmite"
      >
        <Gamepad2 className="size-3.5" /> {mine ? "Esperando liberar…" : "Pedir o controle"}
      </button>
      {mine && (
        <button
          type="button"
          onClick={() => {
            useControl.setState({ asking: null });
            send(peer.identity, { type: "cancela" });
          }}
          className="press rounded-full bg-cocoa-0/80 px-2.5 py-1.5 text-[12px] text-oat/70 hover:text-oat"
        >
          Cancelar
        </button>
      )}
    </div>
  );
}

function PlayLayer() {
  const playing = useControl((s) => s.playing)!;
  const layer = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(false);
  const [aim, setAim] = useState(false);
  const [padSeen, setPadSeen] = useState(false);
  const to = playing.identity;

  // teclado, mouse e rodinha: só valem com a área do vídeo selecionada (clicou nela)
  useEffect(() => {
    const el = layer.current;
    if (!el) return;
    const ev = (e: ControlEvent, reliable = true) => send(to, { type: "ev", ev: e }, reliable);
    let abs: { x: number; y: number } | null = null;
    let rel = { dx: 0, dy: 0 };
    let frame = 0;
    const flush = () => {
      frame = 0;
      if (abs) ev({ t: "m", ...abs }, false);
      if (rel.dx || rel.dy) ev({ t: "r", dx: Math.round(rel.dx), dy: Math.round(rel.dy) }, false);
      abs = null;
      rel = { dx: 0, dy: 0 };
    };
    const later = () => {
      if (!frame) frame = requestAnimationFrame(flush);
    };
    const video = () => el.parentElement?.querySelector("video");
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat || !e.code) return;
      ev({ t: "k", c: e.code, d: e.type === "keydown" });
    };
    const onMove = (e: PointerEvent) => {
      if (document.pointerLockElement === el) {
        rel.dx += e.movementX;
        rel.dy += e.movementY;
      } else {
        const v = video();
        if (v) abs = pointInVideo(v, e.clientX, e.clientY);
      }
      later();
    };
    const onDown = (e: PointerEvent) => {
      e.preventDefault();
      el.focus();
      el.setPointerCapture(e.pointerId);
      ev({ t: "b", b: e.button, d: true });
    };
    const onUp = (e: PointerEvent) => ev({ t: "b", b: e.button, d: false });
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (e.deltaY) ev({ t: "w", dy: e.deltaY < 0 ? 1 : -1 });
    };
    const noMenu = (e: Event) => e.preventDefault();
    const onFocus = () => {
      document.documentElement.dataset.cdgControle = "1";
      setActive(true);
    };
    const onBlur = () => {
      delete document.documentElement.dataset.cdgControle;
      setActive(false);
      ev({ t: "solta" });
    };
    const onLock = () => setAim(document.pointerLockElement === el);
    el.addEventListener("keydown", onKey);
    el.addEventListener("keyup", onKey);
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerdown", onDown);
    el.addEventListener("pointerup", onUp);
    el.addEventListener("wheel", onWheel, { passive: false });
    el.addEventListener("contextmenu", noMenu);
    el.addEventListener("focus", onFocus);
    el.addEventListener("blur", onBlur);
    document.addEventListener("pointerlockchange", onLock);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      el.removeEventListener("keydown", onKey);
      el.removeEventListener("keyup", onKey);
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("pointerup", onUp);
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("contextmenu", noMenu);
      el.removeEventListener("focus", onFocus);
      el.removeEventListener("blur", onBlur);
      document.removeEventListener("pointerlockchange", onLock);
      delete document.documentElement.dataset.cdgControle;
      if (document.pointerLockElement === el) document.exitPointerLock();
      ev({ t: "solta" });
    };
  }, [to]);

  // controle (gamepad): lido a cada quadro; manda quando muda e repete de vez em quando (o envio rápido pode perder um)
  useEffect(() => {
    if (typeof navigator === "undefined" || !navigator.getGamepads) return;
    let frame = 0;
    let last = "";
    let lastAt = 0;
    let seen = false;
    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      const g = Array.from(navigator.getGamepads()).find((x): x is Gamepad => !!x && x.connected);
      if (!g) return;
      if (!seen) {
        seen = true;
        setPadSeen(true);
      }
      if (!playing.pad) return;
      const st = padState(g);
      const key = JSON.stringify(st);
      if (key !== last || now - lastAt > 300) {
        send(to, { type: "ev", ev: st }, key === last ? false : true);
        last = key;
        lastAt = now;
      }
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      if (playing.pad && last) send(to, { type: "ev", ev: NEUTRAL_PAD });
    };
  }, [to, playing.pad]);

  return (
    <>
      <div
        ref={layer}
        tabIndex={0}
        aria-label={`Área do jogo de ${playing.name}: clique para jogar`}
        className={`absolute inset-x-0 bottom-10 top-0 z-[5] outline-none ${active ? "cursor-crosshair shadow-[inset_0_0_0_2px_var(--color-moss)]" : "cursor-pointer"}`}
      >
        {!active && (
          <div className="pointer-events-none absolute inset-0 grid place-items-center">
            <span className="rounded-full bg-cocoa-0/85 px-4 py-2 text-[13.5px] font-semibold text-oat">🎮 Clique no vídeo para jogar</span>
          </div>
        )}
      </div>
      <div className="absolute left-3 top-3 z-10 flex max-w-[calc(100%-140px)] flex-wrap items-center gap-1.5">
        <span className="truncate rounded-full bg-moss/90 px-3 py-1.5 text-[12px] font-semibold text-cocoa-0">
          🎮 {playing.game} no PC de {playing.name}
        </span>
        <button
          type="button"
          onClick={() => {
            const el = layer.current;
            if (!el) return;
            if (document.pointerLockElement === el) document.exitPointerLock();
            else {
              el.focus();
              void Promise.resolve(el.requestPointerLock()).catch(() => {});
            }
          }}
          className={`press flex items-center gap-1 rounded-full px-3 py-1.5 text-[12px] font-semibold ${aim ? "bg-oat text-cocoa-0" : "bg-cocoa-0/80 text-oat hover:bg-cocoa-0"}`}
          title="Modo mira: o mouse fica preso e mexe a câmera do jogo (Esc solta)"
        >
          <Crosshair className="size-3.5" /> Mira
        </button>
        <button
          type="button"
          onClick={() => {
            send(to, { type: "devolve" });
            useControl.setState({ playing: null });
          }}
          className="press flex items-center gap-1 rounded-full bg-cocoa-0/80 px-3 py-1.5 text-[12px] font-semibold text-oat hover:bg-cocoa-0"
        >
          <Undo2 className="size-3.5" /> Devolver
        </button>
        {playing.paused && (
          <span className="rounded-full bg-ember/90 px-3 py-1.5 text-[12px] font-semibold text-cocoa-0">⏸ O jogo saiu da frente no PC de {playing.name}</span>
        )}
        {padSeen && !playing.pad && (
          <span className="rounded-full bg-cocoa-0/80 px-3 py-1.5 text-[12px] text-oat/70" title="No Windows, quem transmite precisa instalar o driver ViGEmBus para o controle funcionar">
            Controle não chega neste PC: use teclado e mouse
          </span>
        )}
      </div>
    </>
  );
}
