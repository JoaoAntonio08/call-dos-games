"use client";

/* Extras do chat: votação ao vivo, áudio curto, mural de fixadas, busca e mensagem agendada. */

import { useEffect, useMemo, useRef, useState } from "react";
import { BarChart3, CalendarClock, Check, Download, Image as ImageIcon, Link2, Mic, Pause, Pin, PinOff, Play, Search, Send, Trash2, Volume2, VolumeX, X } from "lucide-react";
import { api, errorText } from "@/lib/api";
import { loadMessages, useStore } from "@/lib/store";
import { toast } from "@/lib/ui";
import { dayOf, stampOf } from "@/lib/format";
import type { Attachment, Message, Server, User } from "@/lib/types";
import { Avatar, Modal, Toggle } from "./bits";
import { Barra, Lista } from "@/components/app/lista";
import { Quando } from "@/components/app/seletores";

/* ------------------------------------------------------------------ */
/* pular até uma mensagem (carrega as antigas até achar)                */
/* ------------------------------------------------------------------ */

export async function jumpToMessage(channelId: string, id: string) {
  for (let i = 0; i < 25; i++) {
    const el = document.getElementById(`m-${id}`);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      el.animate([{ backgroundColor: "rgba(240,178,50,.2)" }, { backgroundColor: "rgba(240,178,50,0)" }], { duration: 2200, easing: "ease-out" });
      return;
    }
    const st = useStore.getState().messages[channelId];
    if (st && !st.hasMore) break;
    await loadMessages(channelId, true);
    await new Promise((r) => requestAnimationFrame(() => r(null)));
  }
  toast("Essa mensagem está antiga demais para chegar até ela.");
}

/* ------------------------------------------------------------------ */
/* votação ao vivo                                                     */
/* ------------------------------------------------------------------ */

export function PollCard({ msg, meId, canClose }: { msg: Message; meId: string; canClose: boolean }) {
  const poll = msg.poll!;
  const users = useStore((s) => s.users);
  const total = new Set(poll.options.flatMap((o) => o.voters)).size;
  const mine = poll.options.map((o, i) => (o.voters.includes(meId) ? i : -1)).filter((i) => i >= 0);
  const top = Math.max(0, ...poll.options.map((o) => o.voters.length));
  const [busy, setBusy] = useState(false);

  async function vote(i: number) {
    if (poll.closed || busy) return;
    const next = poll.multi ? (mine.includes(i) ? mine.filter((x) => x !== i) : [...mine, i]) : mine.includes(i) ? [] : [i];
    setBusy(true);
    try {
      await api(`/messages/${msg.id}/vote`, { method: "PUT", json: { options: next } });
    } catch (e) {
      toast(errorText(e));
    }
    setBusy(false);
  }

  const ends = poll.closes_at && !poll.closed ? `encerra ${stampOf(poll.closes_at).toLowerCase()}` : null;
  return (
    <div className="mt-1 w-[min(460px,100%)] rounded-[14px] border border-oat/[0.06] bg-cocoa-2 p-3">
      <p className="mb-2 flex items-center gap-1.5 text-[11.5px] font-semibold uppercase tracking-wide text-oat/40">
        <BarChart3 className="size-3.5" /> Votação{poll.closed ? " encerrada" : ""}
      </p>
      <p className="mb-2.5 text-[15.5px] font-semibold leading-snug">{poll.question}</p>
      <div className="space-y-1.5" role={poll.multi ? "group" : "radiogroup"} aria-label={poll.question}>
        {poll.options.map((o, i) => {
          const n = o.voters.length;
          const pct = total ? Math.round((n / total) * 100) : 0;
          const picked = mine.includes(i);
          const lead = poll.closed && n > 0 && n === top;
          const who = o.voters
            .slice(0, 8)
            .map((id) => users[id]?.display_name ?? "alguém")
            .join(", ");
          return (
            <button
              key={i}
              type="button"
              disabled={poll.closed || busy}
              onClick={() => void vote(i)}
              title={n ? `${who}${n > 8 ? ` e mais ${n - 8}` : ""}` : undefined}
              aria-pressed={picked}
              className={`press relative flex w-full items-center gap-2 overflow-hidden rounded-[10px] px-3 py-2 text-left text-[14px] ${
                picked ? "ring-1 ring-ember/70" : "ring-1 ring-oat/[0.06]"
              } ${poll.closed ? "cursor-default" : "hover:ring-oat/20"}`}
            >
              <span aria-hidden className={`absolute inset-y-0 left-0 transition-[width] duration-500 ${picked || lead ? "bg-ember/25" : "bg-oat/[0.07]"}`} style={{ width: `${pct}%` }} />
              <span
                className={`relative grid size-4 shrink-0 place-items-center ${poll.multi ? "rounded-[4px]" : "rounded-full"} border ${picked ? "border-ember bg-ember text-white" : "border-oat/30"}`}
              >
                {picked && <Check className="size-3" strokeWidth={3} />}
              </span>
              <span className="relative min-w-0 flex-1 truncate font-medium">{o.text}</span>
              <span className="relative shrink-0 text-[12.5px] font-semibold tabular-nums text-oat/60">{total ? `${pct}%` : ""}</span>
            </button>
          );
        })}
      </div>
      <p className="mt-2 flex flex-wrap items-center gap-x-1.5 text-[12px] text-oat/45">
        <span>{total === 1 ? "1 voto" : `${total} votos`}</span>
        <span>·</span>
        <span>{poll.multi ? "vale marcar várias" : "um voto por pessoa"}</span>
        {ends && (
          <>
            <span>·</span>
            <span>{ends}</span>
          </>
        )}
        {canClose && !poll.closed && (
          <button
            type="button"
            onClick={() => void api(`/messages/${msg.id}/poll/close`, { method: "POST" }).catch((e) => toast(errorText(e)))}
            className="link-u ml-auto text-oat/55 hover:text-oat"
          >
            Encerrar
          </button>
        )}
      </p>
    </div>
  );
}

