"use client";

// Efeitos dos eventos temáticos (a lista e as preferências ficam em lib/efeitos.ts).
// Tudo aqui é por cima do app: um canvas que não pega clique, a faixa no topo e o aviso "Evento X começou".
// Se a pessoa desligou o evento (ou ele não está valendo), nada disto aparece nem roda.
import { useEffect, useMemo, useRef, useState } from "react";
import { X } from "lucide-react";
import { lighter } from "@/lib/aparencia";
import { EFFECTS, liveEffects, pickEvent, useActiveEvent, useEventPrefs, type EffectId, type ThemedEvent } from "@/lib/efeitos";
import { Section, Toggle } from "./bits";

/* ------------------------------------------------------------------ partículas de uma vez (faíscas, pó, confete) */

interface Bit {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  size: number;
  color: string;
  kind: "dot" | "rect" | "spark";
  spin: number;
  rot: number;
  drag: number;
  grav: number;
}

let burstCanvas: HTMLCanvasElement | null = null;
let bits: Bit[] = [];
let raf = 0;

function ensureCanvas() {
  if (burstCanvas && document.body.contains(burstCanvas)) return burstCanvas;
  burstCanvas = document.createElement("canvas");
  burstCanvas.className = "fx-canvas";
  burstCanvas.setAttribute("aria-hidden", "true");
  document.body.appendChild(burstCanvas);
  return burstCanvas;
}

function tick() {
  const c = ensureCanvas();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  if (c.width !== innerWidth * dpr || c.height !== innerHeight * dpr) {
    c.width = innerWidth * dpr;
    c.height = innerHeight * dpr;
  }
  const g = c.getContext("2d")!;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, innerWidth, innerHeight);
  bits = bits.filter((b) => b.life < b.max);
  for (const b of bits) {
    b.life++;
    b.vx *= b.drag;
    b.vy = b.vy * b.drag + b.grav;
    b.x += b.vx;
    b.y += b.vy;
    b.rot += b.spin;
    const a = 1 - b.life / b.max;
    g.globalAlpha = Math.max(0, a);
    g.fillStyle = b.color;
    if (b.kind === "rect") {
      g.save();
      g.translate(b.x, b.y);
      g.rotate(b.rot);
      g.fillRect(-b.size / 2, -b.size / 4, b.size, b.size / 2);
      g.restore();
    } else if (b.kind === "spark") {
      g.strokeStyle = b.color;
      g.lineWidth = b.size;
      g.beginPath();
      g.moveTo(b.x, b.y);
      g.lineTo(b.x - b.vx * 2.5, b.y - b.vy * 2.5);
      g.stroke();
    } else {
      g.beginPath();
      g.arc(b.x, b.y, b.size, 0, Math.PI * 2);
      g.fill();
    }
  }
  g.globalAlpha = 1;
  if (bits.length) raf = requestAnimationFrame(tick);
  else {
    raf = 0;
    g.clearRect(0, 0, innerWidth, innerHeight);
  }
}

function add(list: Bit[]) {
  // teto para nunca pesar (uma conversa animada apagando muita coisa não trava o app)
  bits = [...bits, ...list].slice(-900);
  if (!raf) raf = requestAnimationFrame(tick);
}

const rnd = (a: number, b: number) => a + Math.random() * (b - a);

/** Faíscas saindo de um ponto (ao mandar mensagem). */
export function sparks(x: number, y: number, colors: string[]) {
  add(
    Array.from({ length: 22 }, () => {
      const ang = rnd(-Math.PI * 0.95, -Math.PI * 0.05);
      const sp = rnd(2.5, 6.5);
      return { x, y, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, life: 0, max: rnd(26, 44), size: rnd(1.2, 2.2), color: colors[(Math.random() * colors.length) | 0], kind: "spark", spin: 0, rot: 0, drag: 0.93, grav: 0.12 };
    }),
  );
}

