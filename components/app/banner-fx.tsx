"use client";

// O banner em pontos ou letras (lib/banner-fx.ts). Pinta uma vez e pronto; só mexe com o pulso ligado e o cartão na tela.
import { useEffect, useRef, useState } from "react";
import { cellsOf, coverCrop, STEP } from "@/lib/banner-fx";
import type { BannerFx } from "@/lib/types";

const PULSE_MS = 66;

export function BannerFxLayer({ src, fx, still, step = STEP, onFail, className = "" }: { src: string; fx: BannerFx; /** nunca mexe (as miniaturas da escolha) */ still?: boolean; step?: number; onFail?: () => void; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const fail = useRef(onFail);
  useEffect(() => {
    fail.current = onFail;
  });
  useEffect(() => {
    let live = true;
    const el = new Image();
    el.crossOrigin = "anonymous";
    el.onload = () => live && setImg(el);
    el.onerror = () => live && fail.current?.();
    // endereço próprio: a mesma imagem guardada sem a permissão de leitura não serve para o canvas
    el.src = src.startsWith("data:") || src.startsWith("blob:") ? src : `${src}${src.includes("?") ? "&" : "?"}fx=1`;
    return () => {
      live = false;
    };
  }, [src]);

  const { style, tint, pulse } = fx;
  useEffect(() => {
    const cv = ref.current;
    if (!cv || !img) return;
    let raf = 0;
    let last = 0;
    let data: Uint8ClampedArray | null = null;
    let nx = 0;
    let ny = 0;
    const paint = (t: number) => {
      const g = cv.getContext("2d");
      if (!g || !data) return;
      const k = cv.width / Math.max(1, cv.clientWidth);
      const s = step * k;
      g.fillStyle = "#0b0c12";
      g.fillRect(0, 0, cv.width, cv.height);
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.font = `800 ${s * 1.5}px Consolas, Menlo, monospace`;
      for (const c of cellsOf(data, nx, ny, { style, tint, pulse }, t)) {
        g.fillStyle = c.color;
        const x = (c.x + 0.5) * s;
        const y = (c.y + 0.5) * s;
        if (style === "letras") g.fillText(c.char, x, y);
        else {
          g.beginPath();
          g.arc(x, y, s * 0.56 * Math.sqrt(c.light), 0, Math.PI * 2);
          g.fill();
        }
      }
    };
    const measure = () => {
      const w = cv.clientWidth;
      const h = cv.clientHeight;
      if (!w || !h) return;
      const k = Math.min(2, window.devicePixelRatio || 1);
      cv.width = Math.round(w * k);
      cv.height = Math.round(h * k);
      nx = Math.ceil(w / step);
      ny = Math.ceil(h / step);
      const tiny = document.createElement("canvas");
      tiny.width = nx;
      tiny.height = ny;
      const q = tiny.getContext("2d", { willReadFrequently: true })!;
      const c = coverCrop(img.naturalWidth, img.naturalHeight, w, h);
      try {
        q.drawImage(img, c.sx, c.sy, c.sw, c.sh, 0, 0, nx, ny);
        data = q.getImageData(0, 0, nx, ny).data;
      } catch {
        return fail.current?.();
      }
      paint(performance.now() / 1000);
    };
    const ro = new ResizeObserver(measure);
    ro.observe(cv);
    if (pulse && !still && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const loop = (now: number) => {
        raf = requestAnimationFrame(loop);
        const root = document.documentElement.dataset;
        if (now - last < PULSE_MS || "longe" in root || "assistindo" in root) return;
        last = now;
        paint(now / 1000);
      };
      raf = requestAnimationFrame(loop);
    }
    return () => {
      ro.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [img, style, tint, pulse, still, step]);
  return <canvas ref={ref} className={`absolute inset-0 size-full ${className}`} aria-hidden />;
}
