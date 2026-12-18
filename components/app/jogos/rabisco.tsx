"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Eraser, Heart, Pencil, Shuffle, Trash2, Undo2 } from "lucide-react";
import { gameAct, type GameView } from "../minigames";

/*
 * Rabisco sem Fio: frase vira desenho, desenho vira frase, de mão em mão. Quem decide tudo é o servidor
 * (backend/app/jogo_rabisco.py); aqui a pessoa vê só a parte dela da corrente até a revelação.
 */

type Stroke = { color: string; size: number; pts: number[] };
type Task = { chain: number; ready: boolean; idea?: string; prompt?: string; strokes?: Stroke[]; draft?: string; has_draft?: boolean };
type Entry = { by: string; step: number; id: number; likes: number; liked: boolean; text?: string; strokes?: Stroke[] };

const PAPER = "#ffffff";
const INKS = ["#111214", "#f23f43", "#f0b232", "#23a55a", "#00a8fc", "#5865f2", "#eb459e", "#8b5a2b", "#a0a0a8"];
const SIZES = [3, 7, 14, 28];
const MAX_POINTS = 16_000; // o servidor corta no mesmo tanto
const RATIO = 3 / 4;

function paint(c: HTMLCanvasElement, strokes: Stroke[]) {
  const ctx = c.getContext("2d");
  if (!ctx) return;
  const w = c.width;
  const h = c.height;
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, w, h);
  for (const s of strokes) {
    if (s.pts.length < 2) continue;
    ctx.strokeStyle = s.color;
    ctx.lineWidth = s.size * (w / 1000);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(s.pts[0] * w, s.pts[1] * h);
    for (let i = 2; i < s.pts.length; i += 2) ctx.lineTo(s.pts[i] * w, s.pts[i + 1] * h);
    if (s.pts.length === 2) ctx.lineTo(s.pts[0] * w + 0.1, s.pts[1] * h);
    ctx.stroke();
  }
}

