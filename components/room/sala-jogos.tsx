"use client";

// Minigames na sala rápida (sem conta). Quem começa a partida vira o "juiz": roda as regras
// (lib/minijogos/motor.ts) no próprio navegador e manda para cada pessoa só a visão dela pelo canal de
// dados da call. Os outros só mandam as jogadas para o juiz. Se o juiz sair da sala, a partida acaba.

import { useEffect } from "react";
import { RoomEvent, type RemoteParticipant, type Room } from "livekit-client";
import { registerMiniIO, useMinigame, type GameKind, type GameView } from "@/components/app/minigames";
import { MINI_KINDS, MiniError, createGame, type Act, type MiniGame, type MiniView } from "@/lib/minijogos/motor";

const TOPIC = "minijogo";
const MAX_BYTES = 16_000;

type Play = { t: "start"; rid: string; kind: string; opts: Record<string, unknown> } | { t: "act"; rid: string; body: Act } | { t: "end"; rid: string };
type Msg = Play | { t: "hello" } | { t: "view"; game: MiniView | null } | { t: "res"; rid: string; error?: string; data?: Record<string, unknown> | null };

const enc = new TextEncoder();
const dec = new TextDecoder();
const rid = () => Math.random().toString(36).slice(2, 10);

/** Liga os minigames na sala rápida. Devolve o canal (para as telas dos jogos) e o jogo atual. */
export function useSalaJogos(room: Room | null, roomKey: string, flash: (text: string) => void) {
  const channelId = `sala:${roomKey}`;
  const game = useMinigame(channelId);

  useEffect(() => {
    if (!room) return;
    let engine: MiniGame | null = null;
    let hostId: string | null = null;
    const pending = new Map<string, { ok: (d: Record<string, unknown> | null) => void; fail: (e: Error) => void }>();

    const me = () => room.localParticipant.identity;
    const members = () => [me(), ...Array.from(room.remoteParticipants.values()).map((p) => p.identity)];
    const iAmHost = () => hostId === me() && !!engine;

    const show = (g: MiniView | null) =>
      window.dispatchEvent(new CustomEvent("cdg:minigame", { detail: { channel_id: channelId, game: g as GameView | null } }));
    const send = (to: string, msg: Msg) => {
      const data = enc.encode(JSON.stringify(msg));
      if (data.byteLength > MAX_BYTES) return;
      void room.localParticipant.publishData(data, { reliable: true, topic: TOPIC, destinationIdentities: [to] }).catch(() => {});
    };

    /* ---- o juiz manda a visão de cada um ---- */
    const pushTo = (uid: string) => {
      const view = engine ? engine.view(uid) : null;
      if (uid === me()) show(view);
      else send(uid, { t: "view", game: view });
    };
    const pushAll = () => members().forEach(pushTo);

    /** Uma jogada chegando no juiz (dele mesmo ou de outra pessoa). */
    const handle = (uid: string, msg: Play): Record<string, unknown> | null => {
      if (msg.t === "start") {
        // trocar de jogo no meio: o juiz continua o mesmo
        const g = createGame(msg.kind, engine ? engine.host : uid, msg.opts ?? {}, { members, changed: pushAll });
        engine?.retire();
        engine = g;
        hostId = g.host;
        return null;
      }
      if (msg.t === "end") {
        engine?.retire();
        engine = null;
        return null;
      }
      if (!engine) throw new MiniError("O jogo já acabou.");
      return engine.act(uid, msg.body);
    };

    /** Manda a jogada para o juiz, ou resolve aqui (o juiz sou eu, ou estou começando sem jogo rolando). */
    const request = (msg: Play): Promise<Record<string, unknown> | null> => {
      if (!hostId || hostId === me()) {
        if (!engine && msg.t !== "start") return Promise.reject(new MiniError("O jogo já acabou."));
        try {
          const data = handle(me(), msg);
          pushAll();
          if (!engine) hostId = null;
          return Promise.resolve(data);
        } catch (e) {
          return Promise.reject(e);
        }
      }
      const host = hostId;
      return new Promise((ok, fail) => {
        pending.set(msg.rid, { ok, fail });
        send(host, msg);
        window.setTimeout(() => {
          if (pending.delete(msg.rid)) fail(new MiniError("Quem começou o jogo não respondeu. Tente de novo."));
        }, 8000);
      });
    };

    const off = registerMiniIO(channelId, {
      me: me(),
      name: (id) => (id === me() ? room.localParticipant.name : room.remoteParticipants.get(id)?.name) || "Alguém",
      kinds: MINI_KINDS as GameKind[],
      start: async (body) => {
        await request({ t: "start", rid: rid(), kind: String(body.kind), opts: body });
      },
      act: (body) => request({ t: "act", rid: rid(), body: body as unknown as Act }),
      end: async () => {
        await request({ t: "end", rid: rid() });
      },
    });

    const onData = (payload: Uint8Array, p?: RemoteParticipant, _kind?: unknown, topic?: string) => {
      if (topic !== TOPIC || !p || payload.byteLength > MAX_BYTES) return;
      let msg: Msg;
      try {
        msg = JSON.parse(dec.decode(payload)) as Msg;
      } catch {
        return;
      }
      const from = p.identity;
      switch (msg.t) {
        case "view": {
          const g = msg.game;
          if (hostId && hostId !== from) {
            // dois começaram ao mesmo tempo: fica o juiz de identidade "menor"; o outro desiste do dele
            if (!(iAmHost() && from < me())) return;
            engine?.retire();
            engine = null;
          }
          if (g && (!MINI_KINDS.includes(g.kind) || g.host_id !== from)) return;
          hostId = g ? from : null;
          show(g);
          return;
        }
        case "res": {
          const w = pending.get(msg.rid);
          if (!w) return;
          pending.delete(msg.rid);
          if (msg.error) w.fail(new MiniError(msg.error));
          else w.ok(msg.data ?? null);
          return;
        }
        case "hello":
          if (iAmHost()) pushTo(from);
          return;
        case "start":
        case "act":
        case "end": {
          if (!iAmHost()) return send(from, { t: "res", rid: msg.rid, error: "O jogo já acabou." });
          try {
            send(from, { t: "res", rid: msg.rid, data: handle(from, msg) });
          } catch (e) {
            send(from, { t: "res", rid: msg.rid, error: e instanceof MiniError ? e.message : "Não deu para fazer isso agora." });
          }
          pushAll();
          if (!engine) hostId = null;
          return;
        }
      }
    };
    const onJoin = (p: RemoteParticipant) => {
      if (iAmHost()) pushTo(p.identity);
    };
    const onLeave = (p: RemoteParticipant) => {
      if (p.identity === hostId) {
        hostId = null;
        show(null);
        flash("Quem começou o jogo saiu da sala, então a partida acabou.");
      } else if (iAmHost()) {
        pushAll();
      }
    };

    room.on(RoomEvent.DataReceived, onData);
    room.on(RoomEvent.ParticipantConnected, onJoin);
    room.on(RoomEvent.ParticipantDisconnected, onLeave);
    // acabou de entrar: pergunta se tem jogo rolando (só o juiz responde)
    for (const p of room.remoteParticipants.values()) send(p.identity, { t: "hello" });
    return () => {
      room.off(RoomEvent.DataReceived, onData);
      room.off(RoomEvent.ParticipantConnected, onJoin);
      room.off(RoomEvent.ParticipantDisconnected, onLeave);
      // o juiz saindo: para os cronômetros e avisa a turma
      if (iAmHost()) {
        engine?.retire();
        engine = null;
        for (const p of room.remoteParticipants.values()) send(p.identity, { t: "view", game: null });
      }
      for (const w of pending.values()) w.fail(new MiniError("Você saiu da sala."));
      show(null);
      off();
    };
  }, [room, channelId, flash]);

  return { channelId, game };
}
