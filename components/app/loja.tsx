"use client";

// Loja da comunidade: coleções de figurinhas e temas que a turma publica.
import { useCallback, useEffect, useState } from "react";
import { Flag, Loader2, Search, Trash2 } from "lucide-react";
import { api, errorText } from "@/lib/api";
import { useLook, type LookStyle } from "@/lib/aparencia";
import type { Sticker } from "@/lib/types";
import { ask, toast } from "@/lib/ui";
import { FormError } from "./bits";

type Item = {
  id: string;
  kind: "pack" | "theme";
  name: string;
  description: string;
  data: { style?: LookStyle; tint?: string };
  installs: number;
  count: number;
  author: { id: string | null; username: string; display_name: string };
  mine: boolean;
  installed: boolean;
  hidden: boolean;
  preview: { url: string; name: string }[];
  reports?: number;
  reasons?: string[];
};

type Kind = "pack" | "theme";

export function LojaTab() {
  const [kind, setKind] = useState<Kind>("pack");
  const [sort, setSort] = useState<"popular" | "new">("popular");
  const [q, setQ] = useState("");
  const [list, setList] = useState<Item[] | null>(null);
  const [error, setError] = useState("");
  const [publishing, setPublishing] = useState(false);

  const load = useCallback(() => {
    api<Item[]>(`/store?kind=${kind}&sort=${sort}&q=${encodeURIComponent(q.trim())}`)
      .then((r) => (setList(r), setError("")))
      .catch((e) => setError(errorText(e)));
  }, [kind, sort, q]);

  useEffect(() => {
    const t = window.setTimeout(load, q ? 300 : 0);
    return () => window.clearTimeout(t);
  }, [load, q]);

  const tab = (id: Kind, label: string) => (
    <button
      type="button"
      role="tab"
      aria-selected={kind === id}
      onClick={() => (setKind(id), setList(null), setPublishing(false))}
      className={`press rounded-[9px] px-3 py-1.5 text-[14px] font-semibold ${kind === id ? "bg-cocoa-4 text-oat" : "text-oat/55 hover:text-oat"}`}
    >
      {label}
    </button>
  );

  return (
    <div className="max-w-3xl">
      <h2 className="mb-2 pr-10 font-display text-[30px] leading-tight">Loja</h2>
      <p className="mb-5 text-[14px] text-oat/55">Coleções de figurinhas e temas que a turma publicou. Tudo de graça.</p>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="flex gap-1 rounded-[11px] bg-cocoa-3 p-1" role="tablist">
          {tab("pack", "Figurinhas")}
          {tab("theme", "Temas")}
        </div>
        <label className="flex h-9 min-w-[160px] flex-1 items-center gap-2 rounded-[10px] bg-cocoa-3 px-3">
          <Search className="size-4 text-oat/40" />
          <input value={q} onChange={(e) => setQ(e.target.value)} maxLength={40} placeholder="Procurar pelo nome" className="min-w-0 flex-1 bg-transparent text-[14px] outline-none placeholder:text-oat/35" aria-label="Procurar na loja" />
        </label>
        <select value={sort} onChange={(e) => setSort(e.target.value as "popular" | "new")} className="h-9 rounded-[10px] bg-cocoa-3 px-2 text-[14px] text-oat outline-none" aria-label="Ordem">
          <option value="popular">Mais usados</option>
          <option value="new">Mais novos</option>
        </select>
        <button type="button" onClick={() => setPublishing((v) => !v)} className="btn-ember h-9 px-3.5 text-[14px]">
          {publishing ? "Fechar" : kind === "pack" ? "Publicar coleção" : "Publicar tema"}
        </button>
      </div>
      {publishing && (kind === "pack" ? <PublishPack done={() => (setPublishing(false), load())} /> : <PublishTheme done={() => (setPublishing(false), load())} />)}
      <FormError>{error}</FormError>
      {!list ? (
        <p className="py-8 text-center text-[13.5px] text-oat/45">Carregando…</p>
      ) : list.length === 0 ? (
        <p className="py-8 text-center text-[14px] text-oat/50">{q ? "Nada com esse nome." : kind === "pack" ? "Ninguém publicou uma coleção ainda. Que tal ser a primeira pessoa?" : "Ninguém publicou um tema ainda."}</p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {list.map((it) => (
            <ItemCard key={it.id} it={it} reload={load} />
          ))}
        </ul>
      )}
    </div>
  );
}

