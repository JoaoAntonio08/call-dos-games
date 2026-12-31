"use client";

// A esteira de minijogos: cada prato é um jogo. Arrasta, gira a roda do mouse ou usa as setas; clicou, o prato vem para a frente.
import { useCallback, useEffect, useRef, useState } from "react";
import { at, FRAMES, frameOf, H, layout, toFront, W } from "@/lib/esteira";

export interface Dish {
  id: string;
  title: string;
  people: string;
  /** falta gente (ou sobra) */
  why: string | null;
}
const DRIFT = 0.012; // voltas por segundo, sozinha
const clamp = (v: number) => Math.max(0, Math.min(1, v));
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Largura que a esteira pode ter aqui (0 = não cabe: fica a lista). */
export function useBeltWidth(): number {
  const [w, setW] = useState(0);
  useEffect(() => {
    const calc = () => {
      const fit = Math.min(900, window.innerWidth - 400, (window.innerHeight - 230) * (W / H));
      setW(window.innerWidth >= 900 && fit >= 520 ? Math.round(fit) : 0);
    };
    calc();
    window.addEventListener("resize", calc);
    return () => window.removeEventListener("resize", calc);
  }, []);
  return w;
}

export function Esteira({ dishes, picked, width, onPick }: { dishes: Dish[]; picked: string | null; width: number; onPick: (id: string) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const st = useRef({ turn: 0, speed: 0, goal: null as number | null, hover: -1, drag: null as { x: number; t: number; moved: number } | null, out: 0 });
  const wake = useRef<() => void>(() => {});
  const { slots, size } = layout(dishes.length);
  const chosen = dishes.findIndex((d) => d.id === picked);
  const k = width / W;

  useEffect(() => {
    const cv = canvas.current;
    if (!cv) return;
    const g = cv.getContext("2d")!;
    const dpr = Math.min(1.5, window.devicePixelRatio || 1);
    cv.width = Math.round(width * dpr);
    cv.height = Math.round(width * (H / W) * dpr);
    const frames = Array.from({ length: FRAMES }, (_, i) => {
      const im = new Image();
      im.onload = () => {
        if (frames.every((f) => f.complete && f.naturalWidth)) {
          cv.style.opacity = "1";
          wake.current();
        }
      };
      im.src = `/esteira/e${i}.webp`;
      return im;
    });
    const s = st.current;
    let raf = 0;
    let last = 0;
    let shown = NaN;

    const belt = () => {
      if (!frames.every((f) => f.complete && f.naturalWidth)) return;
      const f = frameOf(s.turn);
      const i = Math.floor(f) % FRAMES;
      g.globalAlpha = 1;
      g.drawImage(frames[i], 0, 0, cv.width, cv.height);
      g.globalAlpha = f - Math.floor(f);
      g.drawImage(frames[(i + 1) % FRAMES], 0, 0, cv.width, cv.height);
    };
    const place = () => {
      const o = s.out * s.out * (3 - 2 * s.out);
      refs.current.forEach((el, i) => {
        if (!el) return;
        const p = at(s.turn - i / slots);
        const up = i === s.hover && chosen < 0 ? 1 : 0;
        let { x } = p;
        let y = p.y - 14 * up;
        let scale = p.k * 1.17 * size * (1 + 0.1 * up);
        if (i === chosen) {
          x += (W * 0.24 - x) * o;
          y += (H * 0.5 - y) * o - Math.sin(o * Math.PI) * 40;
          scale += (1.75 - scale) * o;
        }
        el.style.transform = `translate(${((x - 88) * k).toFixed(2)}px, ${((y - 92) * k).toFixed(2)}px) scale(${scale.toFixed(4)})`;
        el.style.zIndex = String(i === chosen ? 900 : 100 + Math.round(p.y));
        el.style.opacity = chosen >= 0 && i !== chosen ? String(1 - o) : "1";
        el.style.filter = `brightness(${(i === chosen ? 1 : 0.86 + 0.14 * clamp((p.y - 200) / 170)).toFixed(3)})`;
      });
      cv.style.opacity = String(1 - 0.93 * o);
    };
    const step = (now: number) => {
      raf = requestAnimationFrame(step);
      const root = document.documentElement.dataset;
      const idle = !s.drag && s.goal === null && Math.abs(s.speed) < 0.02;
      // parada ou devagar: meio ritmo já basta; com o app fora da tela, nada
      if ("longe" in root || (idle && now - last < 32)) return;
      const dt = Math.min(0.06, (now - last) / 1000 || 0.016);
      last = now;
      const target = chosen >= 0 ? 1 : 0;
      s.out += (target - s.out) * (calm() ? 1 : 1 - Math.exp(-dt * 7));
      if (Math.abs(target - s.out) < 0.002) s.out = target;
      if (s.goal !== null) {
        const d = s.goal - s.turn;
        s.turn += d * (1 - Math.exp(-dt * 6));
        if (Math.abs(d) < 0.0005) {
          s.turn = s.goal;
          s.goal = null;
          s.speed = 0;
        }
      } else if (!s.drag) {
        const cruise = chosen >= 0 || s.hover >= 0 || calm() ? 0 : DRIFT;
        s.speed += (cruise - s.speed) * (1 - Math.exp(-dt * (Math.abs(s.speed) > 0.05 ? 1.6 : 5)));
        s.turn += s.speed * dt;
      }
      const key = s.turn + s.out * 10 + s.hover * 1000;
      if (key === shown) return;
      shown = key;
      belt();
      place();
    };
    wake.current = () => {
      shown = NaN;
    };
    place();
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [width, k, slots, size, chosen]);

  // a roda do mouse gira (ouvinte próprio: o do React não deixa segurar a rolagem da página)
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const s = st.current;
      s.goal = null;
      s.speed = Math.max(-0.7, Math.min(0.7, s.speed + (Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX) * 0.0012));
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, []);

  const bring = useCallback(
    (i: number) => {
      const s = st.current;
      s.goal = s.turn + toFront(s.turn, i, slots);
    },
    [slots],
  );

  return (
    <div
      ref={box}
      role="group"
      aria-label="Esteira de minijogos"
      className="absolute inset-0 cursor-grab touch-none select-none overflow-hidden active:cursor-grabbing"
      onPointerDown={(e) => {
        if (chosen >= 0 || e.button !== 0) return;
        st.current.drag = { x: e.clientX, t: e.timeStamp, moved: 0 };
        st.current.goal = null;
      }}
      onPointerMove={(e) => {
        const s = st.current;
        const d = s.drag;
        if (!d) return;
        const dx = e.clientX - d.x;
        // na frente, puxar para a esquerda leva os pratos para a esquerda
        const turn = -dx / (1770 * k);
        const dt = Math.max(1, e.timeStamp - d.t) / 1000;
        s.turn += turn;
        s.speed = s.speed * 0.6 + (turn / dt) * 0.4;
        d.moved += Math.abs(dx);
        d.x = e.clientX;
        d.t = e.timeStamp;
        if (d.moved > 6 && !box.current!.hasPointerCapture(e.pointerId)) box.current!.setPointerCapture(e.pointerId);
      }}
      onPointerUp={() => (st.current.drag = null)}
      onPointerCancel={() => (st.current.drag = null)}
    >
      <canvas ref={canvas} aria-hidden className="absolute inset-0 size-full transition-opacity duration-300" style={{ opacity: 0 }} />
      <span aria-hidden className="pointer-events-none absolute inset-0" style={{ background: "linear-gradient(rgb(11 12 16 / 0.85), transparent 24%, transparent 80%, rgb(11 12 16 / 0.7))" }} />
      {dishes.map((d, i) => (
        <button
          key={d.id}
          ref={(el) => {
            refs.current[i] = el;
          }}
          type="button"
          tabIndex={chosen >= 0 ? -1 : 0}
          aria-label={`${d.title}, ${d.why ?? d.people}`}
          onPointerEnter={(e) => {
            if (e.pointerType === "mouse" && !st.current.drag) st.current.hover = i;
          }}
          onPointerLeave={() => {
            if (st.current.hover === i) st.current.hover = -1;
          }}
          onFocus={(e) => {
            if (!e.currentTarget.matches(":focus-visible")) return;
            st.current.hover = i;
            bring(i);
          }}
          onBlur={() => {
            if (st.current.hover === i) st.current.hover = -1;
          }}
          onKeyDown={(e) => {
            const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
            if (!step) return;
            e.preventDefault();
            refs.current[(i + step + dishes.length) % dishes.length]?.focus();
          }}
          onClick={() => {
            if (chosen < 0) onPick(d.id);
          }}
          className="group absolute left-0 top-0 rounded-full outline-none will-change-transform"
          style={{ width: 176 * k, height: 176 * k, transformOrigin: "50% 62%" }}
        >
          <img src={`/esteira/${d.id}.webp`} alt="" draggable={false} className={`size-full object-contain transition-[filter] duration-300 ${d.why && i !== chosen ? "brightness-[0.45] saturate-50" : ""}`} />
          {chosen < 0 && (
            <span className="pointer-events-none absolute left-1/2 top-[-6%] flex -translate-x-1/2 items-center gap-1.5 whitespace-nowrap rounded-full bg-oat px-3 py-1 text-[13px] font-semibold text-cocoa-0 opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100">
              {d.title} <span className="font-medium text-cocoa-0/60">{d.why ?? d.people}</span>
            </span>
          )}
        </button>
      ))}
    </div>
  );
}
