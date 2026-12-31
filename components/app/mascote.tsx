"use client";

// Mascote do servidor na tela: na call, na call vazia, nas boas-vindas e na Fantasy.
// O desenho fica em lib/mascote-motor.ts. No celular, em máquina fraca, com "só cores, sem animação" ou sem placa
// de vídeo, ele aparece como imagem parada. Quem escondeu o mascote não carrega nada disto.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { EyeOff } from "lucide-react";
import { useActiveEvent, useDateLive, useEventPrefs } from "@/lib/efeitos";
import { formPoints, hatPoints, loadMascot, pointsFor, pointsOfPixels, rgbOf, toCanvas, useMascotPrefs, type Form, type HatKind } from "@/lib/mascote";
import { Motor } from "@/lib/mascote-motor";
import { headOf, winnerOf, type Pixels } from "@/lib/mascote-pontos";
import { nameInChannel, useStore } from "@/lib/store";
import { toast, useUI } from "@/lib/ui";
import type { Server } from "@/lib/types";
import type { Ranking } from "@/lib/fantasy";
import { pts } from "@/lib/fantasy";
import { Modal, Section, Toggle } from "./bits";
import { useMinigame, type GameView } from "./minigames";

const phone = () => typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches;

/** Chapéu do dia: gorro no Natal, festa no aniversário de alguém da turma ou durante um evento. */
function useHat(server: Server): { kind: HatKind; color: string } | null {
  const xmas = useDateLive("natal");
  const event = useActiveEvent((s) => s.event);
  const bday = server.birthdays_on !== false && !!server.birthdays_today?.length;
  if (xmas) return { kind: "gorro", color: "#d42a2a" };
  if (event) return { kind: "festa", color: event.colors.accent };
  return bday ? { kind: "festa", color: server.accent } : null;
}

interface LookProps {
  size: number;
  accent: string;
  label: string;
  sleeping?: boolean;
  dancing?: boolean;
  /** no lugar dele, uma forma (troféu, contagem) */
  form?: Form | null;
  hat?: { kind: HatKind; color: string } | null;
  /** muda = um pulinho */
  hop?: number;
  /** momento curto: continua mesmo com a janela sem foco */
  always?: boolean;
  className?: string;
}

/** A figura. Recebe o endereço da imagem salva ou os pixels da prévia. */
export function MascoteFigura({ src, pixels, size, accent, label, sleeping = false, dancing = false, form = null, hat = null, hop = 0, always = false, className = "" }: LookProps & { src?: string; pixels?: Pixels }) {
  const weak = useMascotPrefs((s) => s.weak);
  const calm = useEventPrefs((s) => s.calm);
  const [mobile] = useState(phone);
  const [broken, setBroken] = useState(false);
  const still = weak || calm || mobile || broken;
  const ref = useRef<HTMLCanvasElement>(null);
  const motor = useRef<Motor | null>(null);
  const [body, setBody] = useState<Float32Array | null>(null);
  const count = pointsFor(size);
  const preview = useMemo(() => (still && pixels ? toCanvas(pixels).toDataURL() : null), [still, pixels]);

  useEffect(() => {
    if (still) return;
    let alive = true;
    void (pixels ? Promise.resolve(pixels) : loadMascot(src ?? ""))
      .then((px) => alive && setBody(pointsOfPixels(px, count)))
      .catch(() => alive && setBroken(true));
    return () => {
      alive = false;
    };
  }, [src, pixels, count, still]);

  useEffect(() => {
    if (still || !ref.current) return;
    const m = Motor.create(ref.current, { accent: rgbOf(accent), onSlow: () => useMascotPrefs.getState().setWeak() });
    if (!m) {
      useMascotPrefs.getState().setWeak();
      return;
    }
    motor.current = m;
    return () => {
      motor.current = null;
      m.destroy();
    };
  }, [still, accent]);

  useEffect(() => {
    if (body?.length || form) motor.current?.shape(form ? formPoints(form, count, accent) : body!);
  }, [body, form, count, accent, still]);

  const hatKind = hat?.kind;
  const hatColor = hat?.color ?? "";
  useEffect(() => {
    if (!motor.current) return;
    if (!hatKind || form || !body?.length) return motor.current.wear(null);
    const head = headOf(body);
    motor.current.wear({ points: hatPoints(hatKind, Math.round(count / 5), hatColor), x: head.x, y: head.y - 0.1, scale: Math.min(0.42, head.w * 0.55) });
  }, [body, form, hatKind, hatColor, count, still, accent]);

  useEffect(() => {
    const m = motor.current;
    if (!m) return;
    m.sleeping = sleeping;
    m.dancing = dancing;
    m.always = always;
    m.wake();
  }, [sleeping, dancing, always, still, accent]);

  useEffect(() => {
    if (hop) motor.current?.jump();
  }, [hop]);

  if (still)
    return (
      <span role="img" aria-label={label} className={`grid shrink-0 place-items-center ${className}`} style={{ width: size, height: size }}>
        {form ? (
          <span className="font-display font-bold leading-none" style={{ fontSize: size * 0.62 }}>
            {form === "trofeu" ? "🏆" : form}
          </span>
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={preview ?? src} crossOrigin={preview ? undefined : "anonymous"} alt="" draggable={false} className={`max-h-[84%] max-w-[84%] object-contain ${sleeping ? "opacity-70" : ""}`} />
        )}
      </span>
    );
  return <canvas ref={ref} role="img" aria-label={label} className={`shrink-0 ${className}`} style={{ width: size, height: size }} />;
}

