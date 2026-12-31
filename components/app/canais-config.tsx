"use client";

// Configurações do servidor > Canais: a lista arrumada por categoria, como no Discord.
// Arrasta pela alça (com ponteiro, não com o arrastar do navegador: assim vale no celular e no app de Windows),
// anda com as setas, e o lápis abre o que o canal tem dentro.
import { useEffect, useRef, useState, type PointerEvent as RPointer } from "react";
import { ArrowDown, ArrowUp, ChevronDown, FolderPlus, GripVertical, Hash, Lock, Pencil, Plus, Trash2, Volume2 } from "lucide-react";
import { api, errorText } from "@/lib/api";
import { placeCategory, placeChannel, sectionsOf, stepCategory, stepChannel } from "@/lib/ordem-canais";
import { saveLayout } from "@/lib/salvar-canais";
import type { Category, Channel, Server } from "@/lib/types";
import { ask, openModal, toast } from "@/lib/ui";
import { ChannelAccess } from "./cargos";
import { Lista } from "./lista";
import { SLOW } from "@/lib/modo-lento";

type Drag = { kind: "channel" | "category"; id: string; type?: Channel["type"] };
/** onde vai cair: na seção `sec` ("" = sem categoria), antes de `before` ou no fim */
type Spot = { sec: string; before?: string };

const btn = "press grid size-8 shrink-0 place-items-center rounded-md text-oat/50 hover:bg-cocoa-4 hover:text-oat disabled:pointer-events-none disabled:opacity-25";
const gripCls = "grid h-9 w-6 shrink-0 cursor-grab touch-none place-items-center rounded-md text-oat/30 hover:text-oat/70 active:cursor-grabbing";
const line = "pointer-events-none absolute inset-x-1 z-10 h-0.5 rounded-full bg-ember";

function scrollerOf(el: HTMLElement | null): HTMLElement | null {
  for (let p = el?.parentElement; p; p = p.parentElement) if (/auto|scroll/.test(getComputedStyle(p).overflowY)) return p;
  return null;
}