function ItemCard({ it, reload }: { it: Item; reload: () => void }) {
  const look = useLook();
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState<Item["preview"] | null>(null);

  async function install() {
    setBusy(true);
    try {
      if (it.kind === "theme") {
        const r = await api<{ theme: { style: LookStyle; tint: `#${string}` } }>(`/store/${it.id}/install`, { method: "POST" });
        look.set({ style: r.theme.style, tint: r.theme.tint });
        toast(`Tema "${it.name}" aplicado. Dá para voltar em Aparência.`);
      } else {
        const r = await api<{ added: number; skipped: number; folder: string }>(`/store/${it.id}/install`, { method: "POST" });
        toast(
          r.added === 0
            ? "Você já tinha todas essas figurinhas."
            : `${r.added} ${r.added === 1 ? "figurinha foi" : "figurinhas foram"} para a pasta "${r.folder}".${r.skipped ? ` ${r.skipped} não couberam na sua coleção.` : ""}`,
        );
      }
      reload();
    } catch (e) {
      toast(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  async function report() {
    if (!(await ask({ title: "Denunciar este item?", text: "Com algumas denúncias ele sai da loja até alguém da equipe olhar.", ok: "Denunciar", cancel: "Voltar", danger: true }))) return;
    try {
      await api(`/store/${it.id}/report`, { json: { reason: "" } });
      toast("Denúncia enviada. Obrigado.");
    } catch (e) {
      toast(errorText(e));
    }
  }

  async function remove() {
    if (!(await ask({ title: "Tirar da loja?", text: "Quem já adicionou continua com as figurinhas.", ok: "Tirar", cancel: "Manter", danger: true }))) return;
    try {
      await api(`/store/${it.id}`, { method: "DELETE" });
      reload();
    } catch (e) {
      toast(errorText(e));
    }
  }

  async function toggleAll() {
    if (!open && !all) {
      try {
        setAll((await api<Item>(`/store/${it.id}`)).preview);
      } catch (e) {
        return toast(errorText(e));
      }
    }
    setOpen((v) => !v);
  }

  const shown = open && all ? all : it.preview;
  return (
    <li className={`flex flex-col rounded-[16px] bg-cocoa-3 p-3 ${open ? "sm:col-span-2" : ""}`}>
      {it.kind === "pack" ? (
        <button type="button" onClick={() => void toggleAll()} className="grid grid-cols-4 gap-1.5 rounded-[12px] bg-cocoa-0 p-2 text-left" aria-label={open ? "Mostrar menos" : "Ver todas as figurinhas"}>
          {shown.map((p) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={p.url} src={p.url} alt={p.name} title={p.name} loading="lazy" className="aspect-square w-full object-contain" />
          ))}
        </button>
      ) : (
        <div className="flex h-[88px] items-end gap-2 rounded-[12px] p-3" style={{ background: `linear-gradient(135deg, ${it.data.tint}66, #18191c 70%)` }}>
          <span className="size-8 rounded-full ring-2 ring-oat/70" style={{ background: it.data.tint }} />
          <span className="rounded-full bg-cocoa-0/70 px-2 py-0.5 text-[12px] font-semibold">{it.data.style === "normal" ? "Sólido" : "Vidro"}</span>
        </div>
      )}
      <div className="mt-2.5 flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">{it.name}</p>
          <p className="truncate text-[12.5px] text-oat/50">
            por {it.author.display_name || it.author.username}
            {it.kind === "pack" && ` · ${it.count} ${it.count === 1 ? "figurinha" : "figurinhas"}`} · {it.installs} {it.installs === 1 ? "uso" : "usos"}
          </p>
          {it.description && <p className="mt-1 line-clamp-2 text-[13px] text-oat/65">{it.description}</p>}
          {it.hidden && <p className="mt-1 text-[12.5px] text-[#ff8f92]">Fora da loja por denúncias, até alguém da equipe olhar.</p>}
        </div>
        {it.mine ? (
          <button type="button" onClick={() => void remove()} aria-label="Tirar da loja" className="press rounded-md p-1.5 text-oat/45 hover:text-[#ff8f92]">
            <Trash2 className="size-4" />
          </button>
        ) : (
          <button type="button" onClick={() => void report()} aria-label="Denunciar" className="press rounded-md p-1.5 text-oat/35 hover:text-oat">
            <Flag className="size-4" />
          </button>
        )}
      </div>
      <button type="button" disabled={busy} onClick={() => void install()} className={`mt-2.5 h-9 rounded-[10px] text-[14px] font-semibold ${it.installed && it.kind === "pack" ? "btn-quiet" : "btn-ember"}`}>
        {busy ? <Loader2 className="mx-auto size-4 animate-spin" /> : it.kind === "theme" ? "Aplicar" : it.installed ? "Adicionar o que falta" : "Adicionar à coleção"}
      </button>
    </li>
  );
}

function PublishPack({ done }: { done: () => void }) {
  const [folders, setFolders] = useState<[string, number][] | null>(null);
  const [folder, setFolder] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    api<Sticker[]>("/me/stickers")
      .then((list) => {
        const count = new Map<string, number>();
        for (const s of list) if (s.folder) count.set(s.folder, (count.get(s.folder) ?? 0) + 1);
        setFolders([...count.entries()].sort((a, b) => a[0].localeCompare(b[0])));
      })
      .catch((e) => setError(errorText(e)));
  }, []);

  if (folders && folders.length === 0)
    return <p className="mb-4 rounded-[14px] bg-cocoa-3 p-4 text-[14px] text-oat/65">Para publicar, junte as figurinhas numa pasta primeiro: no seletor de figurinhas, clique no lápis (ou com o botão direito) numa figurinha e escolha a pasta.</p>;

  return (
    <form
      className="mb-5 space-y-2.5 rounded-[14px] bg-cocoa-3 p-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError("");
        try {
          await api("/store/packs", { json: { folder, name: name.trim() || folder, description } });
          toast("Coleção publicada.");
          done();
        } catch (x) {
          setError(errorText(x));
        } finally {
          setBusy(false);
        }
      }}
    >
      <p className="text-[13.5px] text-oat/60">A coleção sai com as figurinhas da pasta como estão agora (até 40). Todo mundo com conta vai poder ver e adicionar.</p>
      <select value={folder} onChange={(e) => (setFolder(e.target.value), !name && setName(e.target.value))} className="field h-10" aria-label="Pasta">
        <option value="">Escolha uma pasta</option>
        {folders?.map(([f, n]) => (
          <option key={f} value={f}>
            {f} ({n})
          </option>
        ))}
      </select>
      <input value={name} onChange={(e) => setName(e.target.value)} maxLength={32} placeholder="Nome da coleção" className="field h-10" aria-label="Nome da coleção" />
      <input value={description} onChange={(e) => setDescription(e.target.value)} maxLength={140} placeholder="Uma frase sobre ela (opcional)" className="field h-10" aria-label="Descrição" />
      <FormError>{error}</FormError>
      <button type="submit" disabled={busy || !folder} className="btn-ember h-10 px-4 text-[14px]">
        {busy ? "Publicando…" : "Publicar"}
      </button>
    </form>
  );
}