/** O mascote deste servidor, se tiver um e a pessoa não escondeu. */
export function useMascot(server: Server | undefined | null) {
  const show = useMascotPrefs((s) => s.show);
  return show ? (server?.mascot ?? null) : null;
}

export function Mascote({ server, ...look }: { server: Server } & Omit<LookProps, "accent" | "label" | "hat">) {
  const mascot = useMascot(server);
  const hat = useHat(server);
  if (!mascot) return null;
  return <MascoteFigura key={mascot.url} src={mascot.url} accent={server.accent} label={`${mascot.name}, mascote de ${server.name}`} hat={hat} {...look} />;
}

/** Call sem ninguém: ele dorme no meio da sala. Passar o mouse acorda. */
export function MascoteDormindo({ server }: { server: Server }) {
  const mascot = useMascot(server);
  const [up, setUp] = useState(false);
  if (!mascot) return null;
  return (
    <div className="mt-2 flex flex-col items-center" onPointerEnter={() => setUp(true)} onPointerLeave={() => setUp(false)}>
      <div className="relative">
        <Mascote server={server} size={220} sleeping={!up} hop={up ? 1 : 0} />
        {!up && (
          <span aria-hidden className="mascote-zzz absolute right-6 top-6 font-display text-[22px] font-bold text-oat/45">
            z<small>z</small>
          </span>
        )}
      </div>
      <p className="text-[13.5px] text-oat/50">{up ? `Oi! Eu sou ${mascot.name}.` : `${mascot.name} dormiu esperando a turma.`}</p>
    </div>
  );
}

/* ------------------------------------------------------------------ na call */

type Moment = { id: number; kind: "conta" | "trofeu" | "acordou"; text: string; ms: number };
const STEP = 1250;

/**
 * Na call ele mora na ponta da barra de botões. Dorme enquanto você está só, acorda quando alguém entra, dança com a
 * música e, na hora do jogo, vai para o meio da tela virar a contagem ou o troféu. Com vídeo ou jogo aberto ele encolhe,
 * para caber na barra e não cobrir os controles.
 */
export function MascoteNaCall({ server, channelId, others, music, small }: { server: Server; channelId: string; others: { id: string; name: string }[]; music: boolean; small: boolean }) {
  const mascot = useMascot(server);
  if (!mascot) return null;
  return <NaCall key={channelId} server={server} name={mascot.name} channelId={channelId} others={others} music={music} small={small} />;
}