export function ChannelsEditor({ server }: { server: Server }) {
  const sections = sectionsOf(server);
  const [open, setOpen] = useState<string | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [spot, setSpot] = useState<Spot | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const live = useRef<{ spot: Spot | null; y: number; stop: () => void } | null>(null);
  useEffect(() => () => live.current?.stop(), []);

  /** Onde o item cairia com o ponteiro nesta altura. */
  const find = (d: Drag, y: number): Spot | null => {
    const secs = [...(list.current?.querySelectorAll<HTMLElement>("[data-sec]") ?? [])];
    const below = (el: HTMLElement) => {
      const r = el.getBoundingClientRect();
      return y < r.top + r.height / 2;
    };
    if (d.kind === "category") {
      const cats = secs.filter((s) => s.dataset.sec);
      return { sec: cats.find((s) => s.dataset.sec !== d.id && below(s))?.dataset.sec ?? "" };
    }
    const sec = secs.find((s) => y < s.getBoundingClientRect().bottom) ?? secs.at(-1);
    if (!sec) return null;
    const rows = [...sec.querySelectorAll<HTMLElement>(`[data-canal][data-tipo="${d.type}"]`)].filter((r) => r.dataset.canal !== d.id);
    return { sec: sec.dataset.sec ?? "", before: rows.find(below)?.dataset.canal };
  };

  const start = (d: Drag) => (e: RPointer<HTMLElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    live.current?.stop();
    const grip = e.currentTarget;
    const id = e.pointerId;
    grip.setPointerCapture(id);
    const box = scrollerOf(list.current);
    const y0 = e.clientY;
    let moved = false;
    const place = () => {
      const now = live.current;
      if (!now || !moved) return;
      now.spot = find(d, now.y);
      setSpot(now.spot);
    };
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== id || !live.current) return;
      live.current.y = ev.clientY;
      if (!moved && Math.abs(ev.clientY - y0) < 4) return;
      if (!moved) {
        moved = true;
        setOpen(null);
        setDrag(d);
      }
      place();
    };
    // perto da borda, a lista rola sozinha
    const scroll = window.setInterval(() => {
      if (!box || !moved || !live.current) return;
      const r = box.getBoundingClientRect();
      const y = live.current.y;
      const by = y < r.top + 48 ? -10 : y > r.bottom - 48 ? 10 : 0;
      if (!by) return;
      box.scrollTop += by;
      place();
    }, 16);
    const finish = (drop: boolean) => {
      const to = live.current?.spot;
      live.current?.stop();
      if (!drop || !moved || !to) return;
      const s = sectionsOf(server);
      saveLayout(server.id, d.kind === "category" ? placeCategory(s, d.id, to.sec || undefined) : placeChannel(s, d.id, to.sec || null, to.before));
    };
    const up = (ev: PointerEvent) => ev.pointerId === id && finish(true);
    const cancel = (ev: PointerEvent) => ev.pointerId === id && finish(false);
    // Escape desiste do arrastar, sem fechar as configurações
    const esc = (ev: KeyboardEvent) => {
      if (ev.key !== "Escape") return;
      ev.preventDefault();
      ev.stopImmediatePropagation();
      finish(false);
    };
    grip.addEventListener("pointermove", move);
    grip.addEventListener("pointerup", up);
    grip.addEventListener("pointercancel", cancel);
    window.addEventListener("keydown", esc, true);
    live.current = {
      spot: null,
      y: y0,
      stop: () => {
        window.clearInterval(scroll);
        grip.removeEventListener("pointermove", move);
        grip.removeEventListener("pointerup", up);
        grip.removeEventListener("pointercancel", cancel);
        window.removeEventListener("keydown", esc, true);
        live.current = null;
        setDrag(null);
        setSpot(null);
      },
    };
  };

  const create = (type: "text" | "voice", categoryId?: string) => openModal({ kind: "create-channel", serverId: server.id, type, categoryId, back: true });
  const removeCategory = async (cat: Category) => {
    const ok = await ask({ title: `Apagar ${cat.name}?`, text: "Os canais dela continuam, só ficam sem categoria, no topo da lista.", ok: "Apagar", danger: true });
    if (ok) await api(`/categories/${cat.id}`, { method: "DELETE" }).catch((e) => toast(errorText(e)));
  };
  const cats = sections.slice(1);
  const lastCat = cats.at(-1)?.cat?.id;

  return (
    <div>
      <div className="mt-7 flex flex-wrap items-center gap-2">
        <h2 className="w-full font-display text-[28px] leading-tight sm:mr-auto sm:w-auto">Canais</h2>
        <button type="button" onClick={() => openModal({ kind: "category", serverId: server.id, back: true })} className="btn-quiet inline-flex h-9 items-center gap-1.5 px-3 text-[13.5px]">
          <FolderPlus className="size-4" /> Criar categoria
        </button>
        <button type="button" onClick={() => create("text")} className="btn-ember inline-flex h-9 items-center gap-1.5 px-3 text-[13.5px]">
          <Plus className="size-4" /> Criar canal
        </button>
      </div>
      <p className="mt-1.5 text-[13px] text-oat/50">Arraste pela alça ou use as setas. A ordem vale para todo mundo, na hora.</p>

      <div ref={list} className={`mt-3 space-y-3 ${drag ? "select-none" : ""}`}>
        {sections.map(({ cat, items }) => {
          const sec = cat?.id ?? "";
          // sem categoria nenhuma, a lista é uma só: o título não diria nada
          if (!cat && !items.length && !cats.length) return <p key="-" className="text-[13.5px] text-oat/45">Nenhum canal ainda.</p>;
          const here = drag?.kind === "channel" && spot?.sec === sec ? spot : null;
          const same = items.filter((c) => c.type === drag?.type && c.id !== drag?.id);
          const tail = here && !here.before ? same.at(-1)?.id : undefined;
          return (
            <section key={sec || "-"} data-sec={sec} className={`relative ${drag?.id === sec ? "opacity-40" : ""}`}>
              {drag?.kind === "category" && cat && spot?.sec === sec && sec !== drag.id && <span className={`${line} -top-2`} />}
              {drag?.kind === "category" && spot && !spot.sec && sec === lastCat && <span className={`${line} -bottom-2`} />}
              {(cat || cats.length > 0) && (
                <div className={`mb-1 flex items-center rounded-[8px] ${here && !same.length ? "bg-ember/15" : ""}`}>
                  {cat && (
                    <span className={gripCls} title="Arrastar categoria" onPointerDown={start({ kind: "category", id: cat.id })}>
                      <GripVertical className="size-4" aria-hidden />
                    </span>
                  )}
                  <span className={`label min-w-0 flex-1 truncate text-oat/55 ${cat ? "" : "px-2 py-2"}`}>{cat?.name ?? "Sem categoria"}</span>
                  {cat && (
                    <>
                      <button type="button" className={btn} onClick={() => create("text", cat.id)} aria-label={`Criar canal em ${cat.name}`} title="Criar canal aqui">
                        <Plus className="size-4" />
                      </button>
                      <button type="button" className={btn} disabled={cats[0].cat === cat} onClick={() => saveLayout(server.id, stepCategory(sections, cat.id, -1))} aria-label={`Subir categoria ${cat.name}`}>
                        <ArrowUp className="size-4" />
                      </button>
                      <button type="button" className={btn} disabled={lastCat === cat.id} onClick={() => saveLayout(server.id, stepCategory(sections, cat.id, 1))} aria-label={`Descer categoria ${cat.name}`}>
                        <ArrowDown className="size-4" />
                      </button>
                      <button type="button" className={btn} onClick={() => openModal({ kind: "category", serverId: server.id, categoryId: cat.id, back: true })} aria-label={`Renomear ${cat.name}`} title="Renomear">
                        <Pencil className="size-[15px]" />
                      </button>
                      <button type="button" className={`${btn} hover:text-rust`} onClick={() => void removeCategory(cat)} aria-label={`Apagar categoria ${cat.name}`} title="Apagar">
                        <Trash2 className="size-[15px]" />
                      </button>
                    </>
                  )}
                </div>
              )}
              {items.length ? (
                <ul className="rounded-[14px] bg-cocoa-0/60">
                  {items.map((c) => (
                    <li key={c.id} data-canal={c.id} data-tipo={c.type} className={`relative border-t border-oat/[0.06] first:border-t-0 ${drag?.id === c.id ? "opacity-40" : ""}`}>
                      {here?.before === c.id && <span className={`${line} -top-px`} />}
                      {tail === c.id && <span className={`${line} -bottom-px`} />}
                      <div className="flex items-center py-1.5 pl-1 pr-1.5">
                        <span className={gripCls} title="Arrastar canal" onPointerDown={start({ kind: "channel", id: c.id, type: c.type })}>
                          <GripVertical className="size-4" aria-hidden />
                        </span>
                        <span className="flex min-w-0 flex-1 items-center gap-2 text-[14.5px]">
                          {c.type === "text" ? <Hash className="size-[18px] shrink-0 text-oat/45" /> : <Volume2 className="size-[18px] shrink-0 text-oat/45" />}
                          <span className="truncate">{c.name}</span>
                          {!!c.view_roles?.length && <Lock className="size-3.5 shrink-0 text-oat/40" aria-label="Só alguns cargos veem" />}
                        </span>
                        <button type="button" className={btn} disabled={!stepChannel(sections, c.id, -1, true)} onClick={() => saveLayout(server.id, stepChannel(sections, c.id, -1, true))} aria-label={`Subir ${c.name}`}>
                          <ArrowUp className="size-4" />
                        </button>
                        <button type="button" className={btn} disabled={!stepChannel(sections, c.id, 1, true)} onClick={() => saveLayout(server.id, stepChannel(sections, c.id, 1, true))} aria-label={`Descer ${c.name}`}>
                          <ArrowDown className="size-4" />
                        </button>
                        <button type="button" className={btn} onClick={() => setOpen(open === c.id ? null : c.id)} aria-expanded={open === c.id} aria-label={`Editar ${c.name}`} title="Editar">
                          {open === c.id ? <ChevronDown className="size-4 rotate-180" /> : <Pencil className="size-[15px]" />}
                        </button>
                      </div>
                      {open === c.id && <ChannelForm server={server} channel={c} />}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className={`rounded-[14px] border border-dashed px-3 py-2.5 text-[13px] ${here ? "border-ember/60 text-oat/70" : "border-oat/10 text-oat/35"}`}>
                  {cat ? "Vazia. Arraste canais para cá." : "Arraste para cá para tirar da categoria."}
                </p>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}

/** O que o canal tem dentro: nome, tópico ou limite, quem vê, quem escreve, e apagar. */
function ChannelForm({ server, channel }: { server: Server; channel: Channel }) {
  const { id, name, topic, type } = channel;
  const limit = channel.user_limit ?? 0;
  const slow = channel.slow_seconds ?? 0;
  const [f, setF] = useState({ name, topic, user_limit: limit, slow_seconds: slow });
  const dirty = f.name !== name || f.topic !== topic || f.user_limit !== limit || f.slow_seconds !== slow;
  return (
    <div className="space-y-2.5 border-t border-oat/[0.06] p-3">
      <label className="block text-[12px] font-semibold text-oat/55">
        Nome
        <input className="field mt-1 h-10 py-0 text-[14px] font-normal" value={f.name} maxLength={40} onChange={(e) => setF({ ...f, name: e.target.value })} aria-label="Nome do canal" />
      </label>
      {type === "text" ? (
        <>
        <label className="block text-[12px] font-semibold text-oat/55">
          Tópico
          <input className="field mt-1 h-10 py-0 text-[14px] font-normal" value={f.topic} placeholder="Do que se fala aqui" onChange={(e) => setF({ ...f, topic: e.target.value })} aria-label="Tópico do canal" />
        </label>
        <div className="text-[12px] font-semibold text-oat/55">
          Modo lento
          <Lista className="field mt-1 h-10 py-0 text-[14px] font-normal" value={String(f.slow_seconds)} onChange={(e) => setF({ ...f, slow_seconds: Number(e.target.value) })} aria-label="Modo lento do canal">
            {SLOW.map(([v, label]) => (
              <option key={v} value={v}>
                {label}
              </option>
            ))}
          </Lista>
          <span className="mt-1 block font-normal text-oat/40">Quanto cada pessoa espera entre uma mensagem e outra. Dono, admins e quem modera não esperam.</span>
        </div>
        </>
      ) : (
        <label className="flex flex-wrap items-center gap-2 text-[13px] text-oat/60">
          Limite de pessoas
          <input
            type="number"
            min={0}
            max={99}
            className="field h-8 w-16 py-0 text-center text-[13.5px]"
            value={f.user_limit}
            onChange={(e) => setF({ ...f, user_limit: Math.max(0, Math.min(99, Number(e.target.value) || 0)) })}
            aria-label={`Limite de pessoas em ${name}`}
          />
          <span className="text-[12px] text-oat/40">0 = sem limite. Admins e quem modera a call entram mesmo cheia.</span>
        </label>
      )}
      <ChannelAccess server={server} channelId={id} />
      <div className="flex items-center gap-2">
        {dirty && (
          <button type="button" disabled={!f.name.trim()} onClick={() => void api(`/channels/${id}`, { method: "PATCH", json: f }).catch((e) => toast(errorText(e)))} className="btn-ember h-9 px-4 text-[13.5px]">
            Salvar
          </button>
        )}
        <button
          type="button"
          onClick={async () => {
            if (!(await ask({ title: `Apagar ${type === "text" ? "#" : ""}${name}?`, text: "As mensagens vão junto.", ok: "Apagar", danger: true }))) return;
            await api(`/channels/${id}`, { method: "DELETE" }).catch((e) => toast(errorText(e)));
          }}
          className="press ml-auto inline-flex h-9 items-center gap-1.5 rounded-[8px] px-3 text-[13px] font-semibold text-[#ff8f92] hover:bg-rust hover:text-oat"
        >
          <Trash2 className="size-4" /> Apagar canal
        </button>
      </div>
    </div>
  );
}
