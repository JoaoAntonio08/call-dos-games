"use client";

// A retrospectiva em cards, um por vez. A do servidor é a mesma para todo mundo; a "sua" só você vê,
// e o último card dela vira imagem se você quiser mostrar.
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, Crown, Download, Send, X } from "lucide-react";
import { api, errorText, upload } from "@/lib/api";
import { cleanTitle, compare, houseCards, longTime, myCards, type CardKind, type Song } from "@/lib/retro-cards";
import { useStore } from "@/lib/store";
import type { Me, Server } from "@/lib/types";
import { toast } from "@/lib/ui";
import { Avatar } from "./bits";
import { Lista } from "./lista";
import type { Retro, Row } from "./retro";

const SECONDS = 7;
/** fundo, tinta, destaque: cada card tem a sua cor chapada */
const INK: Record<CardKind, [string, string, string]> = {
  capa: ["#ff5a36", "#1b0b06", "#ffe9d6"],
  musicas: ["#141414", "#f6f1e7", "#ffcf3f"],
  tempo: ["#ffcf3f", "#1d1602", "#8a3b00"],
  presenca: ["#1f4d3a", "#f1f5e8", "#b9e36b"],
  conversa: ["#f3ead9", "#1c1712", "#d5401f"],
  jogos: ["#2b2f8f", "#f3f1ff", "#ff9d5c"],
  estrela: ["#f7b7c5", "#2a0c14", "#a3123a"],
  "eu-tempo": ["#ffcf3f", "#1d1602", "#8a3b00"],
  "eu-musicas": ["#141414", "#f6f1e7", "#ffcf3f"],
  "eu-permissao": ["#1f4d3a", "#f1f5e8", "#b9e36b"],
  "eu-resumo": ["#ff5a36", "#1b0b06", "#ffe9d6"],
};
const thumb = (id: string) => `https://i.ytimg.com/vi/${encodeURIComponent(id)}/hqdefault.jpg`;

