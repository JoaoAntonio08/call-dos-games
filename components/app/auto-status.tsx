"use client";

/* Status automático: "Ausente" depois de X minutos parado e "Não perturbe" com jogo em tela cheia.
   Só vale para quem está "Disponível"; o servidor guarda só na memória e nunca troca o status escolhido. */

import { useEffect, useState } from "react";
import { gateway, useStore } from "@/lib/store";
import { Section, Toggle } from "./bits";
import { onDetectedGame } from "./jogo-app";
import { Lista } from "@/components/app/lista";

type Prefs = { idle: number; dnd: boolean };
const KEY = "cdg:status-auto";
const DEFAULTS: Prefs = { idle: 10, dnd: true };
const changed = new Set<() => void>();

function loadPrefs(): Prefs {
  try {
    return { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(KEY) || "{}") as Partial<Prefs>) };
  } catch {
    return DEFAULTS;
  }
}

function savePrefs(p: Prefs) {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* sem armazenamento: vale só agora */
  }
  for (const f of changed) f();
}

interface DesktopActivity {
  onActivity?: (cb: (a: { cheia: boolean; parado: number }) => void) => () => void;
}
const desktop = (): DesktopActivity | undefined => (typeof window === "undefined" ? undefined : (window as unknown as { cdgDesktop?: DesktopActivity }).cdgDesktop);

/** Fica ligado no app inteiro e manda ao servidor o status automático quando ele muda. */
export function AutoStatus() {
  const meId = useStore((s) => s.me?.id);
  const inCall = useStore((s) => !!meId && Object.values(s.voice).some((list) => list.some((m) => m.user_id === meId)));

  useEffect(() => {
    if (!meId) return;
    let prefs = loadPrefs();
    let lastInput = Date.now();
    let fullscreen = false;
    let game: string | null = null;
    let sent: string | null | undefined;

    const decide = (): string | null => {
      if (prefs.dnd && fullscreen && game) return "dnd";
      if (prefs.idle > 0 && !inCall && Date.now() - lastInput >= prefs.idle * 60_000) return "idle";
      return null;
    };
    const push = (force = false) => {
      const want = decide();
      if (!force && want === sent) return;
      sent = want;
      gateway.send({ op: "auto_status", status: want });
    };

    const offs: (() => void)[] = [];
    const d = desktop();
    if (d?.onActivity) {
      // no app de Windows vale o PC inteiro: jogar sem tocar na janela do app não é estar parado
      offs.push(
        d.onActivity((a) => {
          lastInput = Date.now() - a.parado * 1000;
          fullscreen = a.cheia;
          push();
        }),
      );
      offs.push(
        onDetectedGame((g) => {
          game = g;
          push();
        }),
      );
    } else {
      let last = 0;
      const touch = () => {
        const now = Date.now();
        if (now - last < 5000) return;
        last = now;
        lastInput = now;
        push();
      };
      const evs = ["pointermove", "pointerdown", "keydown", "wheel", "focus"] as const;
      for (const e of evs) window.addEventListener(e, touch, { passive: true });
      offs.push(() => evs.forEach((e) => window.removeEventListener(e, touch)));
    }
    const onPrefs = () => {
      prefs = loadPrefs();
      push();
    };
    changed.add(onPrefs);
    offs.push(() => changed.delete(onPrefs));
    // confere o relógio de vez em quando, e reenvia após a conexão voltar (o servidor esquece ao cair)
    const tick = window.setInterval(() => push(), 20_000);
    const re = window.setInterval(() => push(true), 120_000);
    offs.push(gateway.onHello(() => push(true)));
    push();
    return () => {
      window.clearInterval(tick);
      window.clearInterval(re);
      offs.forEach((f) => f());
      if (sent) gateway.send({ op: "auto_status", status: null });
    };
  }, [meId, inCall]);

  return null;
}

/** Opções na aba de configurações (discretas: uma lista de tempos e um interruptor). */
export function AutoStatusSettings() {
  const [p, setP] = useState<Prefs>(DEFAULTS);
  const [isDesktop, setIsDesktop] = useState(false);
  useEffect(() => {
    const t = window.setTimeout(() => {
      setP(loadPrefs());
      setIsDesktop(!!desktop()?.onActivity);
    }, 0);
    return () => window.clearTimeout(t);
  }, []);
  const set = (patch: Partial<Prefs>) => {
    const next = { ...p, ...patch };
    setP(next);
    savePrefs(next);
  };
  return (
    <Section title="Status automático" hint="Só muda quem está como Disponível. Em call você não fica Ausente.">
      <div className="flex items-center justify-between gap-3 py-1.5">
        <span className="text-[14.5px]">Ficar Ausente depois de</span>
        <Lista className="field h-9 !w-auto shrink-0 text-[14px]" value={p.idle} onChange={(e) => set({ idle: Number(e.target.value) })} aria-label="Ficar Ausente depois de">
          <option value={0}>Nunca</option>
          {[5, 10, 15, 30, 60].map((m) => (
            <option key={m} value={m}>
              {m === 60 ? "1 hora" : `${m} minutos`}
            </option>
          ))}
        </Lista>
      </div>
      <div className="flex items-center justify-between gap-3 py-1.5">
        <span className="text-[14.5px]">
          Não perturbe jogando em tela cheia
          {!isDesktop && <span className="block text-[12.5px] text-oat/45">Funciona no app de Windows.</span>}
        </span>
        <Toggle checked={p.dnd} onChange={(v) => set({ dnd: v })} label="Não perturbe jogando em tela cheia" disabled={!isDesktop} />
      </div>
    </Section>
  );
}
