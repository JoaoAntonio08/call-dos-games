"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Bookmark, BookmarkX, Forward, Hash, Search } from "lucide-react";
import { create } from "zustand";
import { api, errorText } from "@/lib/api";
import { useStore } from "@/lib/store";
import { toast, useUI } from "@/lib/ui";
import type { Dm, Message, Server } from "@/lib/types";
import { Avatar, Modal } from "./bits";
import { jumpToMessage, ResultCard } from "./chat-extras";
import { withPersonalEmojis } from "./emoji-picker";

/* ------------------------------------------------------------------ */
/* mensagens salvas: lista particular, na tela inicial                  */
/* ------------------------------------------------------------------ */

/** Ids salvos de quem está logado. O servidor é quem manda: aqui é só para o menu saber o que dizer. */
const useSaved = create<{ owner: string | null; ids: Set<string> }>(() => ({ owner: null, ids: new Set() }));
export const isSaved = (id: string) => useSaved.getState().ids.has(id);

export async function loadSaved(force = false) {
  const me = useStore.getState().me?.id ?? null;
  if (!me || (!force && useSaved.getState().owner === me)) return;
  try {
    useSaved.setState({ ids: new Set(await api<string[]>("/me/salvas/ids")), owner: me });
  } catch {
    /* tenta de novo na próxima vez que abrir o menu */
  }
}

function mark(id: string, on: boolean) {
  const ids = new Set(useSaved.getState().ids);
  if (on) ids.add(id);
  else ids.delete(id);
  useSaved.setState({ ids });
}

export async function toggleSaved(id: string) {
  const on = !isSaved(id);
  try {
    await api(`/messages/${id}/salvar`, { method: on ? "PUT" : "DELETE" });
    mark(id, on);
    toast(on ? "Mensagem salva. Só você vê, em Salvas, no início." : "Tirada das salvas.");
  } catch (e) {
    toast(errorText(e));
  }
}

/** De onde é a mensagem, do jeito que a pessoa conhece. */
function placeOf(channelId: string, servers: Record<string, Server>, dms: Dm[]): { label: string; path: string } | null {
  const dm = dms.find((d) => d.id === channelId);
  if (dm) return { label: `Conversa com ${dm.recipients.map((u) => u.display_name).join(", ")}`, path: `/app/dm/${dm.id}` };
  for (const s of Object.values(servers)) {
    const c = s.channels.find((x) => x.id === channelId);
    if (c) return { label: `#${c.name} · ${s.name}`, path: `/app/s/${s.id}/${c.id}` };
  }
  return null;
}

/** Vai até a mensagem numa conversa que ainda pode nem ter carregado. */
async function goTo(router: ReturnType<typeof useRouter>, path: string, m: Message) {
  router.push(path);
  const until = Date.now() + 8000;
  while (Date.now() < until && !(useStore.getState().messages[m.channel_id]?.loaded && document.querySelector('[id^="m-"]'))) await new Promise((r) => window.setTimeout(r, 80));
  await jumpToMessage(m.channel_id, m.id);
}

