"use client";

import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { RoomEvent, Track, type RemoteParticipant } from "livekit-client";
import { useIsSpeaking } from "./falando";
import { api, upload } from "./api";
import { gateway, loadQueue, nameInChannel, setQueue, useNameInChannel, useStore } from "./store";
import { OWN_AUDIO_OFF, RESOLUTIONS, useCall, type Call, type PeerMeta, type ResolutionId } from "./use-call";
import { useYouTubeSync } from "./use-youtube-sync";
import { CLIP_DROPPED, clipAccepted, clipConsentKey, type ClipPass } from "./clipe-acordo";
import { useClipper } from "./clipper";
import { useLaughDetector } from "./laugh";
import { ask, toast } from "./ui";
import { applyBoardMsg, leadsBoard, type BoardMsg, type Stroke } from "./board";
import { readTeams, splitTeams, type TeamMember, type Teams } from "./times";
import type { Attachment, NowPlaying, QueueItem, Sound } from "./types";
import { TrackAudio } from "@/components/room/media";
import { useMutedTalk } from "./muted-talk";
import { whispering } from "./whisper-core";

/* ------------------------------------------------------------------ */
/* preferências de voz (ficam no navegador)                            */
/* ------------------------------------------------------------------ */

export interface VoicePrefs {
  ptt: boolean;
  pttKey: string; // KeyboardEvent.code
  noiseSuppression: boolean;
  /** soundboard e efeitos */
  sfxVolume: number;
  /** sons de entrada/saída da call (separado dos efeitos) */
  joinVolume: number;
  joinSounds: boolean;
  startMuted: boolean;
  /** guarda os últimos ~40 s da call (tela ou só áudio) para clipar */
  clipBuffer: boolean;
  /** aceito entrar nos clipes (voz e tela), inclusive o de risada. É da conta: me.laugh_ok, mude com setLaughOk */
  laughOk: boolean;
  /** avisa "você está mutado" quando você fala com o microfone desligado */
  mutedHint: boolean;
  /** deixa o canal de ausentes de lado só para você (o servidor continua movendo os outros) */
  stayWhenAway: boolean;
  /** toca o tema musical de quem tiver, ao abrir o perfil da pessoa */
  profileSongs: boolean;
}

const DEFAULT_PREFS: VoicePrefs = {
  ptt: false,
  pttKey: "KeyV",
  noiseSuppression: true,
  sfxVolume: 0.7,
  joinVolume: 0.7,
  joinSounds: true,
  startMuted: false,
  clipBuffer: true,
  laughOk: false,
  mutedHint: true,
  stayWhenAway: false,
  profileSongs: true,
};

function loadPrefs(): VoicePrefs {
  try {
    const saved = JSON.parse(localStorage.getItem("cdg:voice") || "{}");
    // antes era um volume só para tudo: quem já tinha ajustado continua com o mesmo valor nos dois
    if (saved.joinVolume === undefined && typeof saved.sfxVolume === "number") saved.joinVolume = saved.sfxVolume;
    return { ...DEFAULT_PREFS, ...saved };
  } catch {
    return DEFAULT_PREFS;
  }
}

/** Volumes e mudos por pessoa que ficaram salvos (objeto vazio se não houver ou estiver estragado). */
function readStored<T>(key: "cdg:vol" | "cdg:mudos"): Record<string, T> {
  if (typeof window === "undefined") return {};
  try {
    const v = JSON.parse(localStorage.getItem(key) || "{}");
    return v && typeof v === "object" && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
}

/* ------------------------------------------------------------------ */
/* sinos de entrada/saída, sintetizados (sem arquivo)                  */
/* ------------------------------------------------------------------ */

let audioCtx: AudioContext | null = null;
export function chime(kind: "join" | "leave" | "self" | "ping", volume = 0.5) {
  try {
    audioCtx ??= new AudioContext();
    const ctx = audioCtx;
    const notes = { join: [523.25, 783.99], leave: [659.25, 440], self: [440, 554.37, 659.25], ping: [880] }[kind];
    notes.forEach((f, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = "sine";
      o.frequency.value = f;
      const t = ctx.currentTime + i * 0.09;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.16 * volume, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
      o.connect(g).connect(ctx.destination);
      o.start(t);
      o.stop(t + 0.5);
    });
  } catch {
    /* sem áudio */
  }
}

function playUrl(url: string, volume: number) {
  const a = new Audio(url);
  a.volume = Math.max(0, Math.min(1, volume));
  void a.play().catch(() => {});
  // som de soundboard tem teto de 8 s, para ninguém tocar um álbum inteiro
  window.setTimeout(() => a.pause(), 8000);
}

/* ------------------------------------------------------------------ */
/* atividades                                                          */
/* ------------------------------------------------------------------ */

export type { Stroke } from "./board";

export interface Spin {
  id: string;
  options: string[];
  winner: number;
  by: string;
  at: number;
}

export interface FloatingReaction {
  id: number;
  emoji: string;
  name: string;
  x: number;
}

const NO_QUEUE: QueueItem[] = [];
const enc = new TextEncoder();
const dec = new TextDecoder();

/* ------------------------------------------------------------------ */
/* contexto                                                            */
/* ------------------------------------------------------------------ */

interface VoiceCtx {
  call: Call;
  yt: ReturnType<typeof useYouTubeSync>;
  channelId: string | null;
  joining: string | null;
  deaf: boolean;
  prefs: VoicePrefs;
  pttDown: boolean;
  voiceVol: Record<string, number>;
  screenVol: Record<string, number>;
  /** silenciados só para mim */
  localMute: Record<string, boolean>;
  setLocalMute: (id: string, v: boolean) => void;
  /** um admin te mutou / tirou seu som para todos */
  serverMute: boolean;
  /** tela e câmera bloqueadas aqui (limite de uso ou restrição) */
  noShare: boolean;
  serverDeaf: boolean;
  strokes: Stroke[];
  spin: Spin | null;
  /** último sorteio de times da call */
  teams: Teams | null;
  reactions: FloatingReaction[];
  join: (channelId: string) => Promise<void>;
  leave: () => Promise<void>;
  setDeaf: (v: boolean) => void;
  setPrefs: (p: Partial<VoicePrefs>) => void;
  setVoiceVol: (id: string, v: number) => void;
  setScreenVol: (id: string, v: number) => void;
  playSound: (s: Sound) => void;
  react: (emoji: string) => void;
  addStroke: (s: Stroke) => void;
  /** apaga esses traços (os seus; quem lidera a call apaga de qualquer um) */
  eraseStrokes: (ids: string[]) => void;
  /** borracha: apaga só o que fica debaixo do caminho (x0,y0,x1,y1) */
  rubBoard: (path: number[], r: number) => void;
  /** "mine" tira só os seus traços; "all" (só quem lidera) limpa a lousa toda */
  clearBoard: (scope: "mine" | "all") => void;
  /** você lidera esta call: dono, admin ou cargo com "Moderar call" */
  boardLeader: boolean;
  /** seu id, para a lousa saber o que é seu */
  myId: string;
  startSpin: (options: string[]) => void;
  /** sorteia essas pessoas em n times e mostra para a call toda */
  startTeams: (people: TeamMember[], n: number) => void;
  /** "já volto": mostra um relógio no seu card; some quando você fala */
  away: boolean;
  setAway: (v: boolean) => void;
  /** "só escutando": mostra um fone no seu quadro; sai sozinho quando você liga o microfone */
  listen: boolean;
  setListen: (v: boolean) => void;
  /** fila de vídeos do canal da call */
  queue: QueueItem[];
  playQueued: (item: QueueItem) => Promise<boolean>;
  /** pode pausar/pular a música dos outros e tirar qualquer uma da fila */
  isDj: boolean;
  /** clipar momento */
  clip: {
    available: boolean;
    supported: boolean;
    busy: boolean;
    save: (label?: string) => Promise<void>;
    /** "audio" quando não tem tela nenhuma: o clipe sai só com as vozes */
    kind: "video" | "audio";
    /** sua tela gravando só para clipes (sem transmitir) */
    ownScreen: boolean;
    toggleOwnScreen: () => Promise<void>;
  };
}

/** Servidor da sala do LiveKit ("cdg-<id do canal>"); conversa privada não tem. */
function serverOfRoom(roomName: string) {
  const cid = roomName.replace(/^cdg-/, "");
  return Object.values(useStore.getState().servers).find((x) => x.channels.some((c) => c.id === cid));
}

const Ctx = createContext<VoiceCtx | null>(null);

export function useVoice() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useVoice fora do VoiceProvider");
  return v;
}