/** Chuva de confete do topo. */
export function confetti(colors: string[]) {
  add(
    Array.from({ length: 140 }, () => ({
      x: rnd(0, innerWidth),
      y: rnd(-120, -10),
      vx: rnd(-1.2, 1.2),
      vy: rnd(1.5, 4),
      life: 0,
      max: rnd(140, 220),
      size: rnd(6, 10),
      color: colors[(Math.random() * colors.length) | 0],
      kind: "rect" as const,
      spin: rnd(-0.2, 0.2),
      rot: rnd(0, 6),
      drag: 0.995,
      grav: 0.03,
    })),
  );
}

/** A mensagem se desfaz em pó: uma cópia dela some aos poucos da esquerda para a direita, soltando grãos. */
export function dust(el: HTMLElement, colors: string[]) {
  const r = el.getBoundingClientRect();
  if (!r.width || !r.height || r.bottom < 0 || r.top > innerHeight) return;
  const ghost = el.cloneNode(true) as HTMLElement;
  ghost.removeAttribute("id");
  ghost.classList.add("fx-dust");
  ghost.setAttribute("aria-hidden", "true");
  Object.assign(ghost.style, { position: "fixed", left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, margin: "0", pointerEvents: "none", zIndex: "70" });
  document.body.appendChild(ghost);
  window.setTimeout(() => ghost.remove(), 1500);
  const tones = [...colors, "#b9b3a8", "#8d877c"];
  const n = Math.min(160, Math.round((r.width * r.height) / 140));
  add(
    Array.from({ length: n }, () => {
      const fx = Math.random();
      return {
        x: r.left + fx * r.width,
        y: r.top + rnd(0, r.height),
        vx: rnd(0.4, 2.2),
        vy: rnd(-1.4, -0.2),
        // os grãos da esquerda saem primeiro, como a cópia que some
        life: -Math.round(fx * 34),
        max: rnd(38, 64),
        size: rnd(0.8, 1.9),
        color: tones[(Math.random() * tones.length) | 0],
        kind: "dot" as const,
        spin: 0,
        rot: 0,
        drag: 0.985,
        grav: -0.01,
      };
    }),
  );
}

/* ------------------------------------------------------------------ ambiente (neve, corações, névoa, brasas) */

function Ambient({ kind, colors }: { kind: EffectId; colors: string[] }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const g = c.getContext("2d")!;
    let w = 0;
    let h = 0;
    const fit = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      w = innerWidth;
      h = innerHeight;
      c.width = w * dpr;
      c.height = h * dpr;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    fit();
    window.addEventListener("resize", fit);
    // poucos e devagar: é enfeite, não pode tirar atenção da conversa
    const count = kind === "nevoa" ? 9 : kind === "coracoes" ? 14 : 34;
    const make = (fresh: boolean) => {
      // neve e brasas ficam mais nas bordas, para não passar por cima do texto
      const edge = Math.random() < 0.5 ? rnd(0, 0.18) : rnd(0.82, 1);
      const x = (kind === "nevoa" ? Math.random() : edge) * w;
      const up = kind === "coracoes" || kind === "brasas";
      return {
        x,
        y: kind === "nevoa" ? h - rnd(10, 120) : fresh ? rnd(0, h) : up ? h + 10 : -10,
        s: kind === "nevoa" ? rnd(90, 200) : kind === "coracoes" ? rnd(9, 14) : rnd(1.2, 3),
        v: kind === "nevoa" ? rnd(0.08, 0.25) : rnd(0.25, 0.8) * (up ? -1 : 1),
        p: rnd(0, Math.PI * 2),
        color: colors[(Math.random() * colors.length) | 0],
      };
    };
    let list = Array.from({ length: count }, () => make(true));
    let frame = 0;
    let t = 0;
    const draw = () => {
      frame = requestAnimationFrame(draw);
      if (document.hidden) return;
      t += 1;
      g.clearRect(0, 0, w, h);
      list = list.map((q) => {
        if (kind === "nevoa") {
          q.x += q.v;
          if (q.x - q.s > w) q.x = -q.s;
        } else {
          q.y += q.v;
          q.x += Math.sin(t / 60 + q.p) * 0.3;
        }
        return q.y < -20 || q.y > h + 20 ? make(false) : q;
      });
      for (const q of list) {
        if (kind === "nevoa") {
          const grd = g.createRadialGradient(q.x, q.y, 0, q.x, q.y, q.s);
          grd.addColorStop(0, "rgba(200,205,215,0.07)");
          grd.addColorStop(1, "rgba(200,205,215,0)");
          g.fillStyle = grd;
          g.fillRect(q.x - q.s, q.y - q.s, q.s * 2, q.s * 2);
        } else if (kind === "coracoes") {
          g.globalAlpha = 0.45;
          g.fillStyle = q.color;
          g.font = `${q.s}px system-ui`;
          g.fillText("♥", q.x, q.y);
          g.globalAlpha = 1;
        } else {
          g.globalAlpha = kind === "brasas" ? 0.75 : 0.6;
          g.fillStyle = kind === "neve" ? "#ffffff" : q.color;
          g.beginPath();
          g.arc(q.x, q.y, q.s, 0, Math.PI * 2);
          g.fill();
          g.globalAlpha = 1;
        }
      }
    };
    draw();
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", fit);
    };
  }, [kind, colors]);
  return <canvas ref={ref} className="fx-ambient" aria-hidden />;
}

