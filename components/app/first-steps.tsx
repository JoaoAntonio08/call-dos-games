"use client";

// Primeiros passos: um cartão no canto para quem acabou de criar a conta.
// Cada passo se marca sozinho quando a pessoa faz a coisa. Some ao terminar tudo ou ao fechar.
import { useEffect, useState } from "react";
import { Check, X } from "lucide-react";
import { useStore } from "@/lib/store";
import { openModal } from "@/lib/ui";
import { useVoice } from "@/lib/voice";

const NEW_FOR_MS = 14 * 24 * 3600 * 1000;

type Saved = { closed?: boolean; call?: boolean; app?: boolean };

const keyOf = (uid: string) => `cdg:primeiros-passos:${uid}`;

function read(uid: string): Saved {
  try {
    return JSON.parse(localStorage.getItem(keyOf(uid)) || "{}") as Saved;
  } catch {
    return {};
  }
}

function write(uid: string, v: Saved) {
  try {
    localStorage.setItem(keyOf(uid), JSON.stringify(v));
  } catch {
    /* sem armazenamento: vale só nesta aba */
  }
}

/** Conta criada há pouco (14 dias). */
export function isNewAccount(createdAt?: string, within = NEW_FOR_MS): boolean {
  const t = createdAt ? Date.parse(createdAt) : NaN;
  return Number.isFinite(t) && Date.now() - t < within;
}

export function FirstSteps() {
  const me = useStore((s) => s.me);
  const hasServer = useStore((s) => Object.keys(s.servers).length > 0);
  const hasFriend = useStore((s) => s.friends.some((f) => f.relation === "friends" || f.relation === "outgoing"));
  const voice = useVoice();
  // o que ficou guardado: lido na hora de desenhar, e "rev" força desenhar de novo depois de gravar
  const [, setRev] = useState(0);
  const saved: Saved | null = me ? read(me.id) : null;
  const inCall = !!voice.channelId;

  // entrou numa call uma vez: fica marcado
  useEffect(() => {
    if (me && inCall && !read(me.id).call) write(me.id, { ...read(me.id), call: true });
  }, [me, inCall]);

  if (!me || !saved || saved.closed || !isNewAccount(me.created_at)) return null;

  const update = (p: Saved) => {
    write(me.id, { ...read(me.id), ...p });
    setRev((r) => r + 1);
  };
  const steps: { done: boolean; title: string; action?: [string, () => void] }[] = [
    { done: !!me.avatar, title: "Pôr uma foto no perfil", action: ["Abrir perfil", () => openModal({ kind: "settings", tab: "perfil" })] },
    { done: hasServer, title: "Criar ou entrar num servidor", action: ["Criar servidor", () => openModal({ kind: "create-server" })] },
    { done: hasFriend, title: "Adicionar alguém como amigo" },
    { done: !!saved.call || inCall, title: "Entrar numa call de voz" },
    {
      done: !!saved.app,
      title: "Baixar o app no PC ou no celular",
      action: ["Ver downloads", () => (update({ app: true }), openModal({ kind: "settings", tab: "baixar" }))],
    },
  ];
  const left = steps.filter((s) => !s.done).length;
  if (left === 0) return null;

  return (
    <aside aria-label="Primeiros passos" className="slide-in glass-float fixed bottom-5 right-5 z-40 hidden w-[300px] rounded-[16px] bg-cocoa-2 p-4 ring-1 ring-white/[0.06] md:block">
      <div className="flex items-start gap-2">
        <div className="flex-1">
          <p className="font-display text-[19px] leading-tight">Primeiros passos</p>
          <p className="text-[12.5px] text-oat/50">
            {steps.length - left} de {steps.length} feitos
          </p>
        </div>
        <button type="button" onClick={() => update({ closed: true })} aria-label="Fechar primeiros passos" className="press -mr-1 -mt-1 rounded-md p-1.5 text-oat/50 hover:text-oat">
          <X className="size-4" />
        </button>
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-cocoa-4">
        <div className="h-full rounded-full bg-moss transition-[width] duration-500" style={{ width: `${((steps.length - left) / steps.length) * 100}%` }} />
      </div>
      <ul className="mt-3 space-y-1.5">
        {steps.map((s) => (
          <li key={s.title} className="flex items-center gap-2 text-[13.5px]">
            <span className={`grid size-5 shrink-0 place-items-center rounded-full ${s.done ? "bg-moss text-oat" : "ring-1 ring-oat/25"}`}>{s.done && <Check className="size-3" />}</span>
            <span className={`min-w-0 flex-1 ${s.done ? "text-oat/40 line-through" : ""}`}>{s.title}</span>
            {!s.done && s.action && (
              <button type="button" onClick={s.action[1]} className="press shrink-0 rounded-[8px] px-2 py-1 text-[12.5px] font-semibold text-ember-2 hover:bg-cocoa-4">
                {s.action[0]}
              </button>
            )}
          </li>
        ))}
      </ul>
      <button type="button" onClick={() => update({ closed: true })} className="mt-3 text-[12.5px] font-semibold text-oat/45 hover:text-oat">
        Já sei usar, pode fechar
      </button>
    </aside>
  );
}