/** Mantém o canvas no tamanho da caixa (4:3), nítido em tela de alta densidade, e redesenha. */
function useFitCanvas(strokes: Stroke[], extra?: React.RefObject<Stroke | null>) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const latest = useRef(strokes);
  useEffect(() => {
    latest.current = strokes;
    const c = canvas.current;
    if (c) paint(c, extra?.current ? [...strokes, extra.current] : strokes);
  }, [strokes, extra]);
  useEffect(() => {
    const el = wrap.current;
    const c = canvas.current;
    if (!el || !c) return;
    const ro = new ResizeObserver(() => {
      const dpr = window.devicePixelRatio || 1;
      const w = el.clientWidth;
      c.style.width = `${w}px`;
      c.style.height = `${w * RATIO}px`;
      c.width = Math.round(w * dpr);
      c.height = Math.round(w * RATIO * dpr);
      paint(c, latest.current);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return { wrap, canvas };
}

function loadDrawing(key: string): Stroke[] {
  try {
    const raw = typeof window === "undefined" ? null : sessionStorage.getItem(key);
    const got = raw ? (JSON.parse(raw) as Stroke[]) : [];
    return Array.isArray(got) ? got : [];
  } catch {
    return [];
  }
}

/** Só olhar: o desenho que alguém passou adiante. */
export function Drawing({ strokes, className = "" }: { strokes: Stroke[]; className?: string }) {
  const { wrap, canvas } = useFitCanvas(strokes);
  return (
    <div ref={wrap} className={`w-full ${className}`}>
      <canvas ref={canvas} className="block rounded-[12px]" aria-label={strokes.length ? "Desenho" : "Papel em branco"} role="img" />
    </div>
  );
}

/** O papel de desenho: cores, espessuras, borracha, desfazer e limpar. Avisa cada mudança (para o rascunho). */
function DrawPad({ onChange, locked, saveKey }: { onChange: (s: Stroke[]) => void; locked: boolean; saveKey: string }) {
  // o desenho em andamento fica guardado na aba: recarregar a página não apaga nada
  const [strokes, setStrokes] = useState<Stroke[]>(() => loadDrawing(saveKey));
  const [color, setColor] = useState(INKS[0]);
  const [size, setSize] = useState(7);
  const [eraser, setEraser] = useState(false);
  const current = useRef<Stroke | null>(null);
  const { wrap, canvas } = useFitCanvas(strokes, current);
  const used = strokes.reduce((n, s) => n + s.pts.length, 0);
  const full = used >= MAX_POINTS;

  const commit = (next: Stroke[]) => {
    setStrokes(next);
    onChange(next);
    try {
      sessionStorage.setItem(saveKey, JSON.stringify(next));
    } catch {
      /* aba sem espaço: segue só com o rascunho no servidor */
    }
  };
  const point = (e: React.PointerEvent) => {
    const r = canvas.current!.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
    const y = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
    return [Math.round(x * 10000) / 10000, Math.round(y * 10000) / 10000];
  };
  const redraw = () => canvas.current && paint(canvas.current, current.current ? [...strokes, current.current] : strokes);

  return (
    <div className="flex flex-col gap-2">
      <div ref={wrap} className="w-full">
        <canvas
          ref={canvas}
          className={`block touch-none rounded-[12px] ${locked ? "opacity-70" : ""}`}
          style={{ cursor: locked ? "default" : "crosshair" }}
          aria-label="Papel de desenho"
          onPointerDown={(e) => {
            if (locked || full) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            current.current = { color: eraser ? PAPER : color, size: eraser ? Math.max(size, 14) : size, pts: point(e) };
            redraw();
          }}
          onPointerMove={(e) => {
            const s = current.current;
            if (!s) return;
            const [x, y] = point(e);
            const lx = s.pts[s.pts.length - 2];
            const ly = s.pts[s.pts.length - 1];
            if (Math.hypot(x - lx, y - ly) < 0.003 || s.pts.length > 1200 || used + s.pts.length >= MAX_POINTS) return;
            s.pts.push(x, y);
            redraw();
          }}
          onPointerUp={() => {
            const s = current.current;
            current.current = null;
            if (s) commit([...strokes, s]);
          }}
        />
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {INKS.map((c) => (
          <button
            key={c}
            type="button"
            aria-label={`Cor ${c}`}
            aria-pressed={!eraser && color === c}
            onClick={() => (setColor(c), setEraser(false))}
            className="press size-7 rounded-full"
            style={{ background: c, boxShadow: !eraser && color === c ? "0 0 0 2px var(--color-cocoa-1), 0 0 0 4px var(--color-oat)" : "inset 0 0 0 1px rgba(255,255,255,.12)" }}
          />
        ))}
        <span className="mx-1 h-6 w-px bg-oat/10" />
        {SIZES.map((s) => (
          <button key={s} type="button" aria-label={`Espessura ${s}`} aria-pressed={size === s} onClick={() => setSize(s)} className={`press grid size-8 place-items-center rounded-full ${size === s ? "bg-cocoa-4" : "hover:bg-cocoa-3"}`}>
            <span className="rounded-full bg-oat" style={{ width: Math.min(18, s / 1.5 + 2), height: Math.min(18, s / 1.5 + 2) }} />
          </button>
        ))}
        <span className="mx-1 h-6 w-px bg-oat/10" />
        <button type="button" aria-pressed={eraser} onClick={() => setEraser((x) => !x)} className={`press flex h-8 items-center gap-1 rounded-full px-2.5 text-[12.5px] font-semibold ${eraser ? "bg-oat text-cocoa-0" : "text-oat/70 hover:bg-cocoa-3"}`}>
          <Eraser className="size-4" /> Borracha
        </button>
        <button type="button" disabled={!strokes.length || locked} onClick={() => commit(strokes.slice(0, -1))} aria-label="Desfazer" className="press grid size-8 place-items-center rounded-full text-oat/70 hover:bg-cocoa-3 disabled:opacity-35">
          <Undo2 className="size-4" />
        </button>
        <button type="button" disabled={!strokes.length || locked} onClick={() => commit([])} aria-label="Limpar tudo" className="press grid size-8 place-items-center rounded-full text-oat/70 hover:bg-cocoa-3 disabled:opacity-35">
          <Trash2 className="size-4" />
        </button>
        {full && <span className="text-[12px] text-honey">O papel encheu: desfaça algo para continuar.</span>}
      </div>
    </div>
  );
}

export function RabiscoView({ channelId, g, me, name }: { channelId: string; g: GameView; me: string; name: (id: string) => string }) {
  const step = Number(g.step) || 0;
  const steps = Number(g.steps) || 0;
  const order = (g.order as string[]) ?? [];
  const ready = new Set((g.ready as string[]) ?? []);
  const task = (g.task as Task | null | undefined) ?? null;
  const artistic = !!g.artistic;
  const host = g.host_id === me;
  const playing = g.phase === "write" || g.phase === "draw";

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4">
      {playing && (
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="font-display text-[19px] font-semibold">
              Etapa {step + 1} de {steps}
            </p>
            <p className="text-[13px] text-oat/55">{g.phase === "draw" ? (artistic ? "Modo artístico: sem relógio, capricha." : "Hora de desenhar.") : step === 0 ? "Comece a sua corrente." : "Adivinhe o desenho."}</p>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex -space-x-1" aria-label={`${ready.size} de ${order.length} prontos`}>
              {order.map((id) => (
                <span key={id} title={`${name(id)}${ready.has(id) ? " · pronto" : ""}`} className={`size-2.5 rounded-full ring-2 ring-cocoa-1 ${ready.has(id) ? "bg-moss" : "bg-cocoa-5"}`} />
              ))}
            </div>
            <span className="text-[12.5px] tabular-nums text-oat/55">
              {ready.size}/{order.length}
            </span>
            {host && (artistic || g.ends_at === null) && g.phase === "draw" && (
              <button type="button" onClick={() => void gameAct(channelId, { action: "proximo" })} className="press rounded-[10px] bg-cocoa-3 px-2.5 py-1 text-[12.5px] font-semibold text-oat/75 hover:bg-cocoa-4">
                Encerrar etapa
              </button>
            )}
          </div>
        </div>
      )}
      {playing && !task && <p className="rounded-[14px] bg-cocoa-2 p-5 text-center text-oat/60">Você está assistindo. Na revelação você vê todas as correntes, e entra na próxima partida.</p>}
      {playing && task && <Turn key={`${String(g.match)}-${step}`} channelId={channelId} match={String(g.match ?? "")} phase={g.phase} step={step} task={task} />}
      {(g.phase === "reveal" || g.phase === "end") && <Reveal channelId={channelId} g={g} me={me} name={name} />}
    </div>
  );
}

/** A vez de cada um numa etapa: escrever (começo ou palpite) ou desenhar. */
function Turn({ channelId, match, phase, step, task }: { channelId: string; match: string; phase: string; step: number; task: Task }) {
  const [text, setText] = useState(task.draft ?? "");
  const timer = useRef<number | null>(null);
  const saveKey = `cdg:rabisco:${channelId}:${match}:${step}`;
  const drawing = useRef<Stroke[]>(phase === "draw" ? loadDrawing(saveKey) : []);
  useEffect(
    () => () => {
      if (timer.current) window.clearTimeout(timer.current);
      // a etapa acabou (a tela troca): o desenho guardado não serve para a próxima partida
      try {
        sessionStorage.removeItem(saveKey);
      } catch {
        /* sem acesso ao armazenamento da aba */
      }
    },
    [saveKey],
  );
  // rascunho vai para o servidor aos poucos: se o tempo acabar, vale o que estiver lá
  const save = (body: Record<string, unknown>, wait: number) => {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void gameAct(channelId, { action: "rascunho", ...body }), wait);
  };
  const done = () => {
    if (timer.current) window.clearTimeout(timer.current);
    void gameAct(channelId, phase === "draw" ? { action: "pronto", strokes: drawing.current } : { action: "pronto", text: text.trim() || (step === 0 ? task.idea : "") });
  };

  return (
    <div className="flex flex-col gap-3">
      {phase === "draw" ? (
        <>
          <div className="rounded-[14px] bg-cocoa-2 px-4 py-3">
            <p className="text-[12px] font-semibold text-oat/50">Desenhe isto</p>
            <p className="font-display text-[20px] font-semibold leading-snug">“{task.prompt}”</p>
          </div>
          <DrawPad
            saveKey={saveKey}
            locked={task.ready}
            onChange={(s) => {
              drawing.current = s;
              save({ strokes: s }, 800);
            }}
          />
        </>
      ) : (
        <>
          {task.strokes ? (
            <div>
              <p className="mb-1.5 text-[12px] font-semibold text-oat/50">O que é isso?</p>
              <Drawing strokes={task.strokes} />
            </div>
          ) : (
            <p className="text-[14px] text-oat/65">Escreva uma frase para começar. Quanto mais absurda, melhor fica no fim.</p>
          )}
          <div className="flex gap-2">
            <input
              className="field h-11 flex-1"
              value={text}
              maxLength={80}
              disabled={task.ready}
              autoFocus
              placeholder={step === 0 ? task.idea : "Um gato pilotando…"}
              onChange={(e) => {
                setText(e.target.value);
                save({ text: e.target.value }, 400);
              }}
              onKeyDown={(e) => e.key === "Enter" && !task.ready && (text.trim() || step === 0) && done()}
              aria-label={step === 0 ? "Sua frase" : "Seu palpite"}
            />
            {step === 0 && !task.ready && (
              <button
                type="button"
                title="Usar a ideia sorteada"
                onClick={() => {
                  setText(task.idea ?? "");
                  save({ text: task.idea }, 0);
                }}
                className="press grid size-11 shrink-0 place-items-center rounded-[12px] bg-cocoa-3 text-oat/70 hover:bg-cocoa-4"
              >
                <Shuffle className="size-4" />
              </button>
            )}
          </div>
        </>
      )}
      <div className="flex items-center justify-end gap-2">
        {task.ready ? (
          <>
            <span className="flex items-center gap-1.5 text-[13.5px] text-moss">
              <Check className="size-4" /> Pronto. Esperando os outros…
            </span>
            <button type="button" onClick={() => void gameAct(channelId, { action: "editar" })} className="press flex items-center gap-1 rounded-[10px] px-2.5 py-1.5 text-[13px] font-semibold text-oat/65 hover:bg-cocoa-3">
              <Pencil className="size-3.5" /> Editar
            </button>
          </>
        ) : (
          <button type="button" onClick={done} disabled={phase === "write" && step > 0 && !text.trim()} className="press rounded-[12px] bg-ember px-5 py-2 text-[14px] font-semibold text-white disabled:opacity-50">
            Pronto
          </button>
        )}
      </div>
    </div>
  );
}

/** A revelação (passo a passo, quem começou avança) e, no fim, cada um folheando as correntes. */
function Reveal({ channelId, g, me, name }: { channelId: string; g: GameView; me: string; name: (id: string) => string }) {
  const shown = (g.shown as Entry[]) ?? [];
  const owner = String(g.owner ?? "");
  const chain = Number(g.chain) || 0;
  const steps = Number(g.steps) || 0;
  const order = (g.order as string[]) ?? [];
  const host = g.host_id === me;
  const end = g.phase === "end";
  const bottom = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!end) bottom.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [shown.length, end]);
  const lastOfChain = shown.length >= steps;
  const next = !lastOfChain ? "Próximo passo" : chain + 1 < steps ? "Próxima corrente" : "Ver resultado";

  return (
    <div className="flex flex-col gap-3">
      {end ? (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-[13px] font-semibold text-oat/55">Correntes:</span>
          {order.map((id, i) => (
            <button key={id} type="button" onClick={() => void gameAct(channelId, { action: "ver", card: i })} className={`press rounded-full px-3 py-1 text-[13px] font-semibold ${i === chain ? "bg-oat text-cocoa-0" : "bg-cocoa-3 text-oat/70 hover:bg-cocoa-4"}`}>
              {id === me ? "A sua" : name(id)}
            </button>
          ))}
        </div>
      ) : (
        <p className="font-display text-[19px] font-semibold">
          Corrente de {owner === me ? "você" : name(owner)} <span className="text-[14px] font-normal text-oat/45">· {chain + 1} de {steps}</span>
        </p>
      )}
      {shown.map((e) => (
        <div key={e.id} className="pop-in rounded-[14px] bg-cocoa-2 p-3">
          <div className="mb-1.5 flex items-center gap-2">
            <p className="flex-1 text-[12.5px] font-semibold text-oat/55">
              {e.by === me ? "Você" : name(e.by)} {e.strokes ? "desenhou" : e.step === 0 ? "escreveu" : "achou que era"}
            </p>
            {e.by !== me && !end && (
              <button type="button" aria-pressed={e.liked} onClick={() => void gameAct(channelId, { action: "curtir", card: e.id })} className={`press flex items-center gap-1 rounded-full px-2 py-0.5 text-[12.5px] font-semibold ${e.liked ? "bg-[#eb459e]/20 text-[#f47fbd]" : "text-oat/50 hover:bg-cocoa-3 hover:text-oat"}`}>
                <Heart className={`size-3.5 ${e.liked ? "fill-current" : ""}`} /> {e.likes || ""}
              </button>
            )}
            {(e.by === me || end) && e.likes > 0 && (
              <span className="flex items-center gap-1 text-[12.5px] text-[#f47fbd]">
                <Heart className="size-3.5 fill-current" /> {e.likes}
              </span>
            )}
          </div>
          {e.strokes ? <Drawing strokes={e.strokes} className="mx-auto max-w-md" /> : <p className="font-display text-[18px] font-semibold leading-snug">“{e.text}”</p>}
        </div>
      ))}
      <div ref={bottom} className="flex items-center justify-end gap-2 pt-1">
        {end ? (
          <button type="button" onClick={() => void gameAct(channelId, { action: "nova" })} className="press rounded-[12px] bg-ember px-5 py-2 text-[14px] font-semibold text-white">
            Nova partida
          </button>
        ) : host ? (
          <button type="button" onClick={() => void gameAct(channelId, { action: "proximo" })} className="press rounded-[12px] bg-ember px-5 py-2 text-[14px] font-semibold text-white">
            {next}
          </button>
        ) : (
          <span className="text-[13px] text-oat/50">Quem começou o jogo vai mostrando os passos.</span>
        )}
      </div>
    </div>
  );
}
