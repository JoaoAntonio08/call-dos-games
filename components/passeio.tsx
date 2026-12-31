"use client";

// O passeio pela casa: quem anda é a rolagem. Os quadros vão chegando aos poucos; enquanto falta algum, vale o mais perto.
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { FILES, LAST, loadOrder, lookAt, nearestLoaded, roomAt, shows, STOPS } from "@/lib/passeio";

const url = (small: boolean, i: number) => `/casa/${small ? "p" : "g"}/${String(i + 1).padStart(3, "0")}.webp`;

export function Passeio({ children }: { /** o topo da página, por cima da cena */ children: React.ReactNode }) {
  const root = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const texts = useRef<(HTMLDivElement | null)[]>([]);
  const wheel = useRef<HTMLSpanElement>(null);
  const [room, setRoom] = useState(0);

  useEffect(() => {
    const el = root.current!;
    const cv = canvas.current!;
    const g = cv.getContext("2d")!;
    const small = window.innerWidth < 800;
    const net = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
    // quem pediu menos movimento ou economia de dados vê uma imagem parada por cômodo
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches || !!net?.saveData;
    const imgs = new Map<number, HTMLImageElement>();
    const queue = still ? STOPS.map((s) => Math.round(Math.max(0, Math.min(LAST, s.from + 14)) / 2)) : loadOrder();
    let alive = true;
    let busy = 0;
    let moved = still;
    let next = 0;
    const coarse = Math.ceil(FILES / 8);
    const pump = () => {
      // antes de a pessoa rolar, só o rascunho da casa; o resto vem depois do primeiro movimento
      while (alive && busy < 6 && next < queue.length && (moved || next < coarse)) {
        const i = queue[next++];
        const im = new Image();
        busy++;
        im.onload = im.onerror = () => {
          busy--;
          if (im.naturalWidth) imgs.set(i, im);
          drawn = -1;
          pump();
        };
        im.src = url(small, i);
      }
    };

    let f = 0;
    let drawn = -1;
    let raf = 0;
    let last = 0;
    let seen = true;
    const size = () => {
      const k = Math.min(small ? 1.5 : 1.25, window.devicePixelRatio || 1);
      cv.width = Math.round(cv.clientWidth * k);
      cv.height = Math.round(cv.clientHeight * k);
      drawn = -1;
    };
    const put = (im: HTMLImageElement, at: number, alpha: number) => {
      const s = Math.max(cv.width / im.naturalWidth, cv.height / im.naturalHeight);
      const w = im.naturalWidth * s;
      const h = im.naturalHeight * s;
      g.globalAlpha = alpha;
      g.drawImage(im, (cv.width - w) * lookAt(at), (cv.height - h) / 2, w, h);
    };
    const step = (now: number) => {
      if (!seen) return;
      raf = requestAnimationFrame(step);
      const r = el.getBoundingClientRect();
      const p = Math.max(0, Math.min(1, -r.top / Math.max(1, r.height - window.innerHeight)));
      const goal = p * LAST;
      if (p > 0.002 && !moved) {
        moved = true;
        pump();
      }
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      f = still ? goal : f + (goal - f) * (1 - Math.exp(-dt * 9));
      if (Math.abs(goal - f) < 0.05) f = goal;
      if (Math.abs(f - drawn) < 0.02) return;
      const spot = f / 2;
      const a = nearestLoaded(Math.floor(spot), (i) => imgs.has(i));
      if (a >= 0) {
        put(imgs.get(a)!, f, 1);
        const b = imgs.get(Math.floor(spot) + 1);
        if (b && a === Math.floor(spot) && spot > a) put(b, f, spot - a);
        cv.style.opacity = "1";
      }
      drawn = f;
      STOPS.forEach((s, i) => {
        const t = texts.current[i];
        if (!t) return;
        const o = shows(s, f);
        t.style.opacity = String(o);
        t.style.transform = `translateY(${(1 - o) * 16}px)`;
        t.style.visibility = o > 0.02 ? "visible" : "hidden";
      });
      if (wheel.current) wheel.current.style.opacity = f < 6 ? "1" : "0";
      setRoom(roomAt(f));
    };
    size();
    const io = new IntersectionObserver(([e]) => {
      const was = seen;
      seen = e.isIntersecting;
      if (seen && !was) raf = requestAnimationFrame(step);
    });
    io.observe(el);
    window.addEventListener("resize", size);
    raf = requestAnimationFrame(step);
    const t = window.setTimeout(pump, 400);
    return () => {
      alive = false;
      window.clearTimeout(t);
      cancelAnimationFrame(raf);
      io.disconnect();
      window.removeEventListener("resize", size);
    };
  }, []);

  const goTo = (i: number) => {
    const el = root.current;
    if (!el) return;
    const s = STOPS[i];
    const f = i === 0 ? 0 : i === STOPS.length - 1 ? LAST : (s.from + s.to) / 2;
    window.scrollTo({ top: el.offsetTop + (f / LAST) * (el.offsetHeight - window.innerHeight), behavior: "smooth" });
  };

  return (
    <section ref={root} aria-label="Passeio pela casa" className="relative h-[620vh] sm:h-[760vh]">
      <div className="sticky top-0 h-svh overflow-hidden bg-[#06070f]">
        <picture>
          <source media="(max-width: 799px)" srcSet={url(true, 0)} />
          <img src={url(false, 0)} alt="A casa do Call dos Games à noite, com as luzes acesas e a porta aberta" fetchPriority="high" className="absolute inset-0 size-full object-cover" draggable={false} />
        </picture>
        <canvas ref={canvas} aria-hidden className="absolute inset-0 size-full" style={{ opacity: 0 }} />
        <span aria-hidden className="absolute inset-0" style={{ background: "linear-gradient(90deg, rgb(6 7 16 / 0.6), transparent 60%), linear-gradient(0deg, rgb(6 7 16 / 0.75), transparent 46%), linear-gradient(180deg, rgb(6 7 16 / 0.55), transparent 16%)" }} />
        <div className="absolute inset-x-0 top-0 z-20">{children}</div>
        {STOPS.map((s, i) => {
          const Title = i === 0 ? "h1" : "h2";
          return (
            <div
              key={s.nav}
              ref={(el) => {
                texts.current[i] = el;
              }}
              className="absolute bottom-[clamp(84px,14vh,130px)] left-5 right-5 max-w-[640px] sm:left-[5vw] sm:right-auto"
              style={{ textShadow: "0 2px 26px rgb(0 0 0 / 0.8)", opacity: i ? 0 : 1, visibility: i ? "hidden" : "visible" }}
            >
              <Title className="font-display text-[clamp(42px,6vw,84px)] font-bold leading-none tracking-[-0.02em]">{s.title}</Title>
              <p className="mt-3 max-w-[30ch] text-[clamp(16px,1.5vw,20px)] leading-relaxed text-oat/85 sm:max-w-[46ch]">{s.text}</p>
              {(i === 0 || i === STOPS.length - 1) && (
                <div className="mt-6 flex flex-wrap gap-3" style={{ textShadow: "none" }}>
                  <Link href="/criar-conta" className="btn-ember px-6 py-3.5 text-[16px]">
                    Criar conta
                  </Link>
                  <Link href="/demo" className="btn-quiet bg-black/45 px-5 py-3.5 text-[15px] backdrop-blur-sm">
                    Ver por dentro, sem conta
                  </Link>
                </div>
              )}
            </div>
          );
        })}
        <nav aria-label="Cômodos da casa" className="absolute right-6 top-1/2 z-20 hidden -translate-y-1/2 flex-col items-end gap-1 rounded-[16px] bg-[#0a0b14]/65 px-3 py-2.5 md:flex">
          {STOPS.map((s, i) => (
            <button key={s.nav} type="button" onClick={() => goTo(i)} aria-current={room === i ? "step" : undefined} className={`press rounded-[8px] px-2 py-1 text-[14px] font-semibold transition-colors ${room === i ? "text-ember-2" : "text-oat/60 hover:text-oat"}`}>
              {s.nav}
            </button>
          ))}
        </nav>
        <span ref={wheel} aria-hidden className="absolute bottom-7 left-1/2 h-11 w-7 -translate-x-1/2 rounded-full border-2 border-oat/70 transition-opacity duration-300">
          <i className="passeio-roda absolute left-1/2 top-2 h-2.5 w-1 -translate-x-1/2 rounded-full bg-oat" />
        </span>
        <a href="#conteudo" className="absolute bottom-6 right-6 z-20 rounded-[10px] px-2 py-1 text-[13.5px] font-semibold text-oat/60 hover:text-oat">
          Pular o passeio
        </a>
      </div>
    </section>
  );
}
