"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { Popover } from "@base-ui/react/popover";
import { CalendarDays, ChevronLeft, ChevronRight, Clock } from "lucide-react";
import { MESES, addDays, addMonths, hexToHsv, hsvToHex, monthGrid, parseDay, parseHex, parseTime, showDay, splitDateTime, todayKey, two, type Hsv } from "@/lib/datas-cores";

/*
 * Data, hora e cor com a cara do app, no lugar das janelinhas do navegador.
 * <Quando> usa os mesmos textos de <input type="date | time | datetime-local"> e avisa com e.target.value.
 * O data-lista diz ao <Popover> de bits.tsx que clicar aqui não é clicar fora dele.
 */

type Change = (e: { target: { value: string } }) => unknown;

function Janela({ open, setOpen, trigger, label, children }: { open: boolean; setOpen: (o: boolean) => void; trigger: ReactNode; label: string; children: ReactNode }) {
  const popup = useRef<HTMLDivElement>(null);
  // no celular a janelinha pode cobrir o campo: no espaço que sobra em cima ou embaixo ela não cabe
  const phone = open && window.innerWidth < 640;
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      {trigger}
      <Popover.Portal data-lista="" className="relative z-[95]">
        <Popover.Positioner sideOffset={6} align="start" collisionPadding={8} collisionAvoidance={phone ? { side: "shift", align: "shift" } : undefined} className="outline-none">
          <Popover.Popup
            ref={popup}
            aria-label={label}
            // o teclado começa no dia marcado; sem calendário, no primeiro campo
            initialFocus={() => popup.current?.querySelector<HTMLElement>('[data-dia][tabindex="0"]') ?? true}
            className="lista-popup glass-float max-h-[calc(100dvh-16px)] sm:max-h-[var(--available-height)] max-w-[calc(100vw-16px)] overflow-y-auto rounded-[14px] bg-cocoa-2 p-3 text-oat outline-none"
          >
            {children}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

const navCls = "press grid size-8 place-items-center rounded-[8px] text-oat/60 hover:bg-oat/10 hover:text-oat";

function Calendario({ value, onPick }: { value: string; onPick: (d: string) => void }) {
  const today = todayKey();
  // o dia com o foco do teclado; o mês na tela é o dele
  const [at, setAt] = useState(value || today);
  const grid = useRef<HTMLDivElement>(null);
  const move = useRef(false);
  const [y, m] = parseDay(at)!;

  useEffect(() => {
    if (!move.current) return;
    move.current = false;
    grid.current?.querySelector<HTMLElement>(`[data-dia="${at}"]`)?.focus();
  }, [at]);

  const onKey = (e: KeyboardEvent) => {
    const step: Record<string, () => string> = {
      ArrowLeft: () => addDays(at, -1),
      ArrowRight: () => addDays(at, 1),
      ArrowUp: () => addDays(at, -7),
      ArrowDown: () => addDays(at, 7),
      PageUp: () => addMonths(at, -1),
      PageDown: () => addMonths(at, 1),
    };
    if (!step[e.key]) return;
    e.preventDefault();
    move.current = true;
    setAt(step[e.key]());
  };

  return (
    <div className="w-[252px]">
      <div className="mb-1.5 flex items-center justify-between">
        <button type="button" className={navCls} onClick={() => setAt(addMonths(at, -1))} aria-label="Mês anterior">
          <ChevronLeft className="size-4" />
        </button>
        <span className="text-[14px] font-semibold" aria-live="polite">
          {MESES[m - 1][0].toUpperCase() + MESES[m - 1].slice(1)} de {y}
        </span>
        <button type="button" className={navCls} onClick={() => setAt(addMonths(at, 1))} aria-label="Próximo mês">
          <ChevronRight className="size-4" />
        </button>
      </div>
      <div className="grid grid-cols-7 text-center text-[11px] font-semibold text-oat/40" aria-hidden>
        {["D", "S", "T", "Q", "Q", "S", "S"].map((d, i) => (
          <span key={i} className="py-1">
            {d}
          </span>
        ))}
      </div>
      <div ref={grid} className="grid grid-cols-7" onKeyDown={onKey}>
        {monthGrid(y, m).map((d) => {
          const [, mo, day] = parseDay(d)!;
          const on = d === value;
          return (
            <button
              key={d}
              type="button"
              data-dia={d}
              tabIndex={d === at ? 0 : -1}
              aria-pressed={on}
              aria-label={`${day} de ${MESES[mo - 1]}${d === today ? ", hoje" : ""}`}
              onClick={() => {
                setAt(d);
                onPick(d);
              }}
              className={`grid h-9 place-items-center rounded-[9px] text-[13.5px] tabular-nums transition-colors ${
                on ? "bg-ember font-semibold text-white" : mo === m ? "text-oat/85 hover:bg-oat/10" : "text-oat/25 hover:bg-oat/10"
              } ${d === today && !on ? "ring-1 ring-inset ring-ember/70" : ""}`}
            >
              {day}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function Relogio({ value, onPick, onDone }: { value: string; onPick: (t: string) => void; onDone: () => void }) {
  const [text, setText] = useState<string | null>(null);
  const [h, min] = (value || ":").split(":");
  const cols = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // abre já na hora marcada (só rola as colunas, nunca a página)
    cols.current?.querySelectorAll<HTMLElement>("[aria-pressed=true]").forEach((b) => (b.parentElement!.scrollTop = b.offsetTop - 42));
  }, []);
  const minutes = Array.from({ length: 12 }, (_, i) => two(i * 5));
  if (min && !minutes.includes(min)) minutes.push(min);
  const col = (items: string[], cur: string, label: string, make: (x: string) => string) => (
    <div className="relative h-[116px] flex-1 sm:h-[180px] overflow-y-auto overscroll-contain" role="group" aria-label={label}>
      {items.map((x) => (
        <button
          key={x}
          type="button"
          aria-pressed={x === cur}
          onClick={() => {
            setText(null);
            onPick(make(x));
          }}
          className={`block h-8 w-full rounded-[8px] text-[13.5px] tabular-nums ${x === cur ? "bg-ember font-semibold text-white" : "text-oat/75 hover:bg-oat/10"}`}
        >
          {x}
        </button>
      ))}
    </div>
  );
  return (
    <div className="flex w-[252px] flex-col gap-2 sm:w-[124px]">
      <input
        className="field h-9 px-2 py-0 text-center text-[14px] tabular-nums"
        value={text ?? value}
        inputMode="numeric"
        maxLength={5}
        placeholder="21:00"
        aria-label="Digitar o horário"
        onFocus={(e) => e.target.select()}
        onChange={(e) => {
          setText(e.target.value);
          // só vale com a hora completa: "2" ainda pode virar "21"
          const t = /^\d{1,2}[:h]\d{2}$|^\d{4}$/i.test(e.target.value) ? parseTime(e.target.value) : null;
          if (t) onPick(t);
        }}
        onBlur={(e) => {
          const t = parseTime(e.target.value);
          if (t && t !== value) onPick(t);
          setText(null);
        }}
        onKeyDown={(e) => {
          if (e.key !== "Enter") return;
          e.preventDefault();
          const t = parseTime(e.currentTarget.value);
          if (t) onPick(t);
          onDone();
        }}
      />
      <div ref={cols} className="flex gap-1">
        {col(Array.from({ length: 24 }, (_, i) => two(i)), h, "Hora", (x) => `${x}:${min || "00"}`)}
        {col(minutes.sort(), min, "Minuto", (x) => `${h || "00"}:${x}`)}
      </div>
    </div>
  );
}

/** Próxima hora cheia: o horário de quem escolheu só o dia. */
const nextHour = () => `${two((new Date().getHours() + 1) % 24)}:00`;

export function Quando({
  type,
  value,
  onChange,
  className = "",
  required,
  "aria-label": label,
}: {
  type: "date" | "time" | "datetime-local";
  value: string;
  onChange: Change;
  className?: string;
  /** sem o botão Limpar */
  required?: boolean;
  "aria-label": string;
}) {
  const [open, setOpen] = useState(false);
  const [day, time] = type === "time" ? ["", parseTime(value) ?? ""] : type === "date" ? [parseDay(value) ? value : "", ""] : splitDateTime(value);
  const set = (d: string, t: string) => onChange({ target: { value: type === "date" ? d : type === "time" ? t : `${d}T${t}` } });
  const pickDay = (d: string) => {
    set(d, time || nextHour());
    if (type === "date") setOpen(false);
  };
  const shown = [showDay(day), time].filter(Boolean).join(" · ");
  const Icon = type === "time" ? Clock : CalendarDays;
  const footCls = "press rounded-[8px] px-2.5 py-1.5 text-[13px] font-semibold";
  return (
    <Janela
      open={open}
      setOpen={setOpen}
      label={label}
      trigger={
        <Popover.Trigger className={`lista-botao cursor-pointer text-left ${className}`} aria-label={`${label}: ${shown || "não escolhido"}`}>
          <span className="flex w-full min-w-0 items-center justify-between gap-2">
            <span className={`min-w-0 truncate tabular-nums ${shown ? "" : "text-oat/40"}`}>{shown || (type === "time" ? "Horário" : "Escolher")}</span>
            <Icon aria-hidden className="size-4 shrink-0 opacity-55" />
          </span>
        </Popover.Trigger>
      }
    >
      <div className="flex flex-wrap justify-center gap-3">
        {type !== "time" && <Calendario value={day} onPick={pickDay} />}
        {type !== "date" && <Relogio value={time} onPick={(t) => set(day || todayKey(), t)} onDone={() => setOpen(false)} />}
      </div>
      <div className="mt-2 flex items-center justify-end gap-1 border-t border-oat/[0.07] pt-2">
        {!required && value && type !== "time" && (
          <button
            type="button"
            className={`${footCls} mr-auto text-oat/55 hover:text-oat`}
            onClick={() => {
              onChange({ target: { value: "" } });
              setOpen(false);
            }}
          >
            Limpar
          </button>
        )}
        {type === "date" ? (
          <button type="button" className={`${footCls} text-ember-2 hover:bg-oat/10`} onClick={() => pickDay(todayKey())}>
            Hoje
          </button>
        ) : (
          <button type="button" className={`${footCls} bg-ember text-white`} onClick={() => setOpen(false)}>
            Pronto
          </button>
        )}
      </div>
    </Janela>
  );
}

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

function Paleta({ value, onPick, onDone }: { value: string; onPick: (hex: string) => void; onDone: () => void }) {
  // guarda matiz e saturação: no preto e no cinza o código da cor perde os dois
  const [own, setOwn] = useState<{ hex: string; hsv: Hsv }>(() => ({ hex: value, hsv: hexToHsv(value) }));
  const [text, setText] = useState<string | null>(null);
  const hsv = own.hex === value ? own.hsv : hexToHsv(value);
  const put = (next: Hsv) => {
    const hex = hsvToHex(next);
    setOwn({ hex, hsv: next });
    setText(null);
    onPick(hex);
  };
  const drag = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    put({ h: hsv.h, s: clamp01((e.clientX - r.x) / r.width), v: 1 - clamp01((e.clientY - r.y) / r.height) });
  };
  return (
    <div className="w-[228px]">
      <div
        role="slider"
        tabIndex={0}
        aria-label="Tom: setas para os lados mudam a intensidade, para cima e para baixo o brilho"
        aria-valuenow={Math.round(hsv.v * 100)}
        aria-valuetext={`intensidade ${Math.round(hsv.s * 100)}%, brilho ${Math.round(hsv.v * 100)}%`}
        className="relative h-[140px] cursor-crosshair touch-none rounded-[10px]"
        style={{ background: `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, hsl(${hsv.h} 100% 50%))` }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          drag(e);
        }}
        onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && drag(e)}
        onKeyDown={(e) => {
          const step: Record<string, [number, number]> = { ArrowLeft: [-0.02, 0], ArrowRight: [0.02, 0], ArrowUp: [0, 0.02], ArrowDown: [0, -0.02] };
          const d = step[e.key];
          if (!d) return;
          e.preventDefault();
          put({ h: hsv.h, s: clamp01(hsv.s + d[0]), v: clamp01(hsv.v + d[1]) });
        }}
      >
        <span
          aria-hidden
          className="pointer-events-none absolute size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgb(0_0_0/0.4)]"
          style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, background: value }}
        />
      </div>
      <input type="range" className="range matiz mt-3 w-full" min={0} max={359} value={Math.min(359, Math.round(hsv.h))} onChange={(e) => put({ ...hsv, h: Number(e.target.value) })} aria-label="Cor" />
      <div className="mt-3 flex items-center gap-2">
        <span className="size-9 shrink-0 rounded-[9px] ring-1 ring-inset ring-white/15" style={{ background: value }} />
        <input
          className="field h-9 min-w-0 flex-1 px-2.5 py-0 font-mono text-[13px]"
          value={text ?? value}
          maxLength={7}
          spellCheck={false}
          aria-label="Código da cor"
          onChange={(e) => {
            setText(e.target.value);
            // com 3 letras a pessoa ainda pode estar no meio das 6
            const hex = e.target.value.replace("#", "").length === 6 ? parseHex(e.target.value) : null;
            if (hex) onPick(hex);
          }}
          onBlur={(e) => {
            const hex = parseHex(e.target.value);
            if (hex && hex !== value) onPick(hex);
            setText(null);
          }}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            const hex = parseHex(e.currentTarget.value);
            if (hex) onPick(hex);
            onDone();
          }}
        />
        <button type="button" onClick={onDone} className="press h-9 rounded-[8px] bg-ember px-2.5 text-[13px] font-semibold text-white">
          Pronto
        </button>
      </div>
    </div>
  );
}

/** Seletor de cor. Sem `children` o botão é uma amostra da cor; com eles, o que você passar. */
export function Cor({ value, onChange, className = "", "aria-label": label, children }: { value: string; onChange: Change; className?: string; "aria-label": string; children?: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <Janela
      open={open}
      setOpen={setOpen}
      label={label}
      trigger={
        <Popover.Trigger
          className={`press cursor-pointer ${children ? "" : "ring-1 ring-inset ring-white/20"} ${className}`}
          style={children ? undefined : { background: value }}
          aria-label={label}
          title={label}
        >
          {children}
        </Popover.Trigger>
      }
    >
      <Paleta value={value} onPick={(hex) => onChange({ target: { value: hex } })} onDone={() => setOpen(false)} />
    </Janela>
  );
}
