"use client";

/* ------------------------------------------------------------------ */
/* Avisos do Fantasy fora da aba: lembrete do mercado e gol na call     */
/* ------------------------------------------------------------------ */

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Crown, X } from "lucide-react";
import { chime, useVoice } from "@/lib/voice";
import { askNotifications } from "../hype";

interface Reminder {
  server_id: string;
  server_name: string;
  comp: string;
  comp_name: string;
  round: number;
  closes_at: string;
  incomplete: boolean;
}
interface Goal {
  server_id: string;
  player: string;
  minute: number | null;
  owners: { user_id: string; name: string; points: number }[];
}

const hour = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
const plus = (n: number) => `+${n.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}`;

/** Lembrete antes do mercado fechar (só para quem ainda não mexeu no time) e aviso de gol para quem está na call. */
export function FantasyAlerts() {
  const router = useRouter();
  const v = useVoice();
  const volume = v.prefs.joinVolume;
  const [reminder, setReminder] = useState<Reminder | null>(null);
  const [goals, setGoals] = useState<(Goal & { key: number })[]>([]);

  useEffect(() => {
    const onReminder = (e: Event) => {
      const d = (e as CustomEvent<Reminder>).detail;
      setReminder(d);
      chime("ping", volume);
      try {
        if (document.hidden && "Notification" in window && Notification.permission === "granted") {
          const n = new Notification(`⏰ Mercado do Fantasy fecha às ${hour(d.closes_at)}`, {
            body: d.incomplete ? `Seu time da rodada ${d.round} está incompleto (${d.server_name}).` : `Você ainda não mexeu no time da rodada ${d.round} (${d.server_name}).`,
            tag: `fantasy-${d.server_id}-${d.round}`,
          });
          n.onclick = () => {
            window.focus();
            router.push(`/app/s/${d.server_id}/fantasy`);
            n.close();
          };
        }
      } catch {
        /* sem notificações */
      }
    };
    const onGoal = (e: Event) => {
      const d = (e as CustomEvent<Goal>).detail;
      const key = Date.now() + Math.random();
      setGoals((g) => [...g.slice(-2), { ...d, key }]);
      chime("ping", volume * 0.6);
      window.setTimeout(() => setGoals((g) => g.filter((x) => x.key !== key)), 9000);
    };
    window.addEventListener("cdg:fantasy-reminder", onReminder);
    window.addEventListener("cdg:fantasy-goal", onGoal);
    return () => {
      window.removeEventListener("cdg:fantasy-reminder", onReminder);
      window.removeEventListener("cdg:fantasy-goal", onGoal);
    };
  }, [router, volume]);

  useEffect(() => {
    if (!reminder) return;
    const t = window.setTimeout(() => setReminder(null), 60_000);
    return () => window.clearTimeout(t);
  }, [reminder]);

  return (
    <>
      {reminder && (
        <div role="alert" className="slide-in fixed right-4 top-4 z-[66] w-[min(370px,calc(100vw-32px))] overflow-hidden rounded-[18px] bg-cocoa-0 shadow-[0_18px_50px_rgb(0_0_0/0.5)]">
          <div className="h-1.5 bg-gradient-to-r from-[#ffd24a] via-honey to-[#3ecf8e]" />
          <div className="flex gap-3 p-4">
            <span className="grid size-11 shrink-0 place-items-center rounded-[14px] bg-[#ffd24a]/15 text-[#ffd24a]" aria-hidden>
              <Crown className="size-6" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="label text-honey">Fantasy · {reminder.server_name}</p>
              <p className="mt-1 text-[14.5px] leading-snug">
                O mercado da <b>rodada {reminder.round}</b> ({reminder.comp_name}) fecha às <b>{hour(reminder.closes_at)}</b>.{" "}
                {reminder.incomplete ? "Seu time ainda está incompleto." : "Você ainda não mexeu no time desta rodada."}
              </p>
              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  className="btn-ember inline-flex h-9 items-center gap-1.5 px-4 text-[13.5px]"
                  onClick={() => {
                    router.push(`/app/s/${reminder.server_id}/fantasy`);
                    setReminder(null);
                    askNotifications();
                  }}
                >
                  <Crown className="size-4" /> Escalar agora
                </button>
                <button type="button" className="press h-9 rounded-[10px] px-3 text-[13.5px] text-oat/60 hover:text-oat" onClick={() => setReminder(null)}>
                  Depois
                </button>
              </div>
            </div>
            <button type="button" onClick={() => setReminder(null)} className="press -mr-1 -mt-1 grid size-7 place-items-center rounded-full text-oat/40 hover:text-oat" aria-label="Fechar">
              <X className="size-4" />
            </button>
          </div>
        </div>
      )}
      {goals.length > 0 && (
        <div className="pointer-events-none fixed bottom-24 left-1/2 z-[65] flex w-[min(420px,calc(100vw-32px))] -translate-x-1/2 flex-col gap-2">
          {goals.map((g) => (
            <div key={g.key} role="status" className="slide-in rounded-[14px] bg-cocoa-0/95 px-4 py-2.5 text-[14px] shadow-[0_12px_36px_rgb(0_0_0/0.45)] ring-1 ring-[#3ecf8e]/30 backdrop-blur">
              <p className="font-semibold">
                ⚽ Gol do {g.player}
                {g.minute ? <span className="ml-1 font-normal text-oat/45">{g.minute}&apos;</span> : null}
              </p>
              <p className="mt-0.5 text-[13px] text-[#7ef0b4]">{g.owners.map((o) => `${plus(o.points)} para ${o.name}`).join(" · ")}</p>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