function PublishTheme({ done }: { done: () => void }) {
  const look = useLook();
  const [style, setStyle] = useState<LookStyle>(look.style);
  const [tint, setTint] = useState<string>(look.tint.startsWith("#") ? look.tint : "#5865f2");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <form
      className="mb-5 space-y-2.5 rounded-[14px] bg-cocoa-3 p-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError("");
        try {
          await api("/store/themes", { json: { name, description, style, tint } });
          toast("Tema publicado.");
          done();
        } catch (x) {
          setError(errorText(x));
        } finally {
          setBusy(false);
        }
      }}
    >
      <p className="text-[13.5px] text-oat/60">Um tema é o estilo e a cor da Aparência. Começa com o que você usa agora.</p>
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-[14px]">
          Cor
          <input type="color" value={tint} onChange={(e) => setTint(e.target.value)} className="h-9 w-12 cursor-pointer rounded-[8px] bg-transparent" aria-label="Cor do tema" />
        </label>
        <select value={style} onChange={(e) => setStyle(e.target.value as LookStyle)} className="h-9 rounded-[10px] bg-cocoa-0 px-2 text-[14px] text-oat outline-none" aria-label="Estilo">
          <option value="estilizado">Vidro</option>
          <option value="normal">Sólido</option>
        </select>
      </div>
      <input value={name} onChange={(e) => setName(e.target.value)} maxLength={32} placeholder="Nome do tema" className="field h-10" aria-label="Nome do tema" />
      <input value={description} onChange={(e) => setDescription(e.target.value)} maxLength={140} placeholder="Uma frase sobre ele (opcional)" className="field h-10" aria-label="Descrição" />
      <FormError>{error}</FormError>
      <button type="submit" disabled={busy || name.trim().length < 2} className="btn-ember h-10 px-4 text-[14px]">
        {busy ? "Publicando…" : "Publicar"}
      </button>
    </form>
  );
}