export function PollDialog({ channelId, onClose }: { channelId: string; onClose: () => void }) {
  const [question, setQuestion] = useState("");
  const [options, setOptions] = useState(["", ""]);
  const [multi, setMulti] = useState(false);
  const [minutes, setMinutes] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const filled = options.map((o) => o.trim()).filter(Boolean);
  const ok = question.trim() && new Set(filled.map((o) => o.toLowerCase())).size >= 2;
  const chip = (on: boolean) => `press rounded-full px-3 py-1 text-[13px] font-semibold ${on ? "bg-oat text-cocoa-0" : "bg-cocoa-3 text-oat/70 hover:bg-cocoa-4"}`;

  async function create() {
    setBusy(true);
    try {
      await api(`/channels/${channelId}/polls`, { json: { question: question.trim(), options: filled, multi, minutes } });
      onClose();
    } catch (e) {
      toast(errorText(e));
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={onClose} label="Criar votação" className="w-[min(460px,100%)] p-5">
      <p className="font-display text-[20px] font-semibold">Criar votação</p>
      <p className="mb-4 text-[13px] text-oat/50">Os votos aparecem na hora para todo mundo do canal.</p>
      <input className="field w-full" value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="Pergunta" maxLength={200} autoFocus aria-label="Pergunta" />
      <div className="mt-3 space-y-1.5">
        {options.map((o, i) => (
          <div key={i} className="flex items-center gap-1.5">
            <input
              className="field min-w-0 flex-1"
              value={o}
              maxLength={80}
              placeholder={`Opção ${i + 1}`}
              aria-label={`Opção ${i + 1}`}
              onChange={(e) => setOptions(options.map((x, j) => (j === i ? e.target.value : x)))}
              onKeyDown={(e) => {
                if (e.key === "Enter" && i === options.length - 1 && options.length < 10 && o.trim()) setOptions([...options, ""]);
              }}
            />
            {options.length > 2 && (
              <button type="button" onClick={() => setOptions(options.filter((_, j) => j !== i))} aria-label={`Tirar opção ${i + 1}`} className="press grid size-9 place-items-center rounded-[10px] text-oat/45 hover:bg-cocoa-4 hover:text-oat">
                <X className="size-4" />
              </button>
            )}
          </div>
        ))}
        {options.length < 10 && (
          <button type="button" onClick={() => setOptions([...options, ""])} className="press rounded-[10px] px-2 py-1 text-[13.5px] font-semibold text-ember-2 hover:bg-cocoa-3">
            + Outra opção
          </button>
        )}
      </div>
      <div className="mt-4 flex items-center justify-between gap-3">
        <span className="text-[14px] font-medium">Vale marcar várias</span>
        <Toggle checked={multi} onChange={setMulti} label="Vale marcar várias" />
      </div>
      <p className="mb-1.5 mt-3 text-[12.5px] font-semibold text-oat/55">Encerra</p>
      <div className="flex flex-wrap gap-1.5">
        {(
          [
            [null, "Quando eu quiser"],
            [60, "Em 1 hora"],
            [24 * 60, "Em 1 dia"],
            [7 * 24 * 60, "Em 1 semana"],
          ] as const
        ).map(([m, label]) => (
          <button key={label} type="button" className={chip(minutes === m)} onClick={() => setMinutes(m)}>
            {label}
          </button>
        ))}
      </div>
      <div className="mt-5 flex justify-end gap-2">
        <button type="button" onClick={onClose} className="btn-quiet h-10 px-4 text-[14px]">
          Cancelar
        </button>
        <button type="button" disabled={!ok || busy} onClick={() => void create()} className="btn-ember h-10 px-4 text-[14px]">
          Criar votação
        </button>
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* áudio curto                                                         */
/* ------------------------------------------------------------------ */

export const VOICE_PREFIX = "voz-";
export const isVoiceNote = (a: Attachment) => a.mime.startsWith("audio/") && a.name.startsWith(VOICE_PREFIX);
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

/* um áudio por vez: tocar um pausa o outro */
let current: HTMLAudioElement | null = null;
function solo(el: HTMLAudioElement) {
  if (current && current !== el) current.pause();
  current = el;
}

const SPEEDS = [1, 1.25, 1.5, 2];

/** Arquivo de áudio no chat: tocar, andar, velocidade, volume e baixar. */
export function AudioFile({ a, size }: { a: Attachment; size: string }) {
  const audio = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [pos, setPos] = useState(0);
  const [len, setLen] = useState(0);
  const [speed, setSpeed] = useState(1);
  const [vol, setVol] = useState(1);
  const [failed, setFailed] = useState(false);
  const set = (fn: (el: HTMLAudioElement) => void) => audio.current && fn(audio.current);
  return (
    <div className="w-[min(400px,100%)] rounded-[14px] bg-cocoa-2 p-3">
      <div className="flex items-center gap-3">
        <button
          type="button"
          disabled={failed}
          onClick={() => set((el) => (el.paused ? void el.play().catch(() => setFailed(true)) : el.pause()))}
          aria-label={playing ? `Pausar ${a.name}` : `Tocar ${a.name}`}
          className="press grid size-10 shrink-0 place-items-center rounded-full bg-ember text-white disabled:opacity-40"
        >
          {playing ? <Pause className="size-[18px] fill-current" /> : <Play className="ml-0.5 size-[18px] fill-current" />}
        </button>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13.5px] font-semibold" title={a.name}>
            {a.name}
          </p>
          <p className="text-[12px] tabular-nums text-oat/50">{failed ? "Este navegador não toca esse formato." : len ? `${mmss(pos)} de ${mmss(len)}` : size}</p>
        </div>
        <a href={a.url} download={a.name} aria-label={`Baixar ${a.name}`} title="Baixar" className="press grid size-8 shrink-0 place-items-center rounded-full text-oat/50 hover:bg-cocoa-4 hover:text-oat">
          <Download className="size-4" />
        </a>
      </div>
      {!failed && (
        <div className="mt-2.5 flex items-center gap-2.5">
          <Barra
            min={0}
            max={len || 1}
            step={0.1}
            value={Math.min(pos, len || 1)}
            disabled={!len}
            onChange={(e) => {
              const t = Number(e.target.value);
              setPos(t);
              set((el) => (el.currentTime = t));
            }}
            aria-label="Andar no áudio"
            aria-valuetext={`${mmss(pos)} de ${mmss(len)}`}
            className="min-w-0 flex-1"
          />
          <button
            type="button"
            onClick={() => {
              const next = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
              setSpeed(next);
              set((el) => (el.playbackRate = next));
            }}
            aria-label={`Velocidade ${String(speed).replace(".", ",")}`}
            title="Velocidade"
            className="press min-w-[42px] rounded-full bg-cocoa-4 px-2 py-0.5 text-[12px] font-semibold tabular-nums text-oat/75 hover:text-oat"
          >
            {String(speed).replace(".", ",")}×
          </button>
          <button
            type="button"
            onClick={() => {
              const next = vol ? 0 : 1;
              setVol(next);
              set((el) => (el.volume = next));
            }}
            aria-label={vol ? "Tirar o som" : "Voltar o som"}
            className="press grid size-7 place-items-center rounded-full text-oat/55 hover:bg-cocoa-4 hover:text-oat"
          >
            {vol ? <Volume2 className="size-4" /> : <VolumeX className="size-4" />}
          </button>
          <Barra
            min={0}
            max={1}
            step={0.05}
            value={vol}
            onChange={(e) => {
              const v = Number(e.target.value);
              setVol(v);
              set((el) => (el.volume = v));
            }}
            aria-label="Volume"
            className="hidden w-[64px] sm:block"
          />
        </div>
      )}
      <audio
        ref={audio}
        src={a.url}
        preload="metadata"
        onLoadedMetadata={(e) => Number.isFinite(e.currentTarget.duration) && setLen(e.currentTarget.duration)}
        onDurationChange={(e) => Number.isFinite(e.currentTarget.duration) && setLen(e.currentTarget.duration)}
        onTimeUpdate={(e) => setPos(e.currentTarget.currentTime)}
        onPlay={(e) => {
          solo(e.currentTarget);
          setPlaying(true);
        }}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          setPos(0);
        }}
        onError={() => setFailed(true)}
      />
    </div>
  );
}

