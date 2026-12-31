"use client";

// Efeitos dos eventos temáticos (a lista e as preferências ficam em lib/efeitos.ts).
// Tudo aqui é por cima do app: um canvas que não pega clique, a faixa no topo e o aviso "Evento X começou".
// Se a pessoa desligou o evento (ou ele não está valendo), nada disto aparece nem roda.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Plus, Trash2, X } from "lucide-react";
import { isWatching, onCalmChange } from "@/lib/assistindo";
import { lighter } from "@/lib/aparencia";
import { AMBIENT, APP_ONLY, EFFECTS, liveDates, liveEffects, pickEvent, throughDoor, useActiveEvent, useDoor, useEventPrefs, type EffectId, type ThemedEvent } from "@/lib/efeitos";
import { isAway } from "@/lib/longe";
import { api, errorText } from "@/lib/api";
import { toast } from "@/lib/ui";
import type { Server, ServerThemeEvent } from "@/lib/types";
import { useVoice } from "@/lib/voice";
import { FormError, Section, Toggle } from "./bits";
import { useCena } from "./cena";
import { EntradaEvento } from "./entrada-evento";
import { Cor, Quando } from "@/components/app/seletores";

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
  kind: "dot" | "rect" | "spark" | "cube" | "shard";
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
    } else if (b.kind === "cube") {
      // cubinho: a frente, a tampa clara e o lado escuro
      const s = b.size;
      g.fillRect(b.x, b.y, s, s);
      g.fillStyle = "rgba(255,255,255,0.35)";
      g.fillRect(b.x, b.y, s, s * 0.22);
      g.fillStyle = "rgba(0,0,0,0.3)";
      g.fillRect(b.x + s * 0.8, b.y, s * 0.2, s);
    } else if (b.kind === "shard") {
      g.save();
      g.translate(b.x, b.y);
      g.rotate(b.rot);
      g.beginPath();
      g.moveTo(0, -b.size);
      g.lineTo(b.size * 0.75, b.size * 0.5);
      g.lineTo(-b.size * 0.55, b.size * 0.8);
      g.closePath();
      g.fill();
      g.strokeStyle = "rgba(255,255,255,0.7)";
      g.lineWidth = 0.8;
      g.stroke();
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
let ghosts = 0;
const MAX_GHOSTS = 8; // apagar em massa não pode encher a tela de cópias

export function dust(el: HTMLElement, colors: string[]) {
  const r = el.getBoundingClientRect();
  if (!r.width || !r.height || r.bottom < 0 || r.top > innerHeight || ghosts >= MAX_GHOSTS) return;
  const ghost = el.cloneNode(true) as HTMLElement;
  ghost.removeAttribute("id");
  // a cópia é só imagem: nada de vídeo, áudio ou página embutida tocando de novo, nem ids repetidos
  ghost.querySelectorAll("iframe, video, audio, object, embed").forEach((n) => n.remove());
  ghost.querySelectorAll("[id]").forEach((n) => n.removeAttribute("id"));
  ghost.inert = true;
  ghosts++;
  ghost.classList.add("fx-dust");
  ghost.setAttribute("aria-hidden", "true");
  Object.assign(ghost.style, { position: "fixed", left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, margin: "0", pointerEvents: "none", zIndex: "70" });
  document.body.appendChild(ghost);
  window.setTimeout(() => {
    ghost.remove();
    ghosts--;
  }, 1500);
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

/** A mensagem quebra: em cubinhos que caem retos, ou em cacos que voam do centro. */
export function shatter(el: HTMLElement, colors: string[], kind: "cube" | "shard") {
  const r = el.getBoundingClientRect();
  if (!r.width || !r.height || r.bottom < 0 || r.top > innerHeight) return;
  const s = kind === "cube" ? 9 : 11;
  const w = Math.min(r.width, 640);
  const cols = Math.max(1, Math.floor(w / s));
  const rows = Math.max(1, Math.floor(r.height / s));
  const skip = Math.max(1, Math.ceil((cols * rows) / 260));
  const tones = [...colors, "#8b8f98", "#5c6069"];
  const list: Bit[] = [];
  for (let i = 0; i < cols * rows; i += skip) {
    const x = r.left + (i % cols) * s;
    const y = r.top + Math.floor(i / cols) * s;
    const fx = (x - r.left) / w - 0.5;
    list.push({
      x,
      y,
      vx: kind === "cube" ? rnd(-0.9, 0.9) : fx * 9 + rnd(-1.5, 1.5),
      vy: kind === "cube" ? rnd(-2.6, -0.4) : rnd(-3.5, 1),
      life: 0,
      max: rnd(34, 58),
      size: kind === "cube" ? s - 1 : rnd(4, 9),
      color: tones[(Math.random() * tones.length) | 0],
      kind,
      spin: rnd(-0.18, 0.18),
      rot: rnd(0, 6),
      drag: 0.985,
      grav: kind === "cube" ? 0.32 : 0.16,
    });
  }
  add(list);
}

/** As estrelas esticam a partir do meio da tela por um segundo (ao entrar na call). */
export function starJump() {
  const c = document.createElement("canvas");
  c.className = "fx-canvas";
  c.setAttribute("aria-hidden", "true");
  c.width = innerWidth;
  c.height = innerHeight;
  document.body.appendChild(c);
  const g = c.getContext("2d")!;
  const cx = innerWidth / 2;
  const cy = innerHeight / 2;
  const far = Math.hypot(cx, cy);
  const list = Array.from({ length: 190 }, () => ({ a: rnd(0, Math.PI * 2), d: rnd(0.06, 0.9) * far, w: rnd(0.6, 2), blue: Math.random() < 0.45 }));
  const t0 = performance.now();
  const step = (now: number) => {
    const t = (now - t0) / 1150;
    if (t >= 1) return c.remove();
    g.clearRect(0, 0, c.width, c.height);
    // devagar no começo, some no fim
    const go = t * t * t;
    g.globalAlpha = Math.min(1, t * 5) * Math.min(1, (1 - t) * 3.5) * 0.85;
    for (const s of list) {
      const from = s.d * (1 + go * 1.6);
      const to = from + s.d * go * 3.2 + 1;
      g.strokeStyle = s.blue ? "#a5c8ff" : "#fff";
      g.lineWidth = s.w;
      g.beginPath();
      g.moveTo(cx + Math.cos(s.a) * from, cy + Math.sin(s.a) * from);
      g.lineTo(cx + Math.cos(s.a) * to, cy + Math.sin(s.a) * to);
      g.stroke();
    }
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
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
      const dpr = Math.min(1.5, window.devicePixelRatio || 1);
      w = innerWidth;
      h = innerHeight;
      c.width = w * dpr;
      c.height = h * dpr;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    fit();
    window.addEventListener("resize", fit);
    // poucos e devagar: é enfeite, não pode tirar atenção da conversa
    const count = kind === "nevoa" ? 9 : kind === "coracoes" ? 14 : kind === "vagalumes" ? 16 : kind === "polen" ? 24 : 34;
    const make = (fresh: boolean) => {
      // neve e brasas ficam mais nas bordas, para não passar por cima do texto
      const edge = Math.random() < 0.5 ? rnd(0, 0.18) : rnd(0.82, 1);
      const x = (kind === "nevoa" ? Math.random() : edge) * w;
      const up = kind === "coracoes" || kind === "brasas" || kind === "vagalumes";
      return {
        x,
        y: kind === "nevoa" ? h - rnd(10, 120) : fresh ? rnd(0, h) : up ? h + 10 : -10,
        s: kind === "nevoa" ? rnd(90, 200) : kind === "coracoes" ? rnd(9, 14) : kind === "vagalumes" ? rnd(1.6, 2.6) : rnd(1.2, 3),
        v: kind === "nevoa" ? rnd(0.08, 0.25) : kind === "vagalumes" || kind === "polen" ? rnd(0.08, 0.3) : rnd(0.25, 0.8) * (up ? -1 : 1),
        p: rnd(0, Math.PI * 2),
        color: colors[(Math.random() * colors.length) | 0],
      };
    };
    let list = Array.from({ length: count }, () => make(true));
    let frame = 0;
    let t = 0;
    let before = 0;
    let timer = 0;
    const calm = () => document.hidden || isAway() || isWatching();
    // 30 quadros por segundo bastam para algo tão lento. A espera é por relógio: pedir quadro ao navegador
    // para não desenhar nada fazia a janela inteira trabalhar no ritmo do monitor
    const next = () => {
      timer = window.setTimeout(() => (frame = requestAnimationFrame(draw)), 28);
    };
    const wake = () => {
      window.clearTimeout(timer);
      cancelAnimationFrame(frame);
      if (!calm()) return next();
      before = 0;
      // com a live no palco, os enfeites somem; sem foco, ficam parados onde estavam
      if (isWatching()) g.clearRect(0, 0, w, h);
    };
    const draw = (now = 0) => {
      if (calm()) return;
      next();
      const dt = before ? Math.min(4, (now - before) / 16.7) : 1;
      before = now;
      t += dt;
      g.clearRect(0, 0, w, h);
      list = list.map((q) => {
        if (kind === "nevoa") {
          q.x += q.v * dt;
          if (q.x - q.s > w) q.x = -q.s;
        } else {
          q.y += q.v * dt;
          q.x += Math.sin(t / 60 + q.p) * 0.3 * dt;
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
        } else if (kind === "vagalumes") {
          // acende e apaga, cada um no seu tempo
          const on = Math.max(0, Math.sin(t / 55 + q.p * 3));
          const color = colors[2] ?? q.color;
          g.fillStyle = color;
          g.globalAlpha = on * 0.16;
          g.beginPath();
          g.arc(q.x, q.y, q.s * 4.5, 0, Math.PI * 2);
          g.fill();
          g.globalAlpha = on * 0.95;
          g.beginPath();
          g.arc(q.x, q.y, q.s, 0, Math.PI * 2);
          g.fill();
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
    wake();
    const off = onCalmChange(wake);
    document.addEventListener("visibilitychange", wake);
    return () => {
      off();
      document.removeEventListener("visibilitychange", wake);
      window.clearTimeout(timer);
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
  const door = useDoor((s) => s.door);
  const base = pickEvent(events, prefs);
  const ev = throughDoor(base, events, door);
  const evKey = ev ? `${ev.id}|${ev.scene ?? ""}` : "";
  const { channelId } = useVoice();
  const effects = liveEffects(ev, prefs.calm);
  const effKey = [...effects].sort().join(",");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const colors = useMemo(() => (ev ? colorsOf(ev) : []), [evKey]);

  useEffect(() => {
    useActiveEvent.setState({ event: ev, effects: liveEffects(ev, prefs.calm) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [evKey, effKey]);

  const dates = liveDates(events, prefs).join(",");
  useEffect(() => {
    useActiveEvent.setState({ dates: dates ? dates.split(",") : [] });
  }, [dates]);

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

  // confete: uma chuva quando o evento aparece (uma vez por sessão)
  useEffect(() => {
    if (!ev || !effects.has("confete")) return;
    const k = `cdg:confete:${ev.id}`;
    try {
      if (sessionStorage.getItem(k)) return;
    } catch {
      return;
    }
    const t = window.setTimeout(() => {
      try {
        sessionStorage.setItem(k, "1");
      } catch {
        /* sem armazenamento */
      }
      confetti(colorsOf(ev));
    }, 700);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [evKey, effKey]);

  // ações: mensagem apagada vira pó, mensagem mandada solta faíscas
  useEffect(() => {
    if (!ev) return;
    const cols = colorsOf(ev);
    const onDelete = (e: Event) => {
      const fx = useActiveEvent.getState().effects;
      const el = fx.has("po") || fx.has("cubos") || fx.has("cacos") ? document.getElementById(`m-${(e as CustomEvent<string>).detail}`) : null;
      if (!el) return;
      if (fx.has("cubos")) shatter(el, cols, "cube");
      else if (fx.has("cacos")) shatter(el, cols, "shard");
      else dust(el, cols);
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

  // entrou na call: as estrelas esticam
  const jump = effects.has("salto");
  const inCall = useRef(channelId);
  useEffect(() => {
    const was = inCall.current;
    inCall.current = channelId;
    if (jump && channelId && !was && !document.hidden) starJump();
  }, [channelId, jump]);

  // de vez em quando, um tremor bem leve (nunca com uma live aberta ou o app sem foco)
  const shakes = effects.has("tremor");
  useEffect(() => {
    if (!shakes) return;
    let t = 0;
    const plan = () => {
      t = window.setTimeout(() => {
        const root = document.querySelector<HTMLElement>(".shell-main");
        if (root && !document.hidden && !isAway() && !isWatching()) {
          root.classList.add("fx-tremor");
          window.setTimeout(() => root.classList.remove("fx-tremor"), 900);
        }
        plan();
      }, rnd(100, 260) * 1000);
    };
    plan();
    return () => window.clearTimeout(t);
  }, [shakes]);

  const ambient = [...effects].find((x) => AMBIENT.includes(x));
  return (
    <>
      {ev && ambient && colors.length > 0 && <Ambient key={`${ev.id}-${ambient}`} kind={ambient} colors={colors} />}
      {ev?.dark && !prefs.calm && <Escuro from={ev.dark[0]} to={ev.dark[1]} />}
      {base && <EventToast ev={base} />}
    </>
  );
}

/** O eclipse: a tela escurece devagar perto da hora marcada e clareia de novo. */
function Escuro({ from, to }: { from: string; to: string }) {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const a = Date.parse(from);
    const b = Date.parse(to);
    const look = () => setOn(Date.now() >= a && Date.now() < b);
    look();
    const t = window.setInterval(look, 10000);
    return () => window.clearInterval(t);
  }, [from, to]);
  return <div className="fx-escuro" data-on={on || undefined} aria-hidden />;
}

/** "Evento X começou", uma vez por evento, com "Não quero ver". Os que têm cena abrem a tela de entrada, menos para
 * quem já está numa call: aí é só o aviso. */
function EventToast({ ev }: { ev: ThemedEvent }) {
  const [show, setShow] = useState<"" | "aviso" | "entrada">("");
  const { channelId } = useVoice();
  const calling = useRef(!!channelId);
  useEffect(() => {
    calling.current = !!channelId;
  }, [channelId]);
  const big = !!ev.scene;
  const close = useCallback(() => setShow(""), []);
  useEffect(() => {
    const k = `cdg:evento-visto:${ev.id}`;
    try {
      if (localStorage.getItem(k)) return;
    } catch {
      return;
    }
    // só marca como visto quando aparece de verdade; com outra janela aberta (novidades, convite), espera ela fechar
    const t = window.setInterval(() => {
      if (document.querySelector('[aria-modal="true"]')) return;
      window.clearInterval(t);
      try {
        localStorage.setItem(k, "1");
      } catch {
        /* sem armazenamento */
      }
      setShow(big && !calling.current ? "entrada" : "aviso");
    }, 2600);
    return () => window.clearInterval(t);
  }, [ev.id, big]);
  if (!show) return null;
  const hide = () => {
    const p = useEventPrefs.getState();
    p.set({ hidden: [...p.hidden, ev.id] });
    close();
  };
  if (show === "entrada") return <EntradaEvento ev={ev} onClose={close} onHide={hide} />;
  return (
    <div className="glass enter-pop fixed top-12 left-1/2 z-[88] flex w-[min(92vw,420px)] -translate-x-1/2 items-center gap-3 rounded-[14px] px-4 py-3" role="status">
      <span className="size-9 shrink-0 rounded-full" style={{ background: `linear-gradient(135deg, ${ev.colors.accent}, ${ev.colors.tint})` }} aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="truncate text-[14px] font-semibold text-oat">{ev.toast ?? `${ev.name} começou`}</p>
        <p className="truncate text-[12.5px] text-oat/55">{ev.tagline || (ev.scope === "app" ? "Evento do Call dos Games" : "Evento deste servidor")}</p>
      </div>
      <button type="button" onClick={hide} className="press shrink-0 rounded-[8px] px-2.5 py-1.5 text-[12.5px] font-semibold text-oat/70 hover:bg-cocoa-4 hover:text-oat">
        Não quero ver
      </button>
      <button type="button" onClick={close} className="press shrink-0 rounded-full p-1 text-oat/50 hover:text-oat" aria-label="Fechar">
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
  const [width] = useState(() => (typeof window === "undefined" ? 0 : Math.min(2560, Math.max(420, Math.ceil(window.innerWidth / 100) * 100))));
  const art = useCena(on ? ev?.scene : undefined, width, 44);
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
    <div
      className={`event-banner relative flex items-center gap-3 px-4 text-[13px] ${ev.scene ? "event-cena h-11 shrink-0" : "py-1.5"}`}
      style={{ ["--ea" as string]: ev.colors.accent, ["--et" as string]: ev.colors.tint, ...(art && { ["--cena" as string]: `url("${art}")` }) }}
    >
      <span className="min-w-0 truncate font-semibold text-oat md:shrink-0">{ev.icon ? `${ev.icon} ` : ""}{ev.name}</span>
      {ev.tagline && <span className="hidden truncate text-oat/70 md:inline">{ev.tagline}</span>}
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
  const motion = (Object.keys(EFFECTS) as EffectId[]).filter((id) => EFFECTS[id].motion && !APP_ONLY.includes(id));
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

/* ------------------------------------------------------------------ Configurações do servidor › Eventos */

const SERVER_EFFECTS = (Object.keys(EFFECTS) as EffectId[]).filter((id) => !APP_ONLY.includes(id));
const blankEvent = (): ServerThemeEvent => {
  const d = new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);
  return { id: "", name: "", tagline: "", start: d, end: d, accent: "#8b5cf6", tint: "#d4a017", effects: ["cores", "faixa", "confete"] };
};

/** O dono monta os eventos do servidor (nome, datas, cores e efeitos) e liga ou desliga os aniversários. */
export function ServerEventsEditor({ server }: { server: Server }) {
  const savedKey = JSON.stringify([server.theme_events ?? [], server.birthdays_on !== false, server.anniversary_on !== false]);
  const [draft, setDraft] = useState<{ from: string; events: ServerThemeEvent[]; bdays: boolean; anniv: boolean } | null>(null);
  const cur = draft && draft.from === savedKey ? draft : { from: savedKey, events: server.theme_events ?? [], bdays: server.birthdays_on !== false, anniv: server.anniversary_on !== false };
  const dirty = JSON.stringify([cur.events, cur.bdays, cur.anniv]) !== savedKey;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (p: Partial<typeof cur>) => setDraft({ ...cur, ...p, from: savedKey });
  const setEv = (i: number, p: Partial<ServerThemeEvent>) => set({ events: cur.events.map((e, j) => (j === i ? { ...e, ...p } : e)) });

  async function save() {
    setBusy(true);
    setError("");
    try {
      await api(`/servers/${server.id}/eventos`, { method: "PUT", json: { events: cur.events, birthdays_on: cur.bdays, anniversary_on: cur.anniv } });
      setDraft(null);
      toast("Eventos salvos.");
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="max-w-2xl">
      <h2 className="mb-1 font-display text-[22px] font-semibold">Eventos</h2>
      <p className="mb-5 text-[13.5px] text-oat/55">Deixe o servidor com outra cara em datas especiais. Cada pessoa pode desligar os eventos para ela em Aparência.</p>
      <Section title="Aniversários">
        <label className="flex items-center justify-between gap-4 py-1.5">
          <span>
            <span className="block text-[14.5px]">Aniversário da turma</span>
            <span className="text-[12.5px] text-oat/50">Quem contar o aniversário no guia (e deixar) ganha nome dourado, confete e o parabéns do Call dos Games no primeiro canal aberto.</span>
          </span>
          <Toggle checked={cur.bdays} onChange={(x) => set({ bdays: x })} label="Aniversário da turma" />
        </label>
        <label className="flex items-center justify-between gap-4 py-1.5">
          <span>
            <span className="block text-[14.5px]">Aniversário do servidor</span>
            <span className="text-[12.5px] text-oat/50">No dia em que o servidor foi criado, a partir do primeiro ano.</span>
          </span>
          <Toggle checked={cur.anniv} onChange={(x) => set({ anniv: x })} label="Aniversário do servidor" />
        </label>
      </Section>
      <Section title="Eventos do servidor" hint="Até 6, cada um com até 31 dias. Use para noites temáticas, campeonatos, estreias...">
        <div className="space-y-3">
          {cur.events.map((e, i) => (
            <div key={i} className="rounded-[12px] bg-cocoa-3 p-3">
              <div className="flex gap-2">
                <input value={e.name} onChange={(x) => setEv(i, { name: x.target.value })} maxLength={40} placeholder="Nome do evento" className="field h-9 flex-1" aria-label="Nome do evento" />
                <button type="button" onClick={() => set({ events: cur.events.filter((_, j) => j !== i) })} className="press grid size-9 place-items-center rounded-[8px] text-oat/50 hover:bg-cocoa-4 hover:text-[#ff8f92]" aria-label="Tirar evento">
                  <Trash2 className="size-4" />
                </button>
              </div>
              <input value={e.tagline} onChange={(x) => setEv(i, { tagline: x.target.value })} maxLength={80} placeholder="Frase da faixa (opcional)" className="field mt-2 h-9" aria-label="Frase da faixa" />
              <div className="mt-2 flex flex-wrap items-center gap-2 text-[13px] text-oat/60">
                <label className="flex items-center gap-1.5">
                  De <Quando type="date" required aria-label="Começa" value={e.start} onChange={(x) => setEv(i, { start: x.target.value })} className="field h-9 w-auto!" />
                </label>
                <label className="flex items-center gap-1.5">
                  até <Quando type="date" required aria-label="Termina" value={e.end} onChange={(x) => setEv(i, { end: x.target.value })} className="field h-9 w-auto!" />
                </label>
                <span className="flex items-center gap-1.5">
                  Cores
                  <Cor value={e.accent} onChange={(x) => setEv(i, { accent: x.target.value as `#${string}` })} className="size-8 rounded-[8px]" aria-label="Cor principal" />
                  <Cor value={e.tint} onChange={(x) => setEv(i, { tint: x.target.value as `#${string}` })} className="size-8 rounded-[8px]" aria-label="Segunda cor" />
                </span>
              </div>
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {SERVER_EFFECTS.map((id) => {
                  const on = e.effects.includes(id);
                  return (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={on}
                      title={EFFECTS[id].hint}
                      onClick={() => setEv(i, { effects: on ? e.effects.filter((x) => x !== id) : [...e.effects, id] })}
                      className={`press h-7 rounded-[6px] px-2.5 text-[12.5px] ${on ? "bg-ember text-white" : "bg-cocoa-4 text-oat/65 hover:text-oat"}`}
                    >
                      {EFFECTS[id].name}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
          {cur.events.length < 6 && (
            <button type="button" onClick={() => set({ events: [...cur.events, blankEvent()] })} className="press inline-flex h-9 items-center gap-1.5 rounded-[8px] bg-cocoa-3 px-3 text-[13.5px] text-oat/75 hover:text-oat">
              <Plus className="size-4" /> Novo evento
            </button>
          )}
        </div>
      </Section>
      <FormError>{error}</FormError>
      <div className="mt-4 flex gap-2">
        <button type="button" disabled={!dirty || busy} onClick={() => void save()} className="btn-ember h-10 px-5 text-[14px]">
          {busy ? "Salvando…" : "Salvar"}
        </button>
        {dirty && (
          <button type="button" onClick={() => setDraft(null)} className="btn-quiet h-10 px-4 text-[14px]">
            Desfazer
          </button>
        )}
      </div>
    </div>
  );
}
