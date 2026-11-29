"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { comboFromEvent, comboOf, keysOf, matches, SHORTCUTS, usedBy, useShortcuts, validCombo, type ShortcutAction } from "@/lib/shortcuts";
import { openModal, toast, toggleUI, useUI } from "@/lib/ui";
import { useVoice } from "@/lib/voice";

// enquanto a pessoa escolhe uma combinação nova, os atalhos ficam parados
let capturing = false;

/** Escuta o teclado no app inteiro e roda as ações. */
export function ShortcutsHost() {
  const v = useVoice();
  const router = useRouter();
  const voice = useRef(v);
  useEffect(() => {
    voice.current = v;
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (capturing) return;
      const v = voice.current;
      const run = (fn: () => void) => {
        e.preventDefault();
        fn();
      };
      if (matches("settings", e)) return run(() => openModal({ kind: "settings" }));
      if (matches("shortcuts", e)) return run(() => openModal({ kind: "settings", tab: "atalhos" }));
      if (v.channelId) {
        if (matches("mute", e))
          return run(() => {
            if (v.prefs.ptt) toast("Com apertar para falar ligado, o microfone segue a tecla de falar.");
            else void v.call.toggleMic();
          });
        if (matches("deafen", e)) return run(() => v.setDeaf(!v.deaf));
        if (matches("leave", e)) return run(() => void v.leave());
        if (matches("focus", e)) return run(() => toggleUI("focus"));
      }
      if (useUI.getState().modal) return;
      const up = matches("prevChannel", e);
      if (up || matches("nextChannel", e)) {
        const links = [...document.querySelectorAll<HTMLAnchorElement>("a[data-nav-channel]")];
        if (!links.length) return;
        const here = links.findIndex((a) => a.pathname === location.pathname);
        const next = links[(here + (up ? -1 : 1) + links.length) % links.length];
        if (next) run(() => router.push(next.pathname));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [router]);

  return null;
}

function Keys({ combo }: { combo: string }) {
  return (
    <span className="flex flex-wrap items-center gap-1">
      {keysOf(combo).map((k, i) => (
        <kbd key={i} className="min-w-[26px] rounded-[6px] bg-cocoa-0 px-1.5 py-0.5 text-center font-sans text-[12.5px] font-semibold text-oat/85 ring-1 ring-white/[0.08]">
          {k}
        </kbd>
      ))}
    </span>
  );
}

/** Aba "Atalhos" das configurações: ver e trocar cada combinação. */
export function ShortcutsTab() {
  const custom = useShortcuts((s) => s.custom);
  const set = useShortcuts((s) => s.set);
  const [editing, setEditing] = useState<ShortcutAction | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!editing) return;
    capturing = true;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.code === "Escape" && !e.ctrlKey && !e.altKey) {
        setEditing(null);
        setError("");
        return;
      }
      const combo = comboFromEvent(e);
      if (!combo) return;
      if (!validCombo(combo)) return setError("Use Ctrl ou Alt junto (ou uma tecla F), para não atrapalhar quem está digitando.");
      const other = usedBy(combo, editing);
      if (other) return setError(`Essa combinação já é de "${SHORTCUTS.find((s) => s.id === other)!.label}".`);
      set(editing, combo === SHORTCUTS.find((s) => s.id === editing)!.def ? null : combo);
      setEditing(null);
      setError("");
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      capturing = false;
      window.removeEventListener("keydown", onKey, true);
    };
  }, [editing, set]);

  return (
    <div className="max-w-xl">
      <h2 className="mb-2 pr-10 font-display text-[30px] leading-tight">Atalhos</h2>
      <p className="mb-6 text-[14px] text-oat/55">Valem com o app aberto. A tecla de apertar para falar fica em Voz e vídeo.</p>
      <ul className="divide-y divide-white/[0.05] rounded-[14px] bg-cocoa-3">
        {SHORTCUTS.map((s) => {
          const combo = comboOf(s.id, custom);
          const changed = !!custom[s.id];
          const now = editing === s.id;
          return (
            <li key={s.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="text-[14.5px]">{s.label}</p>
                {s.hint && <p className="text-[12.5px] text-oat/45">{s.hint}</p>}
              </div>
              {now ? <span className="text-[13px] font-semibold text-ember-2">Aperte a combinação nova (Esc cancela)</span> : <Keys combo={combo} />}
              <div className="flex gap-1">
                <button
                  type="button"
                  onClick={() => (setError(""), setEditing(now ? null : s.id))}
                  className="press rounded-[8px] px-2.5 py-1 text-[13px] font-semibold text-oat/70 hover:bg-cocoa-4 hover:text-oat"
                >
                  {now ? "Cancelar" : "Trocar"}
                </button>
                {changed && !now && (
                  <button type="button" onClick={() => set(s.id, null)} className="press rounded-[8px] px-2.5 py-1 text-[13px] font-semibold text-oat/50 hover:bg-cocoa-4 hover:text-oat">
                    Padrão
                  </button>
                )}
              </div>
              {now && error && <p className="w-full text-[13px] text-[#ff8f92]">{error}</p>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