function NaCall({ server, name, channelId, others, music, small }: { server: Server; name: string; channelId: string; others: { id: string; name: string }[]; music: boolean; small: boolean }) {
  const [moment, setMoment] = useState<Moment | null>(null);
  const [hop, setHop] = useState(0);
  const n = useRef(0);
  const start = useCallback((kind: Moment["kind"], text: string, ms: number) => setMoment({ id: ++n.current, kind, text, ms }), []);
  useEffect(() => {
    if (!moment) return;
    const t = window.setTimeout(() => setMoment(null), moment.ms);
    return () => window.clearTimeout(t);
  }, [moment]);

  // alguém entrou (quem já estava quando você chegou não conta: a lista da call leva um instante para encher)
  const known = useRef<Set<string> | null>(null);
  const ready = useRef(false);
  useEffect(() => {
    const t = window.setTimeout(() => (ready.current = true), 2500);
    return () => window.clearTimeout(t);
  }, []);
  useEffect(() => {
    const before = known.current;
    known.current = new Set(others.map((o) => o.id));
    const fresh = before && ready.current ? others.filter((o) => !before.has(o.id)) : [];
    if (!fresh.length) return;
    const who = fresh[0].name;
    const t = window.setTimeout(() => {
      setHop((x) => x + 1);
      start("acordou", before!.size === 0 ? `${name} acordou: ${who} entrou na call.` : `${who} entrou na call.`, 4200);
    }, 0);
    return () => window.clearTimeout(t);
  }, [others, name, start]);

  // jogo: contagem quando começa, troféu quando acaba (só o que acontece na sua frente)
  const game = useMinigame(channelId);
  const last = useRef<GameView | null>(null);
  useEffect(() => {
    last.current = game;
  }, [game]);
  useEffect(() => {
    let prev: GameView | null = null;
    const on = (e: Event) => {
      const d = (e as CustomEvent<{ channel_id: string; game: GameView | null }>).detail;
      if (d?.channel_id !== channelId) return;
      const was = prev ?? last.current;
      prev = d.game;
      if (!d.game) return;
      const over = d.game.phase === "end";
      const fresh = !was || was.kind !== d.game.kind || was.phase === "end";
      if (fresh && !over) start("conta", "", STEP * 3);
      else if (!fresh && over) {
        const w = winnerOf(d.game);
        start("trofeu", w ? `${nameInChannel(channelId, w, "Alguém")} venceu!` : "Fim de jogo!", 5200);
      }
    };
    window.addEventListener("cdg:minigame", on);
    return () => window.removeEventListener("cdg:minigame", on);
  }, [channelId, start]);

  const big = moment && moment.kind !== "acordou" ? moment : null;
  const alone = others.length === 0;
  return (
    <>
      <div className="group/m absolute bottom-0 left-3 z-20 hidden lg:block">
        {!big && (
          <>
            <Mascote server={server} size={small ? 76 : 104} sleeping={alone && !music} dancing={music} hop={hop} always={!!moment} className={small ? "-mb-1" : "-mb-2.5"} />
            <button
              type="button"
              onClick={() => {
                useMascotPrefs.getState().setShow(false);
                toast("Mascote escondido só para você. Para ver de novo: Configurações › Aparência.");
              }}
              aria-label={`Esconder ${name}`}
              title={`Esconder ${name} (só para você)`}
              className="press absolute right-0 top-2 grid size-6 place-items-center rounded-full bg-cocoa-0/85 text-oat/60 opacity-0 hover:text-oat focus-visible:opacity-100 group-hover/m:opacity-100"
            >
              <EyeOff className="size-3.5" />
            </button>
          </>
        )}
        {moment?.kind === "acordou" && (
          <p key={moment.id} role="status" className="pop-in pointer-events-none absolute left-[84px] w-max max-w-[260px] rounded-[14px] rounded-bl-[4px] bg-oat px-3 py-1.5 text-[13px] font-semibold text-cocoa-0" style={{ bottom: small ? 40 : 78 }}>
            {moment.text}
          </p>
        )}
      </div>
      {big && <Festa key={big.id} server={server} moment={big} />}
    </>
  );
}