/** Recado de voz no chat: tocar/pausar, barrinhas que enchem e o tempo. */
export function VoiceNote({ a }: { a: Attachment }) {
  const audio = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [pos, setPos] = useState(0);
  const [len, setLen] = useState(0);
  // barrinhas fixas por arquivo (parecem uma onda, sem precisar decodificar o áudio)
  const bars = useMemo(() => {
    let h = 7;
    for (const ch of a.name) h = (h * 31 + ch.charCodeAt(0)) % 9973;
    return Array.from({ length: 28 }, (_, i) => 0.3 + (((h * (i + 3) * 7919) % 100) / 100) * 0.7);
  }, [a.name]);
  const frac = len ? pos / len : 0;
  return (
    <div className="flex w-[min(320px,100%)] items-center gap-2.5 rounded-full bg-cocoa-2 py-1.5 pl-1.5 pr-3.5">
      <button
        type="button"
        onClick={() => {
          const el = audio.current;
          if (!el) return;
          if (el.paused) void el.play();
          else el.pause();
        }}
        aria-label={playing ? "Pausar áudio" : "Tocar áudio"}
        className="press grid size-9 shrink-0 place-items-center rounded-full bg-ember text-white"
      >
        {playing ? <Pause className="size-4 fill-current" /> : <Play className="ml-0.5 size-4 fill-current" />}
      </button>
      <span
        className="flex h-7 min-w-0 flex-1 cursor-pointer items-center gap-[2px]"
        onClick={(e) => {
          const el = audio.current;
          if (!el || !len) return;
          const r = e.currentTarget.getBoundingClientRect();
          el.currentTime = ((e.clientX - r.left) / r.width) * len;
        }}
        aria-hidden
      >
        {bars.map((v, i) => (
          <span key={i} className={`w-[3px] flex-1 rounded-full ${i / bars.length < frac ? "bg-ember" : "bg-oat/25"}`} style={{ height: `${v * 100}%` }} />
        ))}
      </span>
      <span className="shrink-0 text-[12px] font-semibold tabular-nums text-oat/55">{mmss(playing || pos ? pos : len)}</span>
      <audio
        ref={audio}
        src={a.url}
        preload="metadata"
        onLoadedMetadata={(e) => Number.isFinite(e.currentTarget.duration) && setLen(e.currentTarget.duration)}
        onDurationChange={(e) => Number.isFinite(e.currentTarget.duration) && setLen(e.currentTarget.duration)}
        onTimeUpdate={(e) => setPos(e.currentTarget.currentTime)}
        onPlay={(e) => {
          solo(e.currentTarget);
          setPlaying(true);
        }}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          setPos(0);
        }}
      />
    </div>
  );
}

