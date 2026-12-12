"use client";

/* Painel do servidor (só admin): horas de call, pico, canais mais usados e calls por dia. */

import { useEffect, useState } from "react";
import { api, errorText } from "@/lib/api";

type Painel = {
  call_hours_7d: number;
  call_hours_prev_7d: number;
  most_people_7d: number;
  messages_7d: number;
  peak_hour: number | null;
  by_hour: number[];
  top_voice: { id: string; name: string; hours: number } | null;
  top_text: { id: string; name: string; messages: number } | null;
  days: { day: string; hours: number }[];
};

const num = (n: number) => n.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
const hrs = (n: number) => (n < 1 ? `${Math.round(n * 60)} min` : `${num(n)} h`);

function Tile({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rounded-[14px] bg-cocoa-2 p-3.5">
      <p className="text-[12.5px] font-medium text-oat/50">{label}</p>
      <p className="mt-1 truncate font-display text-[22px] font-semibold leading-tight">{value}</p>
      {note && <p className="mt-0.5 line-clamp-2 text-[12px] leading-snug text-oat/45">{note}</p>}
    </div>
  );
}

/** Barras de uma série só: topo arredondado, 2px de folga, valor no hover/foco. */
function Bars({ items, label }: { items: { key: string; label: string; tip: string; value: number }[]; label: string }) {
  const max = Math.max(...items.map((i) => i.value), 0);
  const [hover, setHover] = useState<number | null>(null);
  return (
    <figure className="relative">
      <div className="flex h-[150px] items-end gap-[2px] border-b border-oat/10" role="list" aria-label={label}>
        {items.map((it, i) => (
          <div
            key={it.key}
            role="listitem"
            tabIndex={0}
            aria-label={`${it.tip}: ${hrs(it.value)}`}
            onMouseEnter={() => setHover(i)}
            onMouseLeave={() => setHover(null)}
            onFocus={() => setHover(i)}
            onBlur={() => setHover(null)}
            className="group relative flex h-full flex-1 cursor-default items-end outline-none"
          >
            <span
              className={`block w-full rounded-t-[4px] transition-colors ${hover === i ? "bg-ember-2" : "bg-ember"}`}
              style={{ height: max ? `${Math.max(it.value > 0 ? 3 : 0, (it.value / max) * 100)}%` : 0 }}
            />
            {hover === i && (
              <span className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1.5 -translate-x-1/2 whitespace-nowrap rounded-[8px] bg-cocoa-0 px-2 py-1 text-[12px] shadow-lg">
                <span className="text-oat/55">{it.tip}</span> <strong className="font-semibold">{hrs(it.value)}</strong>
              </span>
            )}
          </div>
        ))}
      </div>
      <div className="mt-1 flex gap-[2px]" aria-hidden>
        {items.map((it, i) => (
          <span key={it.key} className="flex-1 text-center text-[10.5px] tabular-nums text-oat/40">
            {i % Math.ceil(items.length / 7) === 0 || i === items.length - 1 ? it.label : ""}
          </span>
        ))}
      </div>
    </figure>
  );
}

export function PainelTab({ serverId }: { serverId: string }) {
  const [data, setData] = useState<Painel | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let alive = true;
    api<Painel>(`/servers/${serverId}/painel`).then(
      (d) => alive && setData(d),
      (e) => alive && setError(errorText(e)),
    );
    return () => {
      alive = false;
    };
  }, [serverId]);

  if (error) return <p className="text-[14px] text-rust">{error}</p>;
  if (!data) return <p className="py-10 text-center text-[13px] text-oat/40">Carregando…</p>;

  const diff = data.call_hours_7d - data.call_hours_prev_7d;
  const weekday = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString("pt-BR", { weekday: "short", day: "numeric" });
  const empty = data.days.every((d) => d.hours === 0);
  return (
    <div>
      <p className="mb-4 text-[13.5px] text-oat/55">Só quem administra vê. Conta as calls com 2 pessoas ou mais, inclusive as privadas.</p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Tile
          label="Horas de call (7 dias)"
          value={hrs(data.call_hours_7d)}
          note={data.call_hours_prev_7d || data.call_hours_7d ? `${diff >= 0 ? "+" : "−"}${hrs(Math.abs(diff))} que na semana anterior` : undefined}
        />
        <Tile label="Horário de pico" value={data.peak_hour === null ? "—" : `${data.peak_hour}h às ${(data.peak_hour + 1) % 24}h`} note="últimos 30 dias" />
        <Tile label="Call mais usada" value={data.top_voice?.name ?? "—"} note={data.top_voice ? `${hrs(data.top_voice.hours)} em 30 dias` : undefined} />
        <Tile label="Canal de texto mais ativo" value={data.top_text ? `#${data.top_text.name}` : "—"} note={data.top_text ? `${num(data.top_text.messages)} mensagens em 30 dias` : undefined} />
      </div>
      <div className="mt-5 rounded-[14px] bg-cocoa-2 p-4">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
          <p className="shrink-0 font-semibold">Call por dia</p>
          <p className="text-[12px] text-oat/45">últimos 14 dias · mais gente junta na semana: {data.most_people_7d || "—"}</p>
        </div>
        {empty ? (
          <p className="py-10 text-center text-[13px] text-oat/40">Ainda sem call com 2 pessoas ou mais nesses dias.</p>
        ) : (
          <Bars label="Horas de call por dia" items={data.days.map((d) => ({ key: d.day, label: d.day.slice(8), tip: weekday(d.day), value: d.hours }))} />
        )}
      </div>
      <p className="mt-3 text-[12px] text-oat/40">{num(data.messages_7d)} mensagens nos canais de texto nesta semana.</p>
    </div>
  );
}