/** Para o admin da plataforma: o que foi denunciado na loja. */
export function StoreReports() {
  const [list, setList] = useState<Item[] | null>(null);
  const load = useCallback(() => {
    api<Item[]>("/platform/store/reports")
      .then(setList)
      .catch(() => setList([]));
  }, []);
  useEffect(load, [load]);
  if (!list?.length) return null;
  return (
    <div className="mt-8">
      <h3 className="mb-3 font-display text-[20px]">Loja: denúncias</h3>
      <ul className="space-y-2">
        {list.map((it) => (
          <li key={it.id} className="flex flex-wrap items-center gap-3 rounded-[12px] bg-cocoa-3 p-3 text-[13.5px]">
            <div className="flex gap-1">
              {it.preview.slice(0, 3).map((p) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img key={p.url} src={p.url} alt={p.name} className="size-9 object-contain" />
              ))}
              {it.kind === "theme" && <span className="size-9 rounded-full" style={{ background: it.data.tint }} />}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate font-semibold">
                {it.name} <span className="font-normal text-oat/50">por {it.author.display_name || it.author.username}</span>
              </p>
              <p className="text-oat/55">
                {it.reports} {it.reports === 1 ? "denúncia" : "denúncias"}
                {it.hidden ? " · fora da loja" : ""}
              </p>
            </div>
            <button
              type="button"
              onClick={async () => {
                await api(`/platform/store/${it.id}/restore`, { method: "POST" }).catch((e) => toast(errorText(e)));
                load();
              }}
              className="press rounded-[8px] px-2.5 py-1 font-semibold text-oat/70 hover:bg-cocoa-4"
            >
              Está ok
            </button>
            <button
              type="button"
              onClick={async () => {
                if (!(await ask({ title: `Tirar "${it.name}" da loja?`, ok: "Tirar", cancel: "Voltar", danger: true }))) return;
                await api(`/store/${it.id}`, { method: "DELETE" }).catch((e) => toast(errorText(e)));
                load();
              }}
              className="press rounded-[8px] px-2.5 py-1 font-semibold text-[#ff8f92] hover:bg-rust/20"
            >
              Tirar
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