export function SavedView() {
  const router = useRouter();
  const servers = useStore((s) => s.servers);
  const dms = useStore((s) => s.dms);
  const [data, setData] = useState<{ items: Message[]; total: number } | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    const load = () =>
      api<{ items: Message[]; total: number }>("/me/salvas").then(
        (r) => {
          if (!alive) return;
          setData(r);
          setFailed(false);
        },
        () => alive && setFailed(true),
      );
    void load();
    void loadSaved(true);
    const drop = (id: string) => setData((d) => (d?.items.some((x) => x.id === id) ? { items: d.items.filter((x) => x.id !== id), total: d.total - 1 } : d));
    // salvou ou tirou em outro aparelho; ou quem escreveu apagou a mensagem
    const onSaved = (e: Event) => {
      const d = (e as CustomEvent<{ id: string; on: boolean }>).detail;
      if (d.on) void load();
      else drop(d.id);
    };
    const onDelete = (e: Event) => drop((e as CustomEvent<string>).detail);
    window.addEventListener("cdg:salva", onSaved);
    window.addEventListener("cdg:before-delete", onDelete);
    return () => {
      alive = false;
      window.removeEventListener("cdg:salva", onSaved);
      window.removeEventListener("cdg:before-delete", onDelete);
    };
  }, []);

  async function more() {
    if (!data) return;
    setBusy(true);
    try {
      const r = await api<{ items: Message[]; total: number }>(`/me/salvas?skip=${data.items.length}`);
      setData((d) => ({ total: r.total, items: [...(d?.items ?? []), ...r.items.filter((m) => !d?.items.some((x) => x.id === m.id))] }));
    } catch (e) {
      toast(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex h-12 shrink-0 items-center gap-2 border-b border-cocoa-0/50 px-3 sm:px-4">
        <button type="button" onClick={() => useUI.setState({ navOpen: true })} className="press -ml-1 mr-1 rounded-md p-1.5 text-oat/60 md:hidden" aria-label="Abrir menu">
          <Hash className="size-5" />
        </button>
        <Bookmark className="size-[18px] text-oat/50" aria-hidden />
        <h1 className="font-display text-[18px] font-semibold">Salvas</h1>
        <span className="hidden text-[13px] text-oat/45 sm:inline">Só você vê esta lista.</span>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-8">
        {!data ? (
          <p className="py-8 text-center text-[13.5px] text-oat/45">{failed ? "Não deu para carregar agora. Tente de novo daqui a pouco." : "Carregando…"}</p>
        ) : data.items.length === 0 ? (
          <div className="px-4 py-14 text-center">
            <Bookmark className="mx-auto mb-3 size-8 text-oat/20" />
            <p className="font-semibold">Nada salvo ainda</p>
            <p className="mx-auto mt-1 max-w-sm text-[13.5px] text-oat/45">Passe o mouse numa mensagem, toque nos três pontinhos e em Salvar mensagem. Se ela for apagada, ou você perder o acesso ao canal, ela sai daqui.</p>
          </div>
        ) : (
          <div className="mx-auto max-w-2xl space-y-2">
            {data.items.map((m) => {
              const place = placeOf(m.channel_id, servers, dms);
              return (
                <ResultCard
                  key={m.id}
                  m={m}
                  where={place?.label}
                  onJump={() => place && void goTo(router, place.path, m)}
                  extra={
                    <button
                      type="button"
                      onClick={() => void toggleSaved(m.id).then(() => !isSaved(m.id) && setData((d) => (d ? { items: d.items.filter((x) => x.id !== m.id), total: d.total - 1 } : d)))}
                      aria-label="Tirar das salvas"
                      title="Tirar das salvas"
                      className="press grid size-7 place-items-center rounded-[8px] text-oat/40 hover:bg-cocoa-4 hover:text-oat"
                    >
                      <BookmarkX className="size-4" />
                    </button>
                  }
                />
              );
            })}
            {data.items.length < data.total && (
              <button type="button" disabled={busy} onClick={() => void more()} className="btn-quiet h-10 w-full text-[14px]">
                {busy ? "Carregando…" : "Mostrar mais"}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* encaminhar: escolher para onde                                       */
/* ------------------------------------------------------------------ */

const close = () => useUI.setState({ forward: null });

export function ForwardHost() {
  const msg = useUI((s) => s.forward);
  return msg ? <ForwardDialog key={msg.id} msg={msg} /> : null;
}

const plain = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

function ForwardDialog({ msg }: { msg: Message }) {
  const servers = useStore((s) => s.servers);
  const order = useStore((s) => s.serverOrder);
  const dms = useStore((s) => s.dms);
  const meId = useStore((s) => s.me?.id);
  const [q, setQ] = useState("");
  const [to, setTo] = useState<{ id: string; label: string } | null>(null);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const source = Object.values(servers).flatMap((s) => s.channels).find((c) => c.id === msg.channel_id);
  const locked = !!source?.view_roles?.length;

  const places = useMemo(() => {
    const out: { id: string; label: string; sub: string; dm?: Dm }[] = dms.map((d) => ({ id: d.id, label: d.recipients.map((u) => u.display_name).join(", ") || "Conversa", sub: "Conversa", dm: d }));
    for (const sid of order) {
      const s = servers[sid];
      if (!s) continue;
      const mine = s.members.find((m) => m.user.id === meId);
      for (const c of s.channels) {
        if (c.type !== "text") continue;
        const free = !c.send_roles?.length || mine?.role === "owner" || mine?.role === "admin" || c.send_roles.some((r) => mine?.roles?.includes(r));
        if (free) out.push({ id: c.id, label: `#${c.name}`, sub: s.name });
      }
    }
    return out;
  }, [dms, order, servers, meId]);
  const needle = plain(q.trim());
  const shown = needle ? places.filter((p) => plain(`${p.label} ${p.sub}`).includes(needle)) : places;

  async function send() {
    if (!to || busy) return;
    setBusy(true);
    try {
      await api(`/messages/${msg.id}/encaminhar`, { json: { channel_id: to.id, comment: withPersonalEmojis(comment.trim()) } });
      toast(`Encaminhada para ${to.label}.`);
      close();
    } catch (e) {
      toast(errorText(e));
      setBusy(false);
    }
  }

  const text = msg.forward ? msg.forward.text : msg.content;
  return (
    <Modal open onClose={close} label="Encaminhar mensagem" className="w-[min(460px,calc(100vw-24px))] p-5">
      <h2 className="flex items-center gap-2 font-display text-[19px] font-semibold">
        <Forward className="size-5 text-oat/50" aria-hidden /> Encaminhar
      </h2>
      <p className="mt-2 line-clamp-2 border-l-[3px] border-oat/15 pl-3 text-[13.5px] text-oat/65">{text || (msg.attachments.length ? "📎 Anexo" : "Cartão")}</p>
      {locked ? (
        <>
          <p className="mt-4 text-[14px] leading-relaxed text-oat/75">Este canal é só para alguns cargos. O que é dito nele não sai daqui.</p>
          <div className="mt-5 flex justify-end">
            <button type="button" onClick={close} className="btn-ember h-10 px-4 text-[14px]">
              Entendi
            </button>
          </div>
        </>
      ) : (
        <>
          <label className="relative mt-4 block">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-oat/35" aria-hidden />
            <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Canal, servidor ou pessoa" aria-label="Procurar para onde encaminhar" className="field h-10 pl-9 text-[14px]" />
          </label>
          <div role="radiogroup" aria-label="Para onde" className="mt-2 max-h-[240px] space-y-0.5 overflow-y-auto">
            {shown.length === 0 && <p className="py-6 text-center text-[13.5px] text-oat/45">Nada com esse nome.</p>}
            {shown.map((p) => (
              <button
                key={p.id}
                type="button"
                role="radio"
                aria-checked={to?.id === p.id}
                onClick={() => setTo({ id: p.id, label: p.label })}
                className={`flex h-11 w-full items-center gap-3 rounded-[10px] px-2.5 text-left ${to?.id === p.id ? "bg-ember text-white" : "hover:bg-cocoa-3"}`}
              >
                {p.dm?.recipients[0] ? (
                  <Avatar name={p.label} avatar={p.dm.recipients[0].avatar} accent={p.dm.recipients[0].accent} size={28} />
                ) : (
                  <span className="grid size-7 shrink-0 place-items-center rounded-[8px] bg-cocoa-4 text-oat/70">
                    <Hash className="size-4" />
                  </span>
                )}
                <span className="min-w-0 truncate text-[14px] font-semibold">{p.label}</span>
                <span className={`ml-auto max-w-[45%] shrink-0 truncate text-[12px] ${to?.id === p.id ? "text-white/80" : "text-oat/45"}`}>{p.sub}</span>
              </button>
            ))}
          </div>
          <input value={comment} onChange={(e) => setComment(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void send()} maxLength={2000} placeholder="Comentário (opcional)" aria-label="Comentário" className="field mt-3 h-10 text-[14px]" />
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" onClick={close} className="btn-quiet h-10 px-4 text-[14px]">
              Cancelar
            </button>
            <button type="button" disabled={!to || busy} onClick={() => void send()} className="btn-ember h-10 px-4 text-[14px] disabled:opacity-40">
              {busy ? "Enviando…" : "Encaminhar"}
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}