/* ------------------------------------------------------------------ a camada do evento */

const colorsOf = (ev: ThemedEvent) => [ev.colors.accent, ev.colors.tint, ev.colors.second ?? lighter(ev.colors.accent)];

/** Escolhe o evento da tela (dos que estão valendo e a pessoa não desligou) e liga os efeitos dele. */
export function EventLayer({ events }: { events: ThemedEvent[] }) {
  const prefs = useEventPrefs();
  const ev = pickEvent(events, prefs);
  const evKey = ev?.id ?? "";
  const effects = liveEffects(ev, prefs.calm);
  const effKey = [...effects].sort().join(",");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const colors = useMemo(() => (ev ? colorsOf(ev) : []), [evKey]);

  useEffect(() => {
    useActiveEvent.setState({ event: ev, effects: liveEffects(ev, prefs.calm) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [evKey, effKey]);

  // cores do evento: destaque e vidro do app (some sozinho quando o evento acaba ou é desligado)
  useEffect(() => {
    const root = document.documentElement;
    if (!ev || !effects.has("cores")) return;
    root.dataset.event = ev.id;
    root.style.setProperty("--event-accent", ev.colors.accent);
    root.style.setProperty("--event-tint", ev.colors.tint);
    root.style.setProperty("--event-second", ev.colors.second ?? lighter(ev.colors.accent));
    return () => {
      delete root.dataset.event;
      for (const k of ["--event-accent", "--event-tint", "--event-second"]) root.style.removeProperty(k);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [evKey, effKey]);
  useEffect(() => {
    const root = document.documentElement;
    if (ev && effects.has("nome")) root.dataset.eventName = "1";
    return () => {
      delete root.dataset.eventName;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [evKey, effKey]);

  // ações: mensagem apagada vira pó, mensagem mandada solta faíscas
  useEffect(() => {
    if (!ev) return;
    const cols = colorsOf(ev);
    const onDelete = (e: Event) => {
      if (!useActiveEvent.getState().effects.has("po")) return;
      const el = document.getElementById(`m-${(e as CustomEvent<string>).detail}`);
      if (el) dust(el, cols);
    };
    const onSent = (e: Event) => {
      if (!useActiveEvent.getState().effects.has("faiscas")) return;
      const r = (e as CustomEvent<DOMRect | null>).detail;
      if (r) sparks(r.left + Math.min(r.width - 30, 60), r.top + 4, cols);
    };
    window.addEventListener("cdg:before-delete", onDelete);
    window.addEventListener("cdg:sent", onSent);
    return () => {
      window.removeEventListener("cdg:before-delete", onDelete);
      window.removeEventListener("cdg:sent", onSent);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [evKey]);

  const ambient = [...effects].find((x) => x === "neve" || x === "coracoes" || x === "nevoa" || x === "brasas");
  return (
    <>
      {ev && ambient && colors.length > 0 && <Ambient key={`${ev.id}-${ambient}`} kind={ambient} colors={colors} />}
      {ev && <EventToast ev={ev} />}
    </>
  );
}

/** "Evento X começou", uma vez por evento, com "Não quero ver". */
function EventToast({ ev }: { ev: ThemedEvent }) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const k = `cdg:evento-visto:${ev.id}`;
    try {
      if (localStorage.getItem(k)) return;
    } catch {
      return;
    }
    // só marca como visto quando aparece de verdade
    const t = window.setTimeout(() => {
      try {
        localStorage.setItem(k, "1");
      } catch {
        /* sem armazenamento */
      }
      setShow(true);
    }, 1200);
    return () => window.clearTimeout(t);
  }, [ev.id]);
  if (!show) return null;
  const hide = () => {
    const p = useEventPrefs.getState();
    p.set({ hidden: [...p.hidden, ev.id] });
    setShow(false);
  };
  return (
    <div className="glass enter-pop fixed top-12 left-1/2 z-[88] flex w-[min(92vw,420px)] -translate-x-1/2 items-center gap-3 rounded-[14px] px-4 py-3" role="status">
      <span className="size-9 shrink-0 rounded-full" style={{ background: `linear-gradient(135deg, ${ev.colors.accent}, ${ev.colors.tint})` }} aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="truncate text-[14px] font-semibold text-oat">{ev.name} começou</p>
        <p className="truncate text-[12.5px] text-oat/55">{ev.tagline || (ev.scope === "app" ? "Evento do Call dos Games" : "Evento deste servidor")}</p>
      </div>
      <button type="button" onClick={hide} className="press shrink-0 rounded-[8px] px-2.5 py-1.5 text-[12.5px] font-semibold text-oat/70 hover:bg-cocoa-4 hover:text-oat">
        Não quero ver
      </button>
      <button type="button" onClick={() => setShow(false)} className="press shrink-0 rounded-full p-1 text-oat/50 hover:text-oat" aria-label="Fechar">
        <X className="size-4" />
      </button>
    </div>
  );
}

function left(to: string, now: number): string {
  const ms = Date.parse(to) - now;
  if (!(ms > 0)) return "";
  const d = Math.floor(ms / 86400000);
  const h = Math.floor((ms % 86400000) / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  return d > 0 ? `${d}d ${h}h` : h > 0 ? `${h}h ${m}min` : `${m}min`;
}

/** A faixa do evento, em cima do conteúdo. Fecha por dia (volta amanhã). */
export function EventBanner() {
  const ev = useActiveEvent((s) => s.event);
  const on = useActiveEvent((s) => s.effects.has("faixa"));
  const [now, setNow] = useState(() => Date.now());
  const [closed, setClosed] = useState<string>("");
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 30000);
    return () => window.clearInterval(t);
  }, []);
  if (!ev || !on) return null;
  const key = `${ev.id}:${new Date(now).toDateString()}`;
  let dismissed = closed === key;
  try {
    dismissed = dismissed || localStorage.getItem("cdg:faixa-fechada") === key;
  } catch {
    /* sem armazenamento */
  }
  if (dismissed) return null;
  const count = ev.countdown ? left(ev.countdown, now) : "";
  return (
    <div className="event-banner relative flex items-center gap-3 px-4 py-1.5 text-[13px]" style={{ ["--ea" as string]: ev.colors.accent, ["--et" as string]: ev.colors.tint }}>
      <span className="font-semibold text-oat">{ev.icon ? `${ev.icon} ` : ""}{ev.name}</span>
      {ev.tagline && <span className="truncate text-oat/70">{ev.tagline}</span>}
      {count && <span className="ml-auto shrink-0 rounded-full bg-cocoa-0/40 px-2 py-0.5 text-[12px] font-semibold tabular-nums text-oat">faltam {count}</span>}
      <button
        type="button"
        onClick={() => {
          setClosed(key);
          try {
            localStorage.setItem("cdg:faixa-fechada", key);
          } catch {
            /* sem armazenamento */
          }
        }}
        className={`press shrink-0 rounded-full p-0.5 text-oat/60 hover:text-oat ${count ? "" : "ml-auto"}`}
        aria-label="Fechar a faixa por hoje"
      >
        <X className="size-3.5" />
      </button>
    </div>
  );
}

/* ------------------------------------------------------------------ Aparência › Eventos */

const TEST_COLORS = ["#7a9b3a", "#c9b26b", "#9aa3ad"];

/** As opções obrigatórias de desligar, mais uma prévia de cada efeito. */
export function EventPrefsSection() {
  const p = useEventPrefs();
  const [testing, setTesting] = useState<EffectId | null>(null);
  useEffect(() => {
    if (!testing) return;
    const t = window.setTimeout(() => setTesting(null), 6000);
    return () => window.clearTimeout(t);
  }, [testing]);
  const row = (key: "app" | "servers" | "calm" | "sounds", title: string, hint: string) => (
    <label className="flex items-center justify-between gap-4 py-1.5">
      <span>
        <span className="block text-[14.5px]">{title}</span>
        <span className="text-[12.5px] text-oat/50">{hint}</span>
      </span>
      <Toggle checked={p[key]} onChange={(x) => p.set({ [key]: x })} label={title} />
    </label>
  );
  const demo = (id: EffectId, e: React.MouseEvent<HTMLButtonElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    if (id === "faiscas") sparks(r.left + r.width / 2, r.top, TEST_COLORS);
    else if (id === "confete") confetti(TEST_COLORS);
    else if (id === "po") {
      const card = document.getElementById("fx-demo-msg");
      if (card) {
        // como na conversa de verdade: a mensagem sai e só o pó fica
        dust(card, TEST_COLORS);
        card.style.visibility = "hidden";
        window.setTimeout(() => (card.style.visibility = ""), 2200);
      }
    } else setTesting(id);
  };
  const motion = (Object.keys(EFFECTS) as EffectId[]).filter((id) => EFFECTS[id].motion);
  return (
    <Section title="Eventos" hint="Datas especiais deixam o app com outra cara por uns dias. Desligue o que não quiser: o app volta a ficar como era.">
      {row("app", "Eventos do Call dos Games", "Os que nós preparamos para todo mundo (Natal, Copa, estreias...).")}
      {row("servers", "Eventos dos servidores", "Os que os donos dos servidores criam (aniversários, noites temáticas).")}
      {row("calm", "Só cores, sem animação", "Mantém as cores e a faixa, mas nada se mexe na tela.")}
      {row("sounds", "Sons dos eventos", "Os sons curtinhos de alguns efeitos.")}
      {p.hidden.length > 0 && (
        <p className="mt-1 text-[12.5px] text-oat/50">
          {p.hidden.length === 1 ? "1 evento escondido" : `${p.hidden.length} eventos escondidos`} por &quot;Não quero ver&quot;.{" "}
          <button type="button" onClick={() => p.set({ hidden: [] })} className="link-u text-oat/70">
            Mostrar de novo
          </button>
        </p>
      )}
      <div className="mt-3 rounded-[12px] bg-cocoa-3 p-3">
        <p className="mb-2 text-[13px] text-oat/60">Prévia dos efeitos</p>
        <div id="fx-demo-msg" className="mb-2.5 rounded-[10px] bg-cocoa-2 px-3 py-2 text-[13.5px] text-oat/85">
          Esta mensagem é só para testar o pó.
        </div>
        <div className="flex flex-wrap gap-1.5">
          {motion.map((id) => (
            <button key={id} type="button" onClick={(e) => demo(id, e)} title={EFFECTS[id].hint} className={`press h-8 rounded-[6px] px-3 text-[13px] ${testing === id ? "bg-cocoa-5 text-oat" : "bg-cocoa-4 text-oat/70 hover:text-oat"}`}>
              {EFFECTS[id].name}
            </button>
          ))}
        </div>
      </div>
      {testing && <Ambient kind={testing} colors={TEST_COLORS} />}
    </Section>
  );
}