/** O momento grande: contagem ou troféu no meio da call, sem segurar o clique de ninguém. */
function Festa({ server, moment }: { server: Server; moment: Moment }) {
  const [step, setStep] = useState(0);
  useEffect(() => {
    if (moment.kind !== "conta") {
      const t = window.setTimeout(() => setStep(1), 250);
      return () => window.clearTimeout(t);
    }
    const t = window.setInterval(() => setStep((s) => Math.min(2, s + 1)), STEP);
    return () => window.clearInterval(t);
  }, [moment.kind]);
  const form: Form | null = moment.kind === "conta" ? (["3", "2", "1"] as const)[step] : step ? "trofeu" : null;
  return (
    <div className="mascote-festa pointer-events-none absolute inset-x-0 bottom-[68px] top-0 z-20 grid place-items-center" role="status">
      <div className="flex flex-col items-center">
        <Mascote server={server} size={280} form={form} always />
        {moment.text && <p className="pop-in -mt-3 rounded-full bg-cocoa-0/85 px-5 py-2 font-display text-[22px] font-bold">{moment.text}</p>}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ quem acabou de chegar */

const SEEN = "cdg:mascote-oi";

/** Boas-vindas de quem entrou no servidor agora há pouco. Com o guia ligado, quem recebe é o guia. */
export function MascoteBoasVindas({ server }: { server: Server }) {
  const mascot = useMascot(server);
  const meId = useStore((s) => s.me?.id);
  const joined = server.members.find((m) => m.user.id === meId)?.joined_at;
  const busy = useUI((s) => !!s.modal);
  const guided = !!server.guide?.enabled && server.guide.questions.length > 0;
  const has = !!mascot && !guided && server.owner_id !== meId;
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!has || busy || !joined || Date.now() - Date.parse(joined) > 10 * 60_000) return;
    const key = `${SEEN}:${server.id}`;
    try {
      if (localStorage.getItem(key)) return;
      localStorage.setItem(key, "1");
    } catch {
      return;
    }
    const t = window.setTimeout(() => setOpen(true), 0);
    return () => window.clearTimeout(t);
  }, [has, busy, joined, server.id]);
  if (!open || !mascot) return null;
  const close = () => setOpen(false);
  return (
    <Modal open onClose={close} label={`Boas-vindas a ${server.name}`} className="w-[min(420px,100%)]">
      <div className="flex flex-col items-center p-6 text-center">
        <Mascote server={server} size={220} always />
        <h2 className="mt-1 font-display text-[28px] leading-tight">Boas-vindas a {server.name}</h2>
        <p className="mt-2 text-[14.5px] text-oat/70">Eu sou {mascot.name}, mascote daqui. Fica à vontade!</p>
        <button type="button" onClick={close} className="btn-ember mt-5 h-11 px-6 text-[15px]">
          Entrar
        </button>
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ Fantasy */

/** Rodada fechada: ele vira o troféu ao lado de quem mais pontuou. */
export function MascoteDaRodada({ server, data }: { server: Server; data: Ranking }) {
  const mascot = useMascot(server);
  const [won, setWon] = useState(false);
  useEffect(() => {
    const t = window.setTimeout(() => setWon(true), 1500);
    return () => window.clearTimeout(t);
  }, []);
  if (!mascot || data.live || data.shown_round === null) return null;
  const points = (p?: Ranking["people"][number]) => p?.round_points ?? 0;
  const [first, second] = data.people.filter((p) => p.played_round).sort((a, b) => points(b) - points(a));
  if (points(first) <= 0) return null;
  const tie = !!second && points(second) === points(first);
  return (
    <div className="mb-4 flex items-center gap-3 rounded-[14px] bg-cocoa-2 px-3 py-1.5">
      <Mascote server={server} size={104} form={won ? "trofeu" : null} />
      <div className="min-w-0">
        <p className="label text-oat/50">Rodada {data.shown_round}</p>
        <p className="mt-0.5 truncate font-display text-[20px] font-bold leading-tight">{tie ? "Deu empate no topo" : first.team_name || first.user.display_name}</p>
        <p className="text-[13px] text-oat/60">
          {pts(points(first))} pontos. {mascot.name} trouxe o troféu.
        </p>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ Aparência */

export function MascotPrefsSection() {
  const { show, setShow } = useMascotPrefs();
  return (
    <Section title="Mascote" hint="Vale só para você, neste aparelho. Com “Só cores, sem animação” ligado, ele aparece parado.">
      <label className="flex items-center justify-between gap-4 py-1.5">
        <span>
          <span className="block text-[14.5px]">Mostrar o mascote dos servidores</span>
          <span className="text-[12.5px] text-oat/50">Ele aparece na call, nas boas-vindas e na Fantasy.</span>
        </span>
        <Toggle checked={show} onChange={setShow} label="Mostrar o mascote dos servidores" />
      </label>
    </Section>
  );
}