const MAX_VOICE_SECONDS = 60;

/** Gravador no lugar da caixa de texto. Só envia quando a pessoa toca em Enviar: ao chegar em 1 min a gravação
    para e fica esperando. Desmontar (trocar de canal, cancelar) joga fora e solta o microfone. */
export function VoiceRecorder({ onSend, onCancel }: { onSend: (f: File) => void; onCancel: () => void }) {
  const [secs, setSecs] = useState(0);
  const [error, setError] = useState("");
  const [ready, setReady] = useState<File | null>(null);
  const rec = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const send = useRef(false);
  const onSendRef = useRef(onSend);
  useEffect(() => {
    onSendRef.current = onSend;
  }, [onSend]);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let timer = 0;
    let alive = true;
    const release = () => {
      stream?.getTracks().forEach((t) => t.stop());
      stream = null;
    };
    navigator.mediaDevices
      ?.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
      .then((s) => {
        if (!alive) {
          s.getTracks().forEach((t) => t.stop());
          return;
        }
        stream = s;
        let r: MediaRecorder;
        try {
          const type = ["audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/mp4"].find((t) => MediaRecorder.isTypeSupported(t)) ?? "";
          r = new MediaRecorder(s, type ? { mimeType: type, audioBitsPerSecond: 48_000 } : undefined);
        } catch {
          // o navegador não grava nesse formato: devolve o microfone na hora
          release();
          setError("Este navegador não consegue gravar áudio aqui.");
          return;
        }
        rec.current = r;
        r.onerror = () => {
          window.clearInterval(timer);
          release();
          if (alive) setError("A gravação parou com um erro. Tente de novo.");
        };
        r.ondataavailable = (e) => e.data.size && chunks.current.push(e.data);
        r.onstop = () => {
          window.clearInterval(timer);
          release();
          if (!alive || !chunks.current.length) return;
          const mime = r.mimeType || "audio/webm";
          const ext = mime.includes("mp4") ? "m4a" : mime.includes("ogg") ? "ogg" : "webm";
          const file = new File(chunks.current, `${VOICE_PREFIX}${Date.now()}.${ext}`, { type: mime.split(";")[0] });
          if (send.current) onSendRef.current(file);
          else setReady(file);
        };
        try {
          r.start(250);
        } catch {
          release();
          setError("Não deu para começar a gravar. Tente de novo.");
          return;
        }
        const t0 = Date.now();
        timer = window.setInterval(() => {
          const s2 = Math.min(MAX_VOICE_SECONDS, (Date.now() - t0) / 1000);
          setSecs(s2);
          // chegou no limite: para de gravar e espera a pessoa decidir (nunca envia sozinho)
          if (s2 >= MAX_VOICE_SECONDS && r.state !== "inactive") r.stop();
        }, 200);
      })
      .catch(() => alive && setError("Não deu para usar o microfone. Libere o acesso e tente de novo."));
    return () => {
      alive = false;
      window.clearInterval(timer);
      if (rec.current && rec.current.state !== "inactive") rec.current.stop();
      release();
    };
  }, []);

  if (error) {
    return (
      <div className="flex flex-1 items-center gap-2 px-2 py-2 text-[13.5px] text-oat/60">
        <span className="flex-1">{error}</span>
        <button type="button" onClick={onCancel} className="btn-quiet h-8 px-3 text-[13px]">
          Voltar
        </button>
      </div>
    );
  }
  return (
    <div className="flex flex-1 items-center gap-2 py-1 pl-1">
      <button type="button" onClick={onCancel} aria-label="Jogar o áudio fora" className="press grid size-9 shrink-0 place-items-center rounded-full text-oat/55 hover:bg-cocoa-5 hover:text-rust">
        <Trash2 className="size-[18px]" />
      </button>
      {!ready && <span className="size-2.5 shrink-0 animate-pulse rounded-full bg-rust" aria-hidden />}
      <span className="text-[14px] font-semibold tabular-nums">{mmss(secs)}</span>
      <span className="h-1 min-w-0 flex-1 overflow-hidden rounded-full bg-oat/10">
        <span className={`block h-full ${ready ? "bg-oat/40" : "bg-rust/70"}`} style={{ width: `${Math.min(100, (secs / MAX_VOICE_SECONDS) * 100)}%` }} />
      </span>
      <span className="hidden text-[12px] text-oat/40 sm:inline">{ready ? "chegou em 1 min · enviar?" : "até 1 min"}</span>
      <button
        type="button"
        onClick={() => {
          if (ready) return onSendRef.current(ready);
          send.current = true;
          rec.current?.stop();
        }}
        aria-label="Enviar áudio"
        className="press grid size-9 shrink-0 place-items-center rounded-full bg-ember text-white"
      >
        <Send className="size-4" />
      </button>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* mensagem agendada                                                    */
/* ------------------------------------------------------------------ */

type Scheduled = { id: string; channel_id: string; content: string; send_at: string };

const localInput = (d: Date) => {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};

export function ScheduleDialog({ channelId, text, onClose, onScheduled }: { channelId: string; text: string; onClose: () => void; onScheduled: () => void }) {
  const [content, setContent] = useState(text);
  const [when, setWhen] = useState(() => {
    const d = new Date(Date.now() + 60 * 60 * 1000);
    d.setMinutes(Math.ceil(d.getMinutes() / 5) * 5, 0, 0);
    return localInput(d);
  });
  const [list, setList] = useState<Scheduled[] | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<Scheduled[]>(`/channels/${channelId}/scheduled`).then(setList, () => setList([]));
  }, [channelId]);

  const [lateNow] = useState(() => new Date().getHours() >= 20);
  const pick = (choice: "1h" | "20h" | "amanha") => {
    const d = new Date();
    if (choice === "1h") d.setTime(d.getTime() + 3600_000);
    else {
      if (choice === "amanha") d.setDate(d.getDate() + 1);
      d.setHours(choice === "20h" ? 20 : 9, 0, 0, 0);
    }
    setWhen(localInput(d));
  };
  const chipCls = "press rounded-full bg-cocoa-3 px-3 py-1 text-[13px] font-semibold text-oat/70 hover:bg-cocoa-4";

  async function save() {
    setBusy(true);
    try {
      await api(`/channels/${channelId}/scheduled`, { json: { content: content.trim(), send_at: new Date(when).toISOString() } });
      toast(`Agendada para ${stampOf(new Date(when).toISOString()).toLowerCase()}.`);
      onScheduled();
      onClose();
    } catch (e) {
      toast(errorText(e));
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={onClose} label="Agendar mensagem" className="w-[min(460px,100%)] p-5">
      <p className="font-display text-[20px] font-semibold">Agendar mensagem</p>
      <p className="mb-4 text-[13px] text-oat/50">Ela sai sozinha na hora marcada, em seu nome.</p>
      <textarea className="field min-h-[84px] w-full resize-y py-2.5" value={content} onChange={(e) => setContent(e.target.value)} maxLength={4000} placeholder="O que vai ser enviado" aria-label="Mensagem" autoFocus={!text} />
      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        <button type="button" onClick={() => pick("1h")} className={chipCls}>
          Daqui 1 h
        </button>
        {!lateNow && (
          <button type="button" onClick={() => pick("20h")} className={chipCls}>
            Hoje 20h
          </button>
        )}
        <button type="button" onClick={() => pick("amanha")} className={chipCls}>
          Amanhã 9h
        </button>
        <Quando type="datetime-local" required className="field h-9 min-w-[190px] flex-1 text-[13.5px]" value={when} onChange={(e) => setWhen(e.target.value)} aria-label="Quando enviar" />
      </div>
      <div className="mt-5 flex justify-end gap-2">
        <button type="button" onClick={onClose} className="btn-quiet h-10 px-4 text-[14px]">
          Cancelar
        </button>
        <button type="button" disabled={!content.trim() || !when || busy} onClick={() => void save()} className="btn-ember h-10 px-4 text-[14px]">
          Agendar
        </button>
      </div>
      {!!list?.length && (
        <div className="mt-5 border-t border-oat/[0.06] pt-4">
          <p className="mb-2 text-[12.5px] font-semibold text-oat/55">Já agendadas aqui</p>
          <ul className="space-y-1.5">
            {list.map((s) => (
              <li key={s.id} className="flex items-center gap-2 rounded-[10px] bg-cocoa-3 px-3 py-2">
                <CalendarClock className="size-4 shrink-0 text-oat/45" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13.5px]">{s.content}</span>
                  <span className="block text-[12px] text-oat/45">{stampOf(s.send_at)}</span>
                </span>
                <button
                  type="button"
                  aria-label="Cancelar agendamento"
                  onClick={() =>
                    void api(`/scheduled/${s.id}`, { method: "DELETE" }).then(
                      () => setList((l) => l?.filter((x) => x.id !== s.id) ?? null),
                      (e) => toast(errorText(e)),
                    )
                  }
                  className="press grid size-8 place-items-center rounded-[8px] text-oat/45 hover:bg-cocoa-5 hover:text-rust"
                >
                  <X className="size-4" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* painel lateral: mural de fixadas e busca                             */
/* ------------------------------------------------------------------ */

function Drawer({ title, onClose, children }: { title: React.ReactNode; onClose: () => void; children: React.ReactNode }) {
  return (
    <aside className="pop-in absolute bottom-0 right-0 top-12 z-30 flex w-full flex-col border-l border-cocoa-0/60 bg-cocoa-1 shadow-[-12px_0_30px_rgba(0,0,0,.25)] sm:w-[380px]">
      <header className="flex h-11 shrink-0 items-center gap-2 border-b border-cocoa-0/50 px-4">
        <p className="flex min-w-0 flex-1 items-center gap-2 font-semibold">{title}</p>
        <button type="button" onClick={onClose} aria-label="Fechar" className="press grid size-8 place-items-center rounded-[9px] text-oat/55 hover:bg-cocoa-4 hover:text-oat">
          <X className="size-[18px]" />
        </button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto p-3">{children}</div>
    </aside>
  );
}

export function ResultCard({ m, onJump, extra, words, where }: { m: Message; onJump: () => void; extra?: React.ReactNode; words?: string[]; where?: string }) {
  const a = m.author;
  return (
    <div className="group rounded-[12px] bg-cocoa-2 p-3">
      <div className="mb-1 flex items-center gap-2">
        {a && <Avatar name={a.display_name} avatar={a.avatar} accent={a.accent} size={22} />}
        <span className="min-w-0 truncate text-[13.5px] font-semibold">{a?.display_name ?? "Alguém que saiu"}</span>
        <span className="shrink-0 text-[11.5px] text-oat/40">{stampOf(m.created_at)}</span>
        {where && <span className="min-w-0 truncate text-[11.5px] text-oat/40">· {where}</span>}
        <span className="ml-auto flex shrink-0 items-center gap-1">{extra}</span>
      </div>
      {m.kind === "poll" && m.poll ? (
        <p className="flex items-center gap-1.5 text-[14px] text-oat/80">
          <BarChart3 className="size-4 text-oat/45" /> {m.poll.question}
        </p>
      ) : (
        m.content && <p className="line-clamp-4 whitespace-pre-wrap break-words text-[14px] leading-[1.45] text-oat/85">{highlight(m.content, words)}</p>
      )}
      {m.forward?.text && <p className="mt-1 line-clamp-4 whitespace-pre-wrap break-words border-l-[3px] border-oat/15 pl-2.5 text-[13.5px] leading-[1.45] text-oat/70">{highlight(m.forward.text, words)}</p>}
      {m.attachments.length > 0 && (
        <p className="mt-1 flex items-center gap-1.5 text-[12.5px] text-oat/50">
          {m.attachments.some((x) => x.mime.startsWith("image/")) ? <ImageIcon className="size-3.5" /> : m.attachments.some(isVoiceNote) ? <Mic className="size-3.5" /> : <Link2 className="size-3.5" />}
          {m.attachments.length === 1 ? m.attachments[0].name : `${m.attachments.length} anexos`}
        </p>
      )}
      <button type="button" onClick={onJump} className="link-u mt-1.5 text-[12.5px] font-semibold text-ember-2">
        Ir até a mensagem
      </button>
    </div>
  );
}

function highlight(text: string, words?: string[]): React.ReactNode {
  const ws = (words ?? []).filter((w) => w.length > 1);
  if (!ws.length) return text;
  const re = new RegExp(`(${ws.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "gi");
  return text.split(re).map((part, i) => (i % 2 ? <mark key={i} className="rounded-[3px] bg-honey/30 px-0.5 text-oat">{part}</mark> : part));
}

export function PinsPanel({ channelId, canPin, onClose }: { channelId: string; canPin: boolean; onClose: () => void }) {
  const [pins, setPins] = useState<Message[] | null>(null);
  // as fixadas mudam ao vivo: quando alguém fixa ou desafixa, o canal recebe "message_update"
  const live = useStore((s) => s.messages[channelId]?.items);
  const liveKey = live?.filter((m) => m.pinned).map((m) => m.id).join(",");
  useEffect(() => {
    let alive = true;
    api<Message[]>(`/channels/${channelId}/pins`).then(
      (r) => alive && setPins(r),
      () => alive && setPins([]),
    );
    return () => {
      alive = false;
    };
  }, [channelId, liveKey]);

  const images = (pins ?? []).flatMap((m) => m.attachments.filter((a) => a.mime.startsWith("image/") && !a.sticker).map((a) => ({ m, a })));
  const go = (m: Message) => {
    onClose();
    void jumpToMessage(channelId, m.id);
  };
  const unpin = (m: Message) =>
    void api(`/messages/${m.id}/pin`, { method: "DELETE" }).then(
      () => setPins((p) => p?.filter((x) => x.id !== m.id) ?? null),
      (e) => toast(errorText(e)),
    );

  return (
    <Drawer
      title={
        <>
          <Pin className="size-4 text-oat/50" /> Mural do canal
        </>
      }
      onClose={onClose}
    >
      {pins === null ? (
        <p className="py-8 text-center text-[13px] text-oat/40">Carregando…</p>
      ) : pins.length === 0 ? (
        <div className="px-4 py-10 text-center">
          <Pin className="mx-auto mb-3 size-8 text-oat/20" />
          <p className="font-semibold">Nada fixado ainda</p>
          <p className="mt-1 text-[13px] text-oat/45">{canPin ? "Passe o mouse numa mensagem e toque no alfinete para guardar aqui." : "Quem modera o canal pode fixar mensagens importantes aqui."}</p>
        </div>
      ) : (
        <>
          {images.length > 0 && (
            <div className="mb-3 grid grid-cols-3 gap-1.5">
              {images.slice(0, 9).map(({ m, a }) => (
                <button key={`${m.id}-${a.url}`} type="button" onClick={() => go(m)} className="press aspect-square overflow-hidden rounded-[10px] bg-cocoa-3" title={m.content || a.name}>
                  <img src={a.url} alt={a.name} className="size-full object-cover" loading="lazy" />
                </button>
              ))}
            </div>
          )}
          <div className="space-y-2">
            {pins.map((m) => (
              <ResultCard
                key={m.id}
                m={m}
                onJump={() => go(m)}
                extra={
                  canPin && (
                    <button type="button" onClick={() => unpin(m)} aria-label="Desafixar" title="Desafixar" className="press grid size-7 place-items-center rounded-[8px] text-oat/40 opacity-0 hover:bg-cocoa-4 hover:text-oat focus:opacity-100 group-hover:opacity-100">
                      <PinOff className="size-3.5" />
                    </button>
                  )
                }
              />
            ))}
          </div>
        </>
      )}
    </Drawer>
  );
}

type Has = "" | "link" | "imagem" | "audio" | "arquivo";
const HAS: [Has, string][] = [
  ["link", "Com link"],
  ["imagem", "Com imagem"],
  ["audio", "Com áudio"],
  ["arquivo", "Com arquivo"],
];

export function SearchPanel({ channelId, server, people, onClose }: { channelId: string; server?: Server; people?: User[]; onClose: () => void }) {
  const [q, setQ] = useState("");
  const [has, setHas] = useState<Has>("");
  const [author, setAuthor] = useState("");
  const [after, setAfter] = useState("");
  const [before, setBefore] = useState("");
  const [more, setMore] = useState(false);
  const [res, setRes] = useState<{ key: string; items: Message[] } | null>(null);
  const members = useMemo(
    () =>
      (server?.members.map((m) => ({ id: m.user.id, name: m.nickname || m.user.display_name })) ?? (people ?? []).map((u) => ({ id: u.id, name: u.display_name }))).sort((a, b) =>
        a.name.localeCompare(b.name, "pt-BR"),
      ),
    [server, people],
  );
  const key = JSON.stringify({ q: q.trim(), has, author, after, before });
  const empty = !q.trim() && !has && !author && !after && !before;

  useEffect(() => {
    if (empty) return;
    let alive = true;
    const t = window.setTimeout(() => {
      const params = new URLSearchParams();
      if (q.trim()) params.set("q", q.trim());
      if (has) params.set("has", has);
      if (author) params.set("author", author);
      if (after) params.set("after", after);
      if (before) params.set("before", before);
      api<Message[]>(`/channels/${channelId}/search?${params}`).then(
        (items) => alive && setRes({ key, items }),
        (e) => alive && toast(errorText(e)),
      );
    }, 300);
    return () => {
      alive = false;
      window.clearTimeout(t);
    };
  }, [channelId, key, empty, q, has, author, after, before]);

  const words = q.trim().split(/\s+/);
  const items = !empty && res?.key === key ? res.items : null;
  const chip = (on: boolean) => `press shrink-0 rounded-full px-2.5 py-1 text-[12.5px] font-semibold ${on ? "bg-oat text-cocoa-0" : "bg-cocoa-3 text-oat/70 hover:bg-cocoa-4"}`;

  return (
    <Drawer
      title={
        <>
          <Search className="size-4 text-oat/50" /> Buscar no canal
        </>
      }
      onClose={onClose}
    >
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-oat/35" />
        <input className="field w-full pl-9" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Palavras" aria-label="Buscar mensagens" autoFocus />
      </div>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {HAS.map(([k, label]) => (
          <button key={k} type="button" className={chip(has === k)} onClick={() => setHas(has === k ? "" : k)}>
            {label}
          </button>
        ))}
        <button type="button" className={chip(more || !!author || !!after || !!before)} onClick={() => setMore(!more)}>
          Pessoa e data
        </button>
      </div>
      {more && (
        <div className="mt-2 grid grid-cols-2 gap-1.5">
          <Lista className="field col-span-2 h-10 py-1 text-[13.5px]" value={author} onChange={(e) => setAuthor(e.target.value)} aria-label="De quem">
            <option value="">De qualquer pessoa</option>
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                De {m.name}
              </option>
            ))}
          </Lista>
          <label className="text-[12px] text-oat/50">
            Depois de
            <Quando type="date" aria-label="Depois de" className="field mt-0.5 h-10 w-full text-[13.5px]" value={after} onChange={(e) => setAfter(e.target.value)} />
          </label>
          <label className="text-[12px] text-oat/50">
            Até
            <Quando type="date" aria-label="Até" className="field mt-0.5 h-10 w-full text-[13.5px]" value={before} onChange={(e) => setBefore(e.target.value)} />
          </label>
        </div>
      )}
      <div className="mt-3 space-y-2">
        {empty ? (
          <p className="px-2 py-8 text-center text-[13px] text-oat/40">Escreva uma palavra ou escolha um filtro.</p>
        ) : items === null ? (
          <p className="py-8 text-center text-[13px] text-oat/40">Buscando…</p>
        ) : items.length === 0 ? (
          <p className="py-8 text-center text-[13px] text-oat/45">Nada encontrado.</p>
        ) : (
          <>
            <p className="px-1 text-[12px] text-oat/40">{items.length >= 25 ? "As 25 mais recentes" : items.length === 1 ? "1 mensagem" : `${items.length} mensagens`}</p>
            {items.map((m, i) => (
              <div key={m.id}>
                {(i === 0 || dayOf(items[i - 1].created_at) !== dayOf(m.created_at)) && <p className="mb-1 mt-2 px-1 text-[11.5px] font-semibold text-oat/35">{dayOf(m.created_at)}</p>}
                <ResultCard
                  m={m}
                  words={words}
                  onJump={() => {
                    onClose();
                    void jumpToMessage(channelId, m.id);
                  }}
                />
              </div>
            ))}
          </>
        )}
      </div>
    </Drawer>
  );
}