export function RetroCards({ data, server, month, mine, onClose, onChanged }: { data: Retro; server: Server; month: string; mine: boolean; onClose: () => void; onChanged: () => void }) {
  // a lista é decidida ao abrir: ligar a contagem no meio não troca os cards debaixo do dedo
  const [cards] = useState(() => (mine ? myCards(data) : houseCards(data)));
  const [at, setAt] = useState(0);
  const [held, setHeld] = useState(false);
  const [calm] = useState(() => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const box = useRef<HTMLDivElement>(null);
  const kind = cards[at];
  const last = at === cards.length - 1;
  // card com botão espera a pessoa
  const waits = calm || last || kind === "eu-permissao";
  const go = useCallback((d: number) => setAt((n) => Math.max(0, Math.min(cards.length - 1, n + d))), [cards.length]);

  useEffect(() => {
    box.current?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowRight") go(1);
      else if (e.key === "ArrowLeft") go(-1);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [go, onClose]);

  if (!kind) return null;
  const [bg, ink, hot] = INK[kind];
  return createPortal(
    <div className="fixed inset-0 z-50 grid place-items-center bg-cocoa-0/90 sm:p-4">
      <button type="button" className="absolute inset-0 cursor-default" onClick={onClose} tabIndex={-1} aria-label="Fechar" />
      <div className="relative flex items-center gap-4">
        <Arrow side="left" off={at === 0} onClick={() => go(-1)} />
        <div
          ref={box}
          tabIndex={-1}
          role="dialog"
          aria-modal="true"
          aria-label={mine ? "Sua retrospectiva" : `Retrospectiva de ${server.name}`}
          className="retro-card relative h-dvh w-screen overflow-hidden outline-none sm:h-[min(800px,92dvh)] sm:w-[min(450px,51.75dvh)] sm:rounded-[22px]"
          style={{ background: bg, color: ink, "--hot": hot, "--ink": ink, outline: "none" } as React.CSSProperties}
          onPointerDown={() => setHeld(true)}
          onPointerUp={() => setHeld(false)}
          onPointerLeave={() => setHeld(false)}
          onPointerCancel={() => setHeld(false)}
        >
          <div className="absolute inset-x-4 top-4 z-20 flex gap-1" aria-hidden>
            {cards.map((k, i) => (
              <span key={k} className="h-[3px] flex-1 overflow-hidden rounded-full" style={{ background: `color-mix(in srgb, ${ink} 25%, transparent)` }}>
                {i <= at && (
                  <span
                    key={i === at ? `agora-${at}` : "foi"}
                    className="block h-full origin-left"
                    style={{ background: ink, animation: i === at && !waits ? `retro-bar ${SECONDS}s linear forwards` : undefined, animationPlayState: held ? "paused" : "running" }}
                    onAnimationEnd={i === at ? () => go(1) : undefined}
                  />
                )}
              </span>
            ))}
          </div>
          <button type="button" onClick={onClose} className="press absolute right-3 top-7 z-20 rounded-full p-2" aria-label="Fechar">
            <X className="size-5" />
          </button>
          {/* tocar na beirada volta ou avança */}
          <button type="button" tabIndex={-1} aria-hidden onClick={() => go(-1)} className="absolute inset-y-16 left-0 z-10 w-1/4" />
          {!last && <button type="button" tabIndex={-1} aria-hidden onClick={() => go(1)} className="absolute inset-y-16 right-0 z-10 w-1/3" />}
          <div key={kind} className="absolute inset-0 flex flex-col px-7 pb-9 pt-16" aria-live="polite">
            <Face kind={kind} data={data} server={server} month={month} mine={mine} onChanged={onChanged} />
          </div>
        </div>
        <Arrow side="right" off={last} onClick={() => go(1)} />
      </div>
    </div>,
    document.body,
  );
}

function Arrow({ side, off, onClick }: { side: "left" | "right"; off: boolean; onClick: () => void }) {
  return (
    <button type="button" disabled={off} onClick={onClick} aria-label={side === "left" ? "Card anterior" : "Próximo card"} className="press hidden size-11 place-items-center rounded-full bg-oat/10 text-oat hover:bg-oat/20 disabled:opacity-20 sm:grid">
      {side === "left" ? <ChevronLeft className="size-6" /> : <ChevronRight className="size-6" />}
    </button>
  );
}

const Say = ({ children, i = 0, className = "" }: { children: React.ReactNode; i?: number; className?: string }) => (
  <div className={`retro-in ${className}`} style={{ animationDelay: `${0.08 + i * 0.11}s` }}>
    {children}
  </div>
);
const TITLE = "font-display text-[34px] font-bold leading-[1.02] tracking-[-0.02em] [text-wrap:balance]";
const HUGE = "font-display font-extrabold leading-[0.82] tracking-[-0.05em]";

function Face({ kind, data, server, month, mine, onChanged }: { kind: CardKind; data: Retro; server: Server; month: string; mine: boolean; onChanged: () => void }) {
  const [name, year] = month.split(" de ");
  switch (kind) {
    case "capa":
      return (
        <>
          <Say className="mt-auto text-[17px] font-semibold">{mine ? "Só você vê isto" : server.name}</Say>
          <Say i={1} className={`${HUGE} mt-3 -ml-1`}>
            <span style={{ fontSize: name.length > 7 ? 76 : 104 }}>{name}</span>
          </Say>
          <Say i={2} className="mt-5 flex items-baseline gap-3 text-[19px] font-semibold">
            {year}
            <span className="h-[3px] flex-1 self-center" style={{ background: "var(--ink)" }} />
            {mine ? "do seu jeito" : "da turma"}
          </Say>
          <Faces rows={mine ? [] : data.call} />
        </>
      );
    case "tempo":
      return <BigTime title="A turma ficou em call" seconds={data.call_total} />;
    case "eu-tempo":
      return <BigTime title="Você ficou em call" seconds={data.me.call_seconds} extra={place(data.call, data)} />;
    case "musicas":
      return <Songs title="O que não saiu da call" songs={data.songs} />;
    case "eu-musicas":
      return <Songs title="O que você mais ouviu" songs={data.me.songs ?? []} />;
    case "presenca":
      return <Podium title="Já moram na call" rows={data.call} fmt={longTime} />;
    case "jogos":
      return <Podium title="Ninguém ganhou mais nos minigames" rows={data.games} fmt={(n) => `${n} ${n === 1 ? "vitória" : "vitórias"}`} />;
    case "conversa":
      return (
        <>
          <Say className={TITLE}>{data.messages.total >= 300 ? "O chat não parou" : "O chat, sem pressa"}</Say>
          <Say i={1} className={`${HUGE} mt-auto`}>
            <span style={{ fontSize: data.messages.total > 9999 ? 92 : 124, color: "var(--hot)" }}>{data.messages.total.toLocaleString("pt-BR")}</span>
          </Say>
          <Say i={2} className="mt-4 text-[19px] font-semibold">
            mensagens nos canais abertos{data.messages.top[0] ? `. ${data.messages.top[0].user.display_name} mandou ${data.messages.top[0].value.toLocaleString("pt-BR")}.` : "."}
          </Say>
          {data.emojis.length > 0 && (
            <Say i={3} className="mt-7 flex items-end gap-3">
              {data.emojis.slice(0, 4).map((e, i) => (
                <span key={e.emoji} style={{ fontSize: 58 - i * 11 }} className="leading-none">
                  {e.emoji}
                </span>
              ))}
            </Say>
          )}
        </>
      );
    case "estrela": {
      const s = data.star!;
      return (
        <>
          <Say className={TITLE}>A mensagem do mês</Say>
          <Say i={1} className="my-auto">
            <p className="line-clamp-[9] font-display text-[26px] font-semibold leading-[1.2] [overflow-wrap:anywhere]">{s.content || "Foi uma imagem. Tinha que estar lá."}</p>
          </Say>
          <Say i={2} className="flex items-center gap-3">
            <Avatar name={s.user!.display_name} avatar={s.user!.avatar ?? null} size={46} />
            <span className="min-w-0 flex-1 truncate text-[17px] font-semibold">{s.user!.display_name}</span>
            <span className="text-[15px] font-semibold" style={{ color: "var(--hot)" }}>
              {s.value} {s.value === 1 ? "reação" : "reações"}
            </span>
          </Say>
        </>
      );
    }
    case "eu-permissao":
      return <Allow onChanged={onChanged} />;
    case "eu-resumo":
      return <Summary data={data} server={server} month={month} />;
  }
}

function place(rows: Row[], data: Retro): string {
  const i = rows.findIndex((r) => r.value === data.me.call_seconds);
  return i === 0 ? "Ninguém ficou mais que você." : i > 0 ? `Você foi a ${i + 1}ª pessoa que mais ficou.` : "";
}

function Faces({ rows }: { rows: Row[] }) {
  return (
    <Say i={3} className="mb-auto mt-8 flex h-12 -space-x-2.5">
      {rows.map((r) => (
        <span key={r.user.id} className="rounded-full" style={{ boxShadow: "0 0 0 3px #ff5a36" }}>
          <Avatar name={r.user.display_name} avatar={r.user.avatar ?? null} accent={r.user.accent} size={48} />
        </span>
      ))}
    </Say>
  );
}

function BigTime({ title, seconds, extra }: { title: string; seconds: number; extra?: string }) {
  const h = seconds >= 3600;
  const n = Math.round(seconds / (h ? 3600 : 60));
  return (
    <>
      <Say className={TITLE}>{title}</Say>
      <Say i={1} className={`${HUGE} mt-auto -ml-1.5`}>
        <span style={{ fontSize: n > 999 ? 150 : 210 }}>{n}</span>
      </Say>
      <Say i={2} className="mt-5 font-display text-[40px] font-bold leading-none">
        {h ? (n === 1 ? "hora" : "horas") : "minutos"}
      </Say>
      <Say i={3} className="mb-auto mt-6 text-[19px] font-semibold leading-snug">
        {compare(seconds)} {extra}
      </Say>
    </>
  );
}

function Songs({ title, songs }: { title: string; songs: Song[] }) {
  const [first, ...rest] = songs;
  return (
    <>
      <Say className={`${TITLE} pr-8`}>{title}</Say>
      <Say i={1} className="mt-6">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={thumb(first.video_id)} alt="" className="aspect-video w-full rounded-[6px] bg-white/10 object-cover" />
        <p className="mt-4 line-clamp-2 font-display text-[27px] font-bold leading-[1.08]" style={{ color: "var(--hot)" }}>
          {cleanTitle(first.title)}
        </p>
        <p className="mt-1 truncate text-[15px] font-medium opacity-70">
          {first.author} · tocou {first.value === 1 ? "uma vez" : `${first.value} vezes`}
        </p>
      </Say>
      <ol className="mt-auto space-y-3">
        {rest.map((s, i) => (
          <li key={s.video_id} className="retro-in flex items-center gap-3" style={{ animationDelay: `${0.35 + i * 0.09}s` }}>
            <span className="w-5 font-display text-[22px] font-bold tabular-nums">{i + 2}</span>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={thumb(s.video_id)} alt="" className="size-11 shrink-0 rounded-[4px] bg-white/10 object-cover" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[15.5px] font-semibold">{cleanTitle(s.title)}</span>
              <span className="block truncate text-[13px] opacity-60">{s.author}</span>
            </span>
            <span className="text-[14px] font-semibold tabular-nums opacity-70">{s.value}×</span>
          </li>
        ))}
      </ol>
    </>
  );
}

function Podium({ title, rows, fmt }: { title: string; rows: Row[]; fmt: (n: number) => string }) {
  const [first, ...rest] = rows;
  return (
    <>
      <Say className={`${TITLE} pr-8`}>{title}</Say>
      <Say i={1} className="my-auto">
        <div className="relative w-fit">
          <Avatar name={first.user.display_name} avatar={first.user.avatar ?? null} accent={first.user.accent} size={148} />
          <Crown className="absolute -right-3 -top-5 size-14 rotate-[18deg]" style={{ color: "var(--hot)", fill: "var(--hot)" }} aria-hidden />
        </div>
        <p className="mt-5 truncate font-display text-[36px] font-bold leading-none">{first.user.display_name}</p>
        <p className="mt-2 text-[19px] font-semibold" style={{ color: "var(--hot)" }}>
          {fmt(first.value)}
        </p>
      </Say>
      <ol className="space-y-2.5">
        {rest.slice(0, 4).map((r, i) => (
          <li key={r.user.id} className="retro-in flex items-center gap-3" style={{ animationDelay: `${0.35 + i * 0.09}s` }}>
            <span className="w-5 font-display text-[22px] font-bold tabular-nums">{i + 2}</span>
            <Avatar name={r.user.display_name} avatar={r.user.avatar ?? null} accent={r.user.accent} size={34} />
            <span className="min-w-0 flex-1 truncate text-[16px] font-semibold">{r.user.display_name}</span>
            <span className="text-[14px] font-semibold tabular-nums opacity-75">{fmt(r.value)}</span>
          </li>
        ))}
      </ol>
    </>
  );
}

function Allow({ onChanged }: { onChanged: () => void }) {
  const [state, setState] = useState<"ask" | "busy" | "on">("ask");
  const turnOn = async () => {
    setState("busy");
    try {
      const me = await api<Me>("/me", { method: "PATCH", json: { count_songs: true } });
      useStore.setState({ me });
      setState("on");
      onChanged();
    } catch (e) {
      toast(errorText(e));
      setState("ask");
    }
  };
  return (
    <>
      <Say className={`${TITLE} mt-auto`}>{state === "on" ? "Pronto. Daqui para a frente eu conto." : "E as músicas que você mais ouviu?"}</Say>
      <Say i={1} className="mt-5 text-[17px] font-medium leading-snug opacity-85">
        {state === "on"
          ? "Dá para desligar quando quiser em Configurações, Notificações. Desligar apaga a conta."
          : "Eu não sei, porque não conto sem você deixar. Se ligar, anoto as músicas que tocam enquanto você está ouvindo a call. Só você vê a lista."}
      </Say>
      {state !== "on" && (
        <Say i={2} className="relative z-20 mb-auto mt-7">
          <button type="button" disabled={state === "busy"} onClick={() => void turnOn()} className="press rounded-full px-6 py-3 text-[16px] font-bold" style={{ background: "var(--hot)", color: "#14301f" }}>
            Contar as minhas
          </button>
        </Say>
      )}
      {state === "on" && <span className="mb-auto" />}
    </>
  );
}

function lines(d: Retro): [string, string][] {
  const m = d.me;
  const all: [string, string, boolean][] = [
    ["em call", longTime(m.call_seconds), m.call_seconds >= 60],
    ["mensagens", m.messages.toLocaleString("pt-BR"), m.messages > 0],
    ["transmitindo", longTime(m.share_seconds), m.share_seconds >= 60],
    ["vitórias", String(m.games_won), m.games_won > 0],
    ["assistindo", longTime(m.watch_seconds), m.watch_seconds >= 60],
  ];
  return all.filter((x) => x[2]).slice(0, 4).map(([a, b]) => [a, b]);
}

function Summary({ data, server, month }: { data: Retro; server: Server; month: string }) {
  const me = useStore((s) => s.me);
  const texts = server.channels.filter((c) => c.type === "text");
  const [where, setWhere] = useState(texts[0]?.id ?? "");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const top = data.me.songs?.[0];

  const picture = async () => {
    const blob = await paint(data, month, server.name, me?.display_name ?? "");
    return new File([blob], `retrospectiva-${data.month}.png`, { type: "image/png" });
  };
  const run = async (job: (f: File) => Promise<void>) => {
    setBusy(true);
    try {
      await job(await picture());
    } catch (e) {
      toast(errorText(e));
    }
    setBusy(false);
  };
  const save = () =>
    run(async (f) => {
      const url = URL.createObjectURL(f);
      const a = document.createElement("a");
      a.href = url;
      a.download = f.name;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    });
  const send = () =>
    run(async (f) => {
      const up = await upload<{ id: string }>("/files", f);
      await api(`/channels/${where}/messages`, { json: { content: "", attachment_ids: [up.id] } });
      setSent(true);
    });

  return (
    <>
      <Say className={TITLE}>Seu mês, em resumo</Say>
      <Say i={1} className="my-auto grid grid-cols-2 gap-x-4 gap-y-7">
        {lines(data).map(([label, value]) => (
          <div key={label}>
            <p className="font-display text-[38px] font-extrabold leading-none tracking-[-0.03em]">{value}</p>
            <p className="mt-1.5 text-[15px] font-semibold opacity-75">{label}</p>
          </div>
        ))}
        {top && (
          <div className="col-span-2 border-t-[3px] pt-4" style={{ borderColor: "var(--ink)" }}>
            <p className="text-[15px] font-semibold opacity-75">a que mais tocou</p>
            <p className="mt-1 line-clamp-2 font-display text-[24px] font-bold leading-[1.1]">{cleanTitle(top.title)}</p>
          </div>
        )}
      </Say>
      <Say i={2} className="relative z-20 rounded-[16px] bg-[#1b0b06] p-3 text-[#ffe9d6]">
        {sent ? (
          <p className="px-1 py-2 text-[15px] font-semibold">Foi para #{texts.find((c) => c.id === where)?.name}.</p>
        ) : (
          <>
            <p className="px-1 text-[13.5px] opacity-75">Só sai daqui se você mandar. Vai como imagem, com estes números.</p>
            <div className="mt-2.5 flex items-center gap-2">
              {texts.length > 0 && (
                <>
                  <Lista className="field h-10 min-w-0 flex-1 py-0 text-[14px]" value={where} onChange={(e) => setWhere(e.target.value)} aria-label="Mandar em qual canal">
                    {texts.map((c) => (
                      <option key={c.id} value={c.id}>
                        #{c.name}
                      </option>
                    ))}
                  </Lista>
                  <button type="button" disabled={busy} onClick={() => void send()} className="press inline-flex h-10 items-center gap-1.5 rounded-[12px] bg-[#ff5a36] px-3.5 text-[14px] font-bold text-[#1b0b06] disabled:opacity-60">
                    <Send className="size-4" /> Mandar
                  </button>
                </>
              )}
              <button type="button" disabled={busy} onClick={() => void save()} className="press grid size-10 shrink-0 place-items-center rounded-[12px] bg-[#ffe9d6]/15" aria-label="Baixar a imagem" title="Baixar a imagem">
                <Download className="size-[18px]" />
              </button>
            </div>
          </>
        )}
      </Say>
    </>
  );
}

/** O resumo em imagem (1080×1350). Só texto: capa de vídeo de outro site não entra no desenho. */
async function paint(d: Retro, month: string, house: string, who: string): Promise<Blob> {
  await document.fonts.ready;
  const c = document.createElement("canvas");
  c.width = 1080;
  c.height = 1350;
  const g = c.getContext("2d")!;
  const css = getComputedStyle(document.body);
  const display = css.getPropertyValue("--font-bricolage").trim() || "sans-serif";
  const text = css.getPropertyValue("--font-figtree").trim() || "sans-serif";
  const put = (s: string, x: number, y: number, size: number, weight = 800, font = display, alpha = 1) => {
    g.globalAlpha = alpha;
    let px = size;
    do g.font = `${weight} ${px}px ${font}`;
    while (g.measureText(s).width > 1080 - x - 80 && (px -= 4) > 24);
    g.fillText(s, x, y);
    g.globalAlpha = 1;
  };
  g.fillStyle = "#ff5a36";
  g.fillRect(0, 0, 1080, 1350);
  g.fillStyle = "#1b0b06";
  put(who, 80, 140, 46, 700, text);
  put(month.split(" de ")[0], 72, 330, 200);
  g.fillRect(80, 400, 920, 8);
  lines(d).forEach(([label, value], i) => {
    const x = 80 + (i % 2) * 480;
    const y = 560 + Math.floor(i / 2) * 210;
    g.font = `800 104px ${display}`;
    g.fillText(value, x, y);
    put(label, x, y + 54, 36, 600, text, 0.75);
  });
  const top = d.me.songs?.[0];
  if (top) {
    put("a que mais tocou", 80, 1010, 36, 600, text, 0.75);
    put(cleanTitle(top.title), 80, 1082, 68, 700);
    put(top.author, 80, 1136, 36, 600, text, 0.75);
  }
  put(`${house} · ${month.split(" de ")[1]}`, 80, 1262, 38, 700, text);
  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("Não consegui montar a imagem."))), "image/png"));
}