/** Nada tocando: sem vídeo, ou o último chegou ao fim. Pausado no meio de propósito não conta.
 *  (No fim, só o player de quem comandava fica "terminado"; os outros ficam "pausado" no último segundo.) */
export function musicIdle(s: { playing: boolean; time: number } | null, p: { getPlayerState(): number; getDuration(): number } | null): boolean {
  if (!s) return true;
  if (s.playing) return false;
  if (p?.getPlayerState() === 0) return true;
  const d = p?.getDuration() ?? 0;
  return d > 0 && s.time >= d - 1.5;
}

export function VoiceProvider({ children }: { children: React.ReactNode }) {
  const call = useCall();
  // fim do vídeo: se tiver fila, o próximo entra sozinho (a função de verdade é definida mais abaixo)
  const endedRef = useRef<() => boolean | Promise<boolean>>(() => false);
  const onEnded = useCallback(() => endedRef.current(), []);
  const me = useStore((s) => s.me);
  const [channelId, setChannelId] = useState<string | null>(null);
  // DJ: pausa e pula a música dos outros (admin, dono, cargo com DJ; numa conversa direta, todo mundo)
  const isDj = useStore((s) => {
    if (!channelId) return false;
    const srv = Object.values(s.servers).find((x) => x.channels.some((c) => c.id === channelId));
    return !srv || !!srv.my_perms?.includes("dj");
  });
  // seu nome nesta call: o apelido do servidor, se tiver
  const myName = useNameInChannel(channelId, me?.id, "Você");
  const yt = useYouTubeSync(call.room, call.flash, onEnded, isDj);
  const [joining, setJoining] = useState<string | null>(null);
  const [deaf, setDeafState] = useState(false);
  // o VoiceProvider só monta no navegador, já logado: dá para ler o que ficou salvo direto no estado inicial
  const [saved, setPrefsState] = useState<VoicePrefs>(() => (typeof window === "undefined" ? DEFAULT_PREFS : loadPrefs()));
  // o aceite dos clipes é da conta: o que este aparelho tinha guardado de antes não vale
  const laughOk = me?.laugh_ok === true;
  const prefs = useMemo(() => ({ ...saved, laughOk }), [saved, laughOk]);
  const [pttDown, setPttDown] = useState(false);
  const [voiceVol, setVV] = useState<Record<string, number>>(() => readStored("cdg:vol"));
  const [screenVol, setSV] = useState<Record<string, number>>({});
  const [localMute, setLM] = useState<Record<string, boolean>>(() => readStored("cdg:mudos"));
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [spin, setSpin] = useState<Spin | null>(null);
  const [teams, setTeams] = useState<Teams | null>(null);
  const [reactions, setReactions] = useState<FloatingReaction[]>([]);
  const prefsRef = useRef(prefs);
  const deafRef = useRef(deaf);
  const strokesRef = useRef(strokes);
  const channelRef = useRef(channelId);
  // as funções que rodam fora do render (canal de dados, atalhos) leem o valor mais novo por aqui
  useLayoutEffect(() => {
    prefsRef.current = prefs;
    deafRef.current = deaf;
    strokesRef.current = strokes;
    channelRef.current = channelId;
  });

  const setPrefs = useCallback((p: Partial<VoicePrefs>) => {
    setPrefsState((cur) => {
      const next = { ...cur, ...p };
      try {
        localStorage.setItem("cdg:voice", JSON.stringify(next));
      } catch {
        /* sem armazenamento */
      }
      return next;
    });
  }, []);

  const setVoiceVol = useCallback((id: string, v: number) => {
    setVV((m) => {
      const next = { ...m, [id]: v };
      try {
        localStorage.setItem("cdg:vol", JSON.stringify(next));
      } catch {
        /* sem armazenamento */
      }
      return next;
    });
  }, []);
  const setScreenVol = useCallback((id: string, v: number) => setSV((m) => ({ ...m, [id]: v })), []);
  const setLocalMute = useCallback((id: string, v: boolean) => {
    setLM((m) => {
      const next = { ...m };
      if (v) next[id] = true;
      else delete next[id];
      try {
        localStorage.setItem("cdg:mudos", JSON.stringify(next));
      } catch {
        /* sem armazenamento */
      }
      return next;
    });
  }, []);

  /* ---------------- estado de voz para o servidor (quem está em cada canal) ---------------- */
  const local = call.peers.find((p) => p.isLocal);
  // "já volto": vale só na call em que foi marcado (trocou de call ou saiu, não vai junto)
  const [awayIn, setAwayIn] = useState<string | null>(null);
  const away = !!channelId && awayIn === channelId;
  const setAway = useCallback((v: boolean) => setAwayIn(v ? channelRef.current : null), []);
  // voltou a falar (com o microfone aberto): já voltou
  const talking = useIsSpeaking(local?.identity) && !!local?.micOn;
  const [wasTalking, setWasTalking] = useState(talking);
  if (talking !== wasTalking) {
    setWasTalking(talking);
    if (talking && awayIn !== null) setAwayIn(null);
  }
  const [listenIn, setListenIn] = useState<string | null>(null);
  const listen = !!channelId && listenIn === channelId;
  const micNow = !!local?.micOn;
  const [wasMic, setWasMic] = useState(micNow);
  if (micNow !== wasMic) {
    setWasMic(micNow);
    if (micNow && listenIn !== null) setListenIn(null);
  }
  const setListen = useCallback((v: boolean) => setListenIn(v ? channelRef.current : null), []);
  const report = useCallback(() => {
    if (!channelId) return;
    gateway.send({
      op: "voice",
      channel_id: channelId,
      mic: !!local?.micOn || (prefsRef.current.ptt && !deafRef.current),
      deaf,
      video: !!local?.camera,
      stream: !!local?.screen,
      laugh: prefs.laughOk,
      away,
      listen,
    });
  }, [channelId, local?.micOn, local?.camera, local?.screen, deaf, prefs.laughOk, away, listen]);
  useEffect(() => {
    if (call.status === "connected") report();
  }, [report, call.status]);
  useEffect(() => gateway.onHello(report), [report]);

  /* ---------------- entrar / sair ---------------- */
  const leave = useCallback(async () => {
    if (channelId) chime("leave", prefsRef.current.joinVolume);
    await call.leave();
    gateway.send({ op: "voice", channel_id: null });
    setChannelId(null);
    setStrokes([]);
    setSpin(null);
    setTeams(null);
  }, [call, channelId]);

  const join = useCallback(
    // silent: entra calado e sem câmera (ida automática para o canal de ausentes nunca liga o mic de ninguém)
    async (cid: string, opts?: { silent?: boolean }) => {
      if (channelId === cid || joining) return;
      // o WebKit de algumas distribuições Linux vem sem WebRTC: a call não conectaria; oferece o navegador
      if (typeof RTCPeerConnection === "undefined") {
        const go = await ask({
          title: "Call não funciona neste app",
          text: "O motor de páginas deste computador veio sem suporte a chamadas de voz e vídeo. O chat continua funcionando aqui; para a call, abra o Call dos Games no navegador.",
          ok: "Abrir no navegador",
        });
        if (go) {
          const u = new URL(location.href);
          u.searchParams.set("navegador", "1");
          window.open(u.toString(), "_blank", "noopener");
        }
        return;
      }
      if (channelId) {
        await call.leave();
        setStrokes([]);
        setSpin(null);
        setTeams(null);
      }
      setJoining(cid);
      const p = prefsRef.current;
      const ok = await call.join(() => api<{ token: string; url: string; quality?: { max_resolution?: string } }>("/voice/token", { json: { channel_id: cid } }), {
        mic: !opts?.silent && !p.ptt && !p.startMuted,
        camera: false,
        quiet: true,
        noiseSuppression: p.noiseSuppression,
        onPeerJoin: (_name: string, meta: PeerMeta) => {
          if (deafRef.current) return;
          if (prefsRef.current.joinSounds && meta.join_sound) playUrl(meta.join_sound, prefsRef.current.joinVolume);
          else chime("join", prefsRef.current.joinVolume);
        },
        onPeerLeave: () => !deafRef.current && chime("leave", prefsRef.current.joinVolume),
      });
      setJoining(null);
      if (!ok) return;
      setChannelId(cid);
      // seu próprio som de entrada, para você saber que entrou
      const mine = useStore.getState().me?.join_sound;
      if (p.joinSounds && mine) playUrl(mine, p.joinVolume);
      else chime("self", p.joinVolume);
    },
    [call, channelId, joining],
  );

  // a call caiu de vez (erro ou desconectou): limpa o canal na hora em que cai
  const onDrop = call.onDrop;
  useEffect(
    () =>
      onDrop((status, reason) => {
        if (channelRef.current) {
          channelRef.current = null;
          setChannelId(null);
          setStrokes([]);
          setSpin(null);
          setTeams(null);
          // saiu porque entrou em outro aparelho: o outro já avisou o servidor, não apaga a presença dele
          if (reason !== "elsewhere") gateway.send({ op: "voice", channel_id: null });
        }
        if (status === "error") setJoining(null);
      }),
    [onDrop],
  );

  // a call foi para outro aparelho seu (ex.: entrou pelo celular): avisa em qualquer tela
  useEffect(() => {
    if (call.endReason === "elsewhere") toast("Você entrou nessa call em outro aparelho, então saiu por aqui.");
  }, [call.endReason]);

  // a call caiu sozinha (servidor de voz parou, internet caiu): avisa em qualquer tela, sem texto técnico
  useEffect(() => {
    if (call.status === "disconnected" && call.problem) toast(`${call.problem.title}. ${call.problem.text}`);
  }, [call.status, call.problem]);

  // LiveKit próprio: a cada 20 s vê até que resolução o servidor aguenta (cheio → baixa a tela de quem transmite)
  const livekitCloud = useStore((s) => s.livekitCloud);
  const setShareCap = call.setShareCap;
  useEffect(() => {
    if (call.status !== "connected" || livekitCloud) return;
    const t = window.setInterval(() => {
      api<{ max_resolution?: string }>("/voice/quality")
        .then((q) => {
          if (q.max_resolution && q.max_resolution in RESOLUTIONS) void setShareCap(q.max_resolution as ResolutionId);
        })
        .catch(() => {});
    }, 20_000);
    return () => window.clearInterval(t);
  }, [call.status, livekitCloud, setShareCap]);

  /* ---------------- o que um admin decidiu para você ---------------- */
  const here = useStore((s) => (channelId ? s.voice[channelId] : undefined));
  const myState = here?.find((m) => m.user_id === me?.id);
  const serverMute = !!myState?.smute;
  const serverDeaf = !!myState?.sdeaf;
  // tela e câmera bloqueadas neste servidor (limite de uso ou restrição de um admin)
  const noShare = !!myState?.noshare;
  const callStopShare = call.stopShare;
  const callRoomForShare = call.room;
  useEffect(() => {
    if (!noShare || !channelId) return;
    void callStopShare();
    void callRoomForShare?.localParticipant.setCameraEnabled(false).catch(() => {});
  }, [noShare, channelId, callStopShare, callRoomForShare]);
  useEffect(() => {
    const until = (iso: string | null) =>
      iso ? `até ${new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}` : "até alguém liberar";
    const onBlock = (e: Event) => {
      const d = (e as CustomEvent<{ server_name: string | null; until: string | null; reason: string }>).detail;
      const where = d.server_name ? `em ${d.server_name}` : "em todos os servidores";
      toast(
        d.reason === "auto"
          ? `Você passou do limite de transmissão ${where}: tela e câmera ficam desligadas ${until(d.until)}.`
          : `Sua transmissão (tela e câmera) foi limitada ${where} ${until(d.until)}.`,
      );
    };
    const onUnblock = () => toast("Você já pode transmitir tela e câmera de novo.");
    window.addEventListener("cdg:share-block", onBlock);
    window.addEventListener("cdg:share-unblock", onUnblock);
    return () => {
      window.removeEventListener("cdg:share-block", onBlock);
      window.removeEventListener("cdg:share-unblock", onUnblock);
    };
  }, []);

  // medição do que você transmite (tela e câmera): bytes enviados de verdade, avisados a cada 30 s
  useEffect(() => {
    const r = callRoomForShare;
    if (!r || !channelId) return;
    const last = new Map<string, number>();
    const tick = async () => {
      if (r.state !== "connected") return;
      let screen = 0;
      let camera = 0;
      let active = false;
      for (const pub of r.localParticipant.trackPublications.values()) {
        const src = pub.source;
        const isScreen = src === Track.Source.ScreenShare || src === Track.Source.ScreenShareAudio;
        if (!pub.track || (!isScreen && src !== Track.Source.Camera)) continue;
        active = true;
        try {
          const report = await pub.track.getRTCStatsReport();
          let sent = 0;
          report?.forEach((st: { type: string; bytesSent?: number }) => {
            if (st.type === "outbound-rtp" && st.bytesSent) sent += st.bytesSent;
          });
          const key = pub.trackSid;
          const delta = Math.max(0, sent - (last.get(key) ?? 0));
          last.set(key, sent);
          if (isScreen) screen += delta;
          else camera += delta;
        } catch {
          /* sem estatística dessa trilha */
        }
      }
      if (!active && !screen && !camera) return;
      void api("/voice/usage", { json: { channel_id: channelId, screen_bytes: Math.round(screen), camera_bytes: Math.round(camera), seconds: active ? 30 : 0 } }).catch(() => {});
    };
    const id = window.setInterval(() => void tick(), 30_000);
    return () => {
      window.clearInterval(id);
      void tick();
    };
  }, [callRoomForShare, channelId]);
  const serverMuteRef = useRef(serverMute);
  useEffect(() => {
    serverMuteRef.current = serverMute;
  }, [serverMute]);
  useEffect(() => {
    if (!serverMute || !channelId) return;
    void call.setMic(false);
    toast("Um admin mutou você para todos.");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serverMute, channelId]);
  useEffect(() => {
    if (serverMute && local?.micOn) void call.setMic(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serverMute, local?.micOn]);
  useEffect(() => {
    if (serverDeaf && channelId) toast("Um admin tirou o som da call para você.");
  }, [serverDeaf, channelId]);
  /** volume de alguém escolhido por um admin, para todos (0..1) */
  const gainOf = useCallback((id: string) => here?.find((m) => m.user_id === id)?.gain ?? 1, [here]);

  // admin te moveu de sala ou te tirou da call
  const joinRef = useRef(join);
  const leaveRef = useRef(leave);
  useEffect(() => {
    joinRef.current = join;
    leaveRef.current = leave;
  }, [join, leave]);
  useEffect(() => {
    const onMove = (e: Event) => {
      const d = (e as CustomEvent).detail as { channel_id: string; channel_name: string; by: string };
      toast(d.by + " levou você para " + d.channel_name + ".");
      void joinRef.current(d.channel_id);
    };
    const onKick = (e: Event) => {
      const d = (e as CustomEvent).detail as { by: string };
      toast(d.by + " tirou você da call.");
      void leaveRef.current();
    };
    window.addEventListener("cdg:voice-move", onMove);
    window.addEventListener("cdg:voice-kick", onKick);
    return () => {
      window.removeEventListener("cdg:voice-move", onMove);
      window.removeEventListener("cdg:voice-kick", onKick);
    };
  }, []);

  /* ---------------- canal de ausentes: calado e sem mexer no app pelo tempo do servidor, vai sozinho para lá ---------------- */
  const lastActive = useRef(0);
  const sharing = !!local?.screen || !!local?.camera;
  const sharingRef = useRef(sharing);
  useEffect(() => {
    sharingRef.current = sharing;
  }, [sharing]);
  useEffect(() => {
    // falar, entrar numa call ou mostrar tela/câmera conta como presença
    lastActive.current = Date.now();
  }, [talking, channelId, sharing]);
  useEffect(() => {
    const bump = () => {
      lastActive.current = Date.now();
    };
    const events = ["pointerdown", "keydown", "wheel", "pointermove"] as const;
    for (const e of events) window.addEventListener(e, bump, { passive: true });
    const timer = window.setInterval(() => {
      const cid = channelRef.current;
      if (!cid) return;
      const server = Object.values(useStore.getState().servers).find((x) => x.channels.some((c) => c.id === cid));
      const afk = server?.afk_channel;
      if (prefsRef.current.stayWhenAway || !server || !afk || afk === cid || !server.channels.some((c) => c.id === afk)) return;
      // mostrando tela/câmera ou no meio de um sussurro: nunca tira a pessoa da call
      if (sharingRef.current || whispering()) {
        lastActive.current = Date.now();
        return;
      }
      if (Date.now() - lastActive.current < (server.afk_timeout ?? 5) * 60_000) return;
      lastActive.current = Date.now();
      const where = server.channels.find((c) => c.id === afk)?.name ?? "ausentes";
      toast(`Você ficou um tempo sem falar nem mexer no app, então foi para ${where}.`);
      void joinRef.current(afk, { silent: true });
    }, 20_000);
    return () => {
      for (const e of events) window.removeEventListener(e, bump);
      window.clearInterval(timer);
    };
  }, []);

  /* ---------------- ensurdecer: corta o mic junto, como no Discord ---------------- */
  const micBeforeDeaf = useRef(true);
  const setDeaf = useCallback(
    (v: boolean) => {
      setDeafState(v);
      if (v) {
        micBeforeDeaf.current = !!call.peers.find((p) => p.isLocal)?.micOn;
        void call.setMic(false);
      } else if (micBeforeDeaf.current && !prefsRef.current.ptt) void call.setMic(true);
    },
    [call],
  );

  /* ---------------- apertar para falar ---------------- */
  useEffect(() => {
    if (!prefs.ptt || !channelId) return;
    void call.setMic(false);
    const typing = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      return !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable);
    };
    const down = (e: KeyboardEvent) => {
      if (e.code !== prefs.pttKey || e.repeat || typing(e) || deafRef.current || serverMuteRef.current) return;
      setPttDown(true);
      void call.setMic(true);
    };
    const up = (e: KeyboardEvent) => {
      if (e.code !== prefs.pttKey) return;
      setPttDown(false);
      void call.setMic(false);
    };
    const blur = () => {
      setPttDown(false);
      void call.setMic(false);
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefs.ptt, prefs.pttKey, channelId]);

  /* ---------------- falando mutado ---------------- */
  // apertar-para-falar fica de fora: ali o microfone desligado é o normal
  const listenMuted =
    !!channelId && call.status === "connected" && !!local && !local.micOn && !prefs.ptt && !deaf && !serverMute && !serverDeaf && prefs.mutedHint;
  useMutedTalk(
    listenMuted,
    useCallback(() => toast("🎙️ Você está mutado. Clique no microfone (ou use o atalho) para a turma te ouvir."), []),
  );

  useEffect(() => {
    if (channelId) void call.setNoiseSuppression(prefs.noiseSuppression);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefs.noiseSuppression]);

  /* ---------------- canal de dados: soundboard, reações, quadro, roleta ---------------- */
  const room = call.room;
  const publish = useCallback(
    (topic: string, payload: unknown) => {
      void room?.localParticipant.publishData(enc.encode(JSON.stringify(payload)), { reliable: true, topic }).catch(() => {});
    },
    [room],
  );

  const pushReaction = useCallback((emoji: string, name: string) => {
    const id = Date.now() + Math.random();
    setReactions((r) => [...r.slice(-24), { id, emoji, name, x: 8 + Math.random() * 84 }]);
    window.setTimeout(() => setReactions((r) => r.filter((x) => x.id !== id)), 2700);
  }, []);

  useEffect(() => {
    if (!room) return;
    let gotSync = false;
    const onData = (data: Uint8Array, p?: RemoteParticipant, _k?: unknown, topic?: string) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(dec.decode(data));
      } catch {
        return;
      }
      // a sala do LiveKit chama "cdg-<id do canal>": o apelido vem do servidor desse canal
      const name = p ? nameInChannel(room.name.replace(/^cdg-/, ""), p.identity, p.name || "Alguém") : "Alguém";
      if (topic === "sfx" && typeof msg.url === "string") {
        if (!deafRef.current) playUrl(msg.url, prefsRef.current.sfxVolume * (Number(msg.volume) || 1));
        pushReaction(String(msg.emoji || "🔊"), name);
      } else if (topic === "react" && typeof msg.emoji === "string") {
        pushReaction(msg.emoji.slice(0, 16), name);
      } else if (topic === "board") {
        if (p && (msg.type === "stroke" || msg.type === "erase" || msg.type === "rub" || msg.type === "clear")) {
          // quem recebe confere: apagar o dos outros só vale se quem mandou lidera a call
          const leads = leadsBoard(serverOfRoom(room.name), p.identity);
          setStrokes((s) => applyBoardMsg(s, msg as unknown as BoardMsg, p.identity, leads));
        } else if (msg.type === "req" && strokesRef.current.length) {
          // responde com um atraso aleatório; quem responder primeiro basta
          window.setTimeout(() => {
            if (gotSync) return;
            for (const s of strokesRef.current) publish("board", { type: "stroke", stroke: s });
          }, Math.random() * 500);
        } else if (msg.type === "stroke-sync") gotSync = true;
      } else if (topic === "spin" && Array.isArray(msg.options)) {
        setSpin(msg as unknown as Spin);
      } else if (topic === "times" && p) {
        // o sorteio só vale com gente que está na call, sem repetir e equilibrado; o autor é quem o LiveKit diz que mandou
        const chan = room.name.replace(/^cdg-/, "");
        const present = new Map<string, string>([[room.localParticipant.identity, nameInChannel(chan, room.localParticipant.identity, room.localParticipant.name || "Você")]]);
        for (const r of room.remoteParticipants.values()) present.set(r.identity, nameInChannel(chan, r.identity, r.name || "Alguém"));
        // quem entrou há menos de 5 s (inclusive esta tela) pode ter chegado depois do sorteio sair
        const recent = new Set<string>();
        const fresh = Date.now() - 5000;
        for (const who of [room.localParticipant, ...room.remoteParticipants.values()]) if (!who.joinedAt || who.joinedAt.getTime() > fresh) recent.add(who.identity);
        const t = readTeams(msg, { sender: p.identity, senderName: name, present, recent });
        if (t) setTeams(t);
      }
    };
    room.on(RoomEvent.DataReceived, onData);
    // acabou de entrar: pede o quadro para quem já está desenhando
    publish("board", { type: "req" });
    return () => {
      room.off(RoomEvent.DataReceived, onData);
    };
  }, [room, publish, pushReaction]);

  const playSound = useCallback(
    (s: Sound) => {
      publish("sfx", { url: s.url, volume: s.volume, emoji: s.emoji || "🔊", name: s.name });
      if (!deafRef.current) playUrl(s.url, prefsRef.current.sfxVolume * s.volume);
      pushReaction(s.emoji || "🔊", myName);
    },
    [publish, pushReaction, myName],
  );

  const react = useCallback(
    (emoji: string) => {
      publish("react", { emoji });
      pushReaction(emoji, myName);
    },
    [publish, pushReaction, myName],
  );

  const addStroke = useCallback(
    (s: Stroke) => {
      setStrokes((cur) => [...cur, s]);
      publish("board", { type: "stroke", stroke: s });
    },
    [publish],
  );
  const myId = me?.id ?? "";
  const boardLeader = useStore((s) => leadsBoard(channelId ? Object.values(s.servers).find((x) => x.channels.some((c) => c.id === channelId)) : undefined, s.me?.id));
  const eraseStrokes = useCallback(
    (ids: string[]) => {
      if (!ids.length) return;
      setStrokes((cur) => applyBoardMsg(cur, { type: "erase", ids }, myId, boardLeader));
      publish("board", { type: "erase", ids });
    },
    [publish, myId, boardLeader],
  );
  const rubBoard = useCallback(
    (path: number[], r: number) => {
      const msg: BoardMsg = { type: "rub", path: path.map((n) => Math.round(n * 10000) / 10000), r };
      // só manda se passou por cima de algo; cada um repete o mesmo corte no seu quadro
      if (applyBoardMsg(strokesRef.current, msg, myId, boardLeader) === strokesRef.current) return;
      setStrokes((cur) => applyBoardMsg(cur, msg, myId, boardLeader));
      publish("board", msg);
    },
    [publish, myId, boardLeader],
  );
  const clearBoard = useCallback(
    (scope: "mine" | "all") => {
      const all = scope === "all" && boardLeader;
      setStrokes((cur) => applyBoardMsg(cur, { type: "clear", scope: all ? "all" : "mine" }, myId, boardLeader));
      publish("board", { type: "clear", scope: all ? "all" : "mine" });
    },
    [publish, myId, boardLeader],
  );

  const startSpin = useCallback(
    (options: string[]) => {
      const s: Spin = { id: Math.random().toString(36).slice(2), options, winner: Math.floor(Math.random() * options.length), by: myName, at: Date.now() };
      setSpin(s);
      publish("spin", s);
    },
    [publish, myName],
  );

  const startTeams = useCallback(
    (people: TeamMember[], n: number) => {
      const t: Teams = { id: Math.random().toString(36).slice(2), at: Date.now(), by: myName, teams: splitTeams(people, n) };
      setTeams(t);
      publish("times", t);
    },
    [publish, myName],
  );

  /* ---------------- fila de vídeos ---------------- */
  const queue = useStore((s) => (channelId ? s.queue[channelId] : undefined)) ?? NO_QUEUE;
  useEffect(() => {
    if (channelId) void loadQueue(channelId).catch(() => {});
  }, [channelId]);

  const ytLoad = yt.load;
  const playQueued = useCallback(
    async (item: QueueItem) => {
      if (!channelId) return false;
      // a música continua sendo de quem pôs na fila (é essa pessoa que pausa e pula)
      const owner = item.added_by ? { id: item.added_by, name: nameInChannel(channelId, item.added_by) } : undefined;
      ytLoad(`https://www.youtube.com/watch?v=${item.video_id}&t=${item.start}s`, owner);
      try {
        setQueue(channelId, await api<QueueItem[]>(`/queue/${item.id}?played=1`, { method: "DELETE" }));
        return true;
      } catch {
        return false; // alguém já tirou, ou a rede falhou
      }
    },
    [channelId, ytLoad],
  );
  useEffect(() => {
    endedRef.current = () => {
      if (!channelId) return false;
      const next = useStore.getState().queue[channelId]?.[0];
      if (next) {
        void playQueued(next);
        return true;
      }
      // fila vazia (pularam duas seguidas, ou a escolha do rádio falhou): pede a próxima ao rádio e espera
      const cid = channelId;
      return api<{ items: QueueItem[]; reason: string }>("/voice/radio/next", { method: "POST", json: { channel_id: cid } })
        .then(({ items, reason }) => {
          setQueue(cid, items);
          if (reason === "cota") toast("📻 O rádio parou: a cota de buscas do YouTube de hoje acabou. Links do YouTube continuam tocando.");
          return items[0] && channelRef.current === cid ? playQueued(items[0]) : false;
        })
        .catch(() => false);
    };
  }, [channelId, playQueued]);

  // nada tocando e tem música na fila (/tocar no chat, o rádio escolheu a próxima, a anterior acabou):
  // a primeira da fila começa sozinha. Quem dispara é quem vem primeiro na lista da call, uma vez por item.
  const ytState = yt.state;
  const ytPlayer = yt.playerRef;
  const autoStarted = useRef("");
  useEffect(() => {
    const next = queue[0];
    if (!next || !room || room.state !== "connected" || autoStarted.current === next.id) return;
    if (!musicIdle(ytState, ytPlayer.current)) return;
    const ids = [room.localParticipant.identity, ...room.remoteParticipants.keys()].sort();
    if (ids[0] !== room.localParticipant.identity) return;
    autoStarted.current = next.id;
    // não deu certo: libera para tentar de novo quando a fila ou o player mudarem
    void playQueued(next).then((ok) => {
      if (!ok && autoStarted.current === next.id) autoStarted.current = "";
    });
  }, [queue, ytState, ytPlayer, room, playQueued]);

  /* ---------------- o "DJ": a música aparece como mais um na call ---------------- */
  // quem fez a última ação no vídeo avisa o servidor; aí todo mundo do servidor vê o DJ na call
  const lastMusic = useRef("");
  useEffect(() => {
    if (!channelId || !room) return;
    const s = ytState;
    const key = s ? `${s.videoId}:${s.playing}` : "";
    if (key === lastMusic.current) return;
    const had = lastMusic.current;
    lastMusic.current = key;
    if (s && s.by !== room.localParticipant.identity) return;
    if (!s && !had) return;
    void api("/voice/music", {
      method: "POST",
      json: s ? { channel_id: channelId, video_id: s.videoId, owner_id: s.owner ?? s.by, playing: s.playing } : { channel_id: channelId, video_id: null },
    }).catch(() => {});
  }, [ytState, channelId, room]);

  // avisos: música nova tocando e pedidos chegando na fila
  const nowVideo = useRef<string | null>(null);
  useEffect(() => {
    nowVideo.current = channelId ? (useStore.getState().music[channelId]?.video_id ?? null) : null;
    const onState = (e: Event) => {
      const d = (e as CustomEvent<{ channel_id: string; music: NowPlaying | null }>).detail;
      if (d.channel_id !== channelId) return;
      const vid = d.music?.video_id ?? null;
      if (vid && vid !== nowVideo.current && d.music) toast(`🎵 Tocando agora: ${d.music.title} · pedido por ${d.music.owner_name}`);
      nowVideo.current = vid;
    };
    const onAdded = (e: Event) => {
      const d = (e as CustomEvent<{ channel_id: string; title: string; by: string; position: number; user_id: string; radio?: boolean }>).detail;
      // nada tocando: a música já começa e o aviso de "tocando agora" basta
      if (d.channel_id !== channelId || !useStore.getState().music[d.channel_id]) return;
      if (d.radio) return toast(`📻 Rádio da call: a seguir, “${d.title}”. (/radio desliga)`);
      toast(d.user_id === me?.id ? `🎵 “${d.title}” entrou na fila (posição ${d.position}).` : `🎵 ${d.by} pôs “${d.title}” na fila.`);
    };
    window.addEventListener("cdg:music-state", onState);
    window.addEventListener("cdg:music-added", onAdded);
    return () => {
      window.removeEventListener("cdg:music-state", onState);
      window.removeEventListener("cdg:music-added", onAdded);
    };
  }, [channelId, me?.id]);

  /* ---------------- clipar momento ---------------- */
  // quem está na call e quem aceitou entrar nos clipes: se qualquer coisa muda, o buffer recomeça do zero
  // (nada gravado antes de alguém entrar, sair ou mudar de ideia vai parar num clipe)
  const consentKey = useStore((s) => clipConsentKey(s, channelId));
  // no clipe só vai a voz e a tela de quem aceitou: as vozes chegam separadas, e as dos outros nem entram na mistura
  const inClip = useMemo(() => new Set(clipAccepted(consentKey)), [consentKey]);
  const clipPeers = call.peers.filter((p) => inClip.has(p.identity));
  const sharer = clipPeers.find((p) => !p.isLocal && p.screen) ?? clipPeers.find((p) => p.screen);
  // sem live: dá para gravar a própria tela só para clipes (fica no seu PC, ninguém recebe)
  const [ownRaw, setOwnScreen] = useState<MediaStream | null>(null);
  // só vale dentro da call: saiu, para de gravar
  const ownScreen = channelId ? ownRaw : null;
  useEffect(() => {
    if (!ownRaw) return;
    const tracks = ownRaw.getTracks();
    const end = () => setOwnScreen((s) => (s === ownRaw ? null : s));
    tracks[0]?.addEventListener("ended", end);
    return () => {
      tracks[0]?.removeEventListener("ended", end);
      for (const t of tracks) t.stop();
    };
  }, [ownRaw]);
  useEffect(() => {
    if (!channelId) for (const t of ownRaw?.getTracks() ?? []) t.stop();
  }, [channelId, ownRaw]);
  const toggleOwnScreen = useCallback(async () => {
    if (ownScreen) {
      setOwnScreen(null);
      return;
    }
    try {
      const s = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 30 }, height: { ideal: 1080 } }, audio: OWN_AUDIO_OFF as MediaTrackConstraints });
      setOwnScreen(s);
      toast("Gravando sua tela só para clipes. Ninguém está vendo. O atalho de clipar salva o lance.");
    } catch {
      /* desistiu de escolher */
    }
  }, [ownScreen]);
  const ownVideo = ownScreen?.getVideoTracks()[0];
  const useOwn = !sharer?.screen && !!ownVideo;
  const clipAudio: Track[] = channelId ? [sharer?.screenAudio, ...clipPeers.map((p) => p.mic)].filter((t): t is Track => !!t) : [];
  const clipChannel = useRef(channelId);
  useEffect(() => {
    clipChannel.current = channelId;
  }, [channelId]);
  // conta as mudanças: quem desligou e ligou de novo no meio do envio também cancela o clipe
  const consentTurn = useRef(0);
  useEffect(() => {
    consentTurn.current++;
  }, [consentKey]);
  const clipper = useClipper({
    resetKey: consentKey,
    // ninguém aceitou e nem a minha tela está gravando: não há o que guardar
    enabled: !!channelId && prefs.clipBuffer && (inClip.size > 0 || useOwn),
    video: channelId ? (sharer?.screen?.mediaStreamTrack ?? (useOwn ? ownVideo : undefined)) : undefined,
    source: channelId ? sharer?.screen : undefined,
    audio: clipAudio,
    extraAudio: useOwn ? ownScreen!.getAudioTracks() : [],
  });
  const clipperClip = clipper.clip;
  const clipperBuffer = clipper.buffer;
  const sharerName = sharer ? (sharer.isLocal ? myName : nameInChannel(channelId, sharer.identity, sharer.name)) : useOwn ? myName : undefined;
  const saveClip = useCallback(async (label?: string, allowed?: () => boolean, given?: ClipPass) => {
    if (!channelId) return;
    // o clipe só vale se, do pedido até sair, a call, a turma e o acordo forem os mesmos. Lê direto da fonte, sem
    // esperar a tela redesenhar. (Se o buffer recomeçar com o clipe ainda sendo montado, clipperClip já devolve null;
    // com ele pronto, a live acabar não estraga nada)
    const { key } = clipperBuffer();
    const turn = consentTurn.current;
    const valid = () =>
      clipChannel.current === channelId && key !== null && turn === consentTurn.current && key === clipConsentKey(useStore.getState(), channelId) && (allowed?.() ?? true);
    // o servidor confere a mesma coisa na hora de gravar. O passe tem que ser do mesmo acordo deste buffer: se alguém
    // mudou de ideia e o aviso ainda não chegou aqui, a chave vem diferente
    const pass = valid() ? (given ?? (await api<ClipPass>("/voice/clipe", { json: { channel_id: channelId } }).catch(() => null))) : null;
    const res = pass && pass.key === key && valid() ? await clipperClip() : null;
    if (!pass || !res) {
      toast("Não deu para clipar agora. Tenta de novo em alguns segundos.");
      return;
    }
    if (!valid()) {
      toast(CLIP_DROPPED);
      return;
    }
    const st = useStore.getState();
    const server = Object.values(st.servers).find((s) => s.channels.some((c) => c.id === channelId));
    const voiceName = server?.channels.find((c) => c.id === channelId)?.name;
    // vai para o canal de clipes do servidor (ou o primeiro de texto); na conversa direta, para a própria conversa
    const target = server
      ? (server.channels.find((c) => c.type === "text" && /clip/i.test(c.name)) ?? server.channels.find((c) => c.type === "text"))
      : { id: channelId, name: "" };
    if (!target) return;
    const d = new Date();
    const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}-${String(d.getHours()).padStart(2, "0")}${String(d.getMinutes()).padStart(2, "0")}`;
    const file = new File([res.blob], `clipe-${stamp}.${res.ext}`, { type: res.blob.type });
    toast(`Salvando clipe de ${res.seconds}s…`);
    try {
      const up = await upload<Attachment>(`/files?clip=1&ticket=${encodeURIComponent(pass.ticket)}`, file);
      const discard = () => void api(`/files/${up.id}`, { method: "DELETE" }).catch(() => {});
      if (!valid()) {
        // o envio demorou e alguém entrou, saiu ou mudou de ideia: não publica, e o arquivo sai do servidor
        discard();
        toast(CLIP_DROPPED);
        return;
      }
      await api(`/channels/${target.id}/messages`, {
        json: {
          content:
            (label ? `${label} · ` : "") +
            (res.kind === "audio"
              ? `🎙️ Clipe de áudio${voiceName ? ` da ${voiceName}` : " da call"}`
              : `🎬 Clipe${sharerName ? ` da tela de ${sharerName}` : ""}${voiceName ? ` na ${voiceName}` : ""}`),
          attachment_ids: [up.id],
        },
      }).catch((e) => {
        // recusado (a call mudou no último instante, por exemplo): o arquivo não fica para trás
        discard();
        throw e;
      });
      toast(server ? `Clipe salvo no #${target.name}.` : "Clipe salvo na conversa.");
      // no app de Windows o atalho funciona com o jogo na frente: o sininho avisa que salvou
      if (document.hidden || !document.hasFocus()) chime("ping", prefs.sfxVolume * 0.6);
      publish("react", { emoji: "🎬" });
      pushReaction("🎬", myName);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Não deu para salvar o clipe.");
    }
  }, [channelId, clipperClip, clipperBuffer, sharerName, publish, pushReaction, myName, prefs.sfxVolume]);
  const clip = useMemo(
    () => ({
      available: clipper.ready,
      supported: clipper.supported,
      busy: clipper.busy,
      save: saveClip,
      kind: clipper.kind,
      ownScreen: !!ownScreen,
      toggleOwnScreen,
    }),
    [clipper.ready, clipper.supported, clipper.busy, clipper.kind, saveClip, ownScreen, toggleOwnScreen],
  );

  /* ---------------- clipe de risada ---------------- */
  // o detector só ouve o SEU microfone, no seu PC; o servidor junta quem riu e escolhe UM app para clipar
  const myMic = call.peers.find((p) => p.isLocal)?.mic?.mediaStreamTrack;
  // só ouve quem aceitou, e só com pelo menos duas pessoas que aceitaram (o servidor confere de novo antes de clipar)
  const laughOn = !!channelId && prefs.laughOk && !!me && inClip.has(me.id) && inClip.size >= 2 && call.peers.length >= 2;
  const laughTimer = useRef<number | null>(null);
  const canClipRef = useRef(false);
  useEffect(() => {
    canClipRef.current = prefs.clipBuffer && clipper.ready;
  }, [prefs.clipBuffer, clipper.ready]);
  const onLaugh = useCallback(() => {
    if (!channelId) return;
    void api("/voice/risada", { json: { channel_id: channelId, can_clip: canClipRef.current } }).catch(() => {});
  }, [channelId]);
  useLaughDetector({ enabled: laughOn, track: myMic, onLaugh });
  useEffect(() => {
    const onRisada = (e: Event) => {
      const d = (e as CustomEvent<{ channel_id: string; clip?: boolean }>).detail;
      if (d?.channel_id !== channelId) return;
      pushReaction("😂", "A call inteira");
      // todo mundo fica sabendo que o momento vai virar clipe
      if (d.clip) toast("😂 A call caiu na risada: o momento vai virar clipe no chat.");
    };
    const enoughOk = (cid: string) => prefsRef.current.laughOk && clipAccepted(clipConsentKey(useStore.getState(), cid)).length >= 2;
    const onClipIt = (e: Event) => {
      const d = (e as CustomEvent<{ channel_id: string } & ClipPass>).detail;
      const cid = d?.channel_id;
      if (!cid || cid !== channelId) return;
      if (laughTimer.current) window.clearTimeout(laughTimer.current);
      laughTimer.current = null;
      // o buffer tem que ter começado com esta mesma turma e este mesmo acordo: nada de antes do OK
      const buf = clipperBuffer();
      if (!enoughOk(cid) || buf.key === null || buf.key !== clipConsentKey(useStore.getState(), cid)) return;
      // espera a risada terminar para ela caber no clipe; antes de salvar, confere tudo de novo
      laughTimer.current = window.setTimeout(() => {
        laughTimer.current = null;
        const now = clipperBuffer();
        if (enoughOk(cid) && now.epoch === buf.epoch) void saveClip("😂 Momento de risada", () => enoughOk(cid), d);
      }, 3500);
    };
    window.addEventListener("cdg:risada", onRisada);
    window.addEventListener("cdg:risada-clip", onClipIt);
    return () => {
      // saiu ou trocou de call: o clipe marcado não sai mais
      if (laughTimer.current) window.clearTimeout(laughTimer.current);
      laughTimer.current = null;
      window.removeEventListener("cdg:risada", onRisada);
      window.removeEventListener("cdg:risada-clip", onClipIt);
    };
  }, [channelId, pushReaction, saveClip, clipperBuffer]);

  // app de Windows: atalho global (Alt+Shift+C) clipa mesmo com o jogo na frente
  const clipNow = useRef<(() => void) | null>(null);
  useEffect(() => {
    clipNow.current = clipper.ready && !clipper.busy ? () => void saveClip() : null;
  }, [clipper.ready, clipper.busy, saveClip]);
  useEffect(() => {
    const desk = (window as unknown as { cdgDesktop?: { onClip?: (cb: () => void) => () => void } }).cdgDesktop;
    return desk?.onClip?.(() => clipNow.current?.());
  }, []);

  // "Sair da call" no menu do ícone perto do relógio (app de Windows)
  useEffect(() => {
    const desk = (window as unknown as { cdgDesktop?: { onTray?: (cb: (what: string) => void) => () => void } }).cdgDesktop;
    return desk?.onTray?.((what) => {
      if (what === "leave") void leaveRef.current();
    });
  }, []);

  // sair da call ao fazer logout
  useEffect(
    () =>
      useStore.subscribe((s, prev) => {
        if (prev.me && !s.me && channelRef.current) void leaveRef.current();
      }),
    [],
  );

  const value = useMemo<VoiceCtx>(
    () => ({
      call,
      yt,
      channelId,
      joining,
      deaf,
      prefs,
      pttDown,
      voiceVol,
      screenVol,
      localMute,
      setLocalMute,
      serverMute,
      noShare,
      serverDeaf,
      strokes,
      spin,
      teams,
      reactions,
      join,
      leave,
      setDeaf,
      setPrefs,
      setVoiceVol,
      setScreenVol,
      playSound,
      react,
      addStroke,
      eraseStrokes,
      rubBoard,
      clearBoard,
      boardLeader,
      myId,
      startSpin,
      startTeams,
      away,
      setAway,
      listen,
      setListen,
      queue,
      playQueued,
      isDj,
      clip,
    }),
    [call, yt, channelId, joining, deaf, prefs, pttDown, voiceVol, screenVol, localMute, setLocalMute, serverMute, serverDeaf, strokes, spin, teams, reactions, join, leave, setDeaf, setPrefs, setVoiceVol, setScreenVol, playSound, react, addStroke, eraseStrokes, rubBoard, clearBoard, boardLeader, myId, startSpin, startTeams, away, setAway, listen, setListen, queue, playQueued, isDj, clip, noShare],
  );

  return (
    <Ctx.Provider value={value}>
      {children}
      {/* o áudio de todo mundo fica aqui em cima: continua tocando enquanto você navega pelo chat */}
      <div hidden>
        {call.peers
          .filter((p) => !p.isLocal)
          .map((p) => (
            <span key={p.identity}>
              {p.mic && (
                <TrackAudio track={p.mic} volume={deaf || serverDeaf || localMute[p.identity] ? 0 : (voiceVol[p.identity] ?? 1) * gainOf(p.identity)} />
              )}
              {p.screenAudio && <TrackAudio track={p.screenAudio} volume={deaf || serverDeaf ? 0 : (screenVol[p.identity] ?? 1)} />}
            </span>
          ))}
      </div>
    </Ctx.Provider>
  );
}
