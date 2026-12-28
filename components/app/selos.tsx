"use client";

// Selos de participação: 10 minutos numa call acompanhado durante uma data do calendário (backend/app/selos.py).
import { useEffect } from "react";
import { useEventPrefs } from "@/lib/efeitos";
import { dateInfo } from "@/lib/eventos-app";
import { toast } from "@/lib/ui";

export interface EventBadge {
  event: string;
  year: number;
}

export function EventBadges({ list, className = "" }: { list: EventBadge[] | undefined; className?: string }) {
  const known = (list ?? []).flatMap((b) => {
    const info = dateInfo(b.event, b.year);
    return info ? [{ ...b, ...info }] : [];
  });
  if (!known.length) return null;
  return (
    <div className={className}>
      <p className="label mb-1.5 text-oat/40">Esteve na call</p>
      <ul className="flex flex-wrap gap-1.5">
        {known.map((b) => (
          <li
            key={`${b.event}-${b.year}`}
            title={`${b.name} · ${b.year}`}
            aria-label={`${b.name}, ${b.year}`}
            className="flex items-center gap-1 rounded-full bg-oat/[0.07] py-0.5 pl-1.5 pr-2 text-[11.5px] font-semibold tabular-nums text-oat/60"
          >
            <span className="text-[14px] leading-none" aria-hidden>
              {b.icon}
            </span>
            {b.year}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Avisa quando o selo chega. Quem desligou os eventos (ou este) ganha em silêncio. */
export function SeloAlert() {
  useEffect(() => {
    const on = (e: Event) => {
      const { event, year } = (e as CustomEvent<EventBadge>).detail;
      const info = dateInfo(event, year);
      const prefs = useEventPrefs.getState();
      if (!info || !prefs.app || prefs.hidden.includes(`app:${event}-${year}`)) return;
      toast(`${info.icon} Selo novo no seu perfil: ${info.name}.`);
    };
    window.addEventListener("cdg:selo", on);
    return () => window.removeEventListener("cdg:selo", on);
  }, []);
  return null;
}
