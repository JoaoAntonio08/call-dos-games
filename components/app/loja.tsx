"use client";

// Loja da comunidade: coleções de figurinhas e temas que a turma publica.
import { useCallback, useEffect, useState } from "react";
import { Flag, Loader2, Search, Trash2 } from "lucide-react";
import { api, errorText } from "@/lib/api";
import { FONTS, WALLS, cleanTheme, saveUndo, themeImageUrl, tintColor, useLook, wallCss, type Theme } from "@/lib/aparencia";
import type { Sticker } from "@/lib/types";
import { ask, toast } from "@/lib/ui";
import { FormError } from "./bits";
import { Lista } from "@/components/app/lista";

type Item = {
  id: string;
  kind: "pack" | "theme";
  name: string;
  description: string;
  data: Partial<Theme>;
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
const PACK_MAX = 40;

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
        <Lista value={sort} onChange={(e) => setSort(e.target.value as "popular" | "new")} className="h-9 rounded-[10px] bg-cocoa-3 px-2 text-[14px] text-oat outline-none" aria-label="Ordem">
          <option value="popular">Mais usados</option>
          <option value="new">Mais novos</option>
        </Lista>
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
        const r = await api<{ theme: Partial<Theme> }>(`/store/${it.id}/install`, { method: "POST" });
        // o tema é o objeto inteiro da Aparência (os antigos, só com estilo e cor, ganham o resto padrão)
        saveUndo(cleanTheme(look));
        look.set({ ...cleanTheme(r.theme), img_server: false, img_dm: false }); // o tema traz os próprios fundos
        toast(`Tema "${it.name}" aplicado. Não gostou? Em Aparência tem "Voltar ao tema anterior".`);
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
        <ThemePreview theme={cleanTheme(it.data)} />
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
  const [mine, setMine] = useState<Sticker[] | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    api<Sticker[]>("/me/stickers")
      .then(setMine)
      .catch((e) => setError(errorText(e)));
  }, []);

  const folders = [...new Set((mine ?? []).map((s) => s.folder ?? "").filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length >= PACK_MAX ? p : [...p, id]));

  if (mine === null)
    return (
      <p className="mb-4 flex items-center gap-2 rounded-[14px] bg-cocoa-3 p-4 text-[14px] text-oat/65">
        {error || (
          <>
            <Loader2 className="size-4 animate-spin" /> Abrindo suas figurinhas…
          </>
        )}
      </p>
    );
  if (mine.length === 0)
    return <p className="mb-4 rounded-[14px] bg-cocoa-3 p-4 text-[14px] text-oat/65">Você ainda não tem figurinhas. Adicione algumas pelo seletor de figurinhas do chat e volte aqui para publicar.</p>;

  return (
    <form
      className="mb-5 space-y-2.5 rounded-[14px] bg-cocoa-3 p-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError("");
        try {
          await api("/store/packs", { json: { sticker_ids: picked, name: name.trim(), description } });
          toast("Coleção publicada.");
          done();
        } catch (x) {
          setError(errorText(x));
        } finally {
          setBusy(false);
        }
      }}
    >
      <p className="text-[13.5px] text-oat/60">
        Escolha as figurinhas (até {PACK_MAX}). A coleção sai como elas estão agora, e todo mundo com conta vai poder ver e adicionar.
      </p>
      {folders.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-[12.5px]">
          <span className="text-oat/50">Pegar uma pasta inteira:</span>
          {folders.map((f) => (
            <button
              key={f}
              type="button"
              className="rounded-full bg-cocoa-4 px-2.5 py-1 hover:bg-cocoa-5"
              onClick={() => {
                setPicked(mine.filter((s) => s.folder === f).slice(0, PACK_MAX).map((s) => s.id));
                if (!name) setName(f);
              }}
            >
              {f}
            </button>
          ))}
        </div>
      )}
      <div className="grid max-h-[260px] grid-cols-[repeat(auto-fill,minmax(64px,1fr))] gap-1.5 overflow-y-auto rounded-[10px] bg-cocoa-2 p-1.5">
        {mine.map((s) => {
          const on = picked.includes(s.id);
          return (
            <button
              key={s.id}
              type="button"
              aria-pressed={on}
              title={s.name}
              onClick={() => toggle(s.id)}
              className={`relative grid aspect-square place-items-center rounded-[8px] p-1 ${on ? "bg-ember/25 ring-2 ring-ember" : "hover:bg-cocoa-4"}`}
            >
              {/* figurinha já vem do nosso servidor de arquivos */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={s.url} alt={s.name} className="max-h-full max-w-full object-contain" loading="lazy" />
              {on && <span className="absolute right-0.5 top-0.5 rounded-full bg-ember px-1 text-[10.5px] font-bold text-white">{picked.indexOf(s.id) + 1}</span>}
            </button>
          );
        })}
      </div>
      <p className="text-[12.5px] text-oat/50">
        {picked.length} de {PACK_MAX} escolhidas
        {picked.length > 0 && (
          <button type="button" className="ml-2 underline" onClick={() => setPicked([])}>
            limpar
          </button>
        )}
      </p>
      <input value={name} onChange={(e) => setName(e.target.value)} maxLength={32} placeholder="Nome da coleção" className="field h-10" aria-label="Nome da coleção" />
      <input value={description} onChange={(e) => setDescription(e.target.value)} maxLength={140} placeholder="Uma frase sobre ela (opcional)" className="field h-10" aria-label="Descrição" />
      <FormError>{error}</FormError>
      <button type="submit" disabled={busy || !picked.length || name.trim().length < 2} className="btn-ember h-10 px-4 text-[14px]">
        {busy ? "Publicando…" : "Publicar"}
      </button>
    </form>
  );
}

/** A cor que representa o tema na vitrine (o vidro, se for cor fixa; senão o destaque). */
function themeColor(t: Theme): string {
  return t.tint.startsWith("#") ? t.tint : t.accent || tintColor(t.tint);
}

const DENSITY_NAME = { compacto: "Compacto", padrao: "Padrão", espacoso: "Espaçoso" } as const;

/** Miniatura do app com o tema: trilho, barra lateral e chat nas cores dele, com a imagem por trás. */
function ThemePreview({ theme }: { theme: Theme }) {
  const c = themeColor(theme);
  const wall = wallCss(theme.wall_server);
  const img = themeImageUrl(theme.image);
  const bg = theme.bg || "#111214";
  const panel = theme.panel || (theme.bg ? `color-mix(in srgb, ${theme.bg} 94%, #fff)` : "#1f2023");
  const chat = theme.chat || (theme.bg ? `color-mix(in srgb, ${theme.bg} 89%, #fff)` : "#27282c");
  const see = (col: string, pct: number) => (img ? `color-mix(in srgb, ${col} ${pct}%, transparent)` : col);
  const r = theme.radius === "reto" ? 3 : theme.radius === "redondo" ? 12 : 7;
  return (
    <div className="relative h-[96px] overflow-hidden rounded-[12px]" style={{ background: bg, fontFamily: FONTS[theme.font].css }}>
      {img && <span className="absolute -inset-3 bg-cover bg-center" style={{ backgroundImage: `url("${img}")`, filter: `blur(${Math.min(theme.blur, 8)}px)` }} aria-hidden />}
      <div className="relative grid h-full grid-cols-[18px_58px_1fr] gap-[3px] p-1.5" aria-hidden>
        <span style={{ background: see(bg, 60), borderRadius: r }} />
        <span className="flex flex-col gap-1 p-1.5" style={{ background: see(panel, 75), borderRadius: r }}>
          {[70, 50, 60].map((w) => (
            <span key={w} className="h-1.5 rounded-full bg-oat/25" style={{ width: `${w}%` }} />
          ))}
        </span>
        <span
          className="flex flex-col justify-end gap-1.5 p-2"
          style={{ background: `${wall ? `${wall}, ` : ""}${see(chat, 82)}`, ["--wall-tint" as string]: c, borderRadius: r }}
        >
          {[62, 40].map((w) => (
            <span
              key={w}
              className="block text-[10.5px] leading-none text-oat/80"
              style={theme.bubbles ? { width: "fit-content", padding: "4px 7px", borderRadius: 9, background: "rgb(255 255 255 / 0.09)" } : undefined}
            >
              {w > 50 ? "bora jogar?" : "partiu"}
            </span>
          ))}
          <span className="h-3.5 rounded-[5px]" style={{ background: theme.accent || c, opacity: 0.85, width: 38 }} />
        </span>
      </div>
      <span className="absolute right-2 top-2 flex gap-1">
        <span className="rounded-full bg-cocoa-0/75 px-2 py-0.5 text-[11.5px] font-semibold">{theme.style === "normal" ? "Sólido" : "Vidro"}</span>
        {theme.density !== "padrao" && <span className="rounded-full bg-cocoa-0/75 px-2 py-0.5 text-[11.5px]">{DENSITY_NAME[theme.density]}</span>}
      </span>
    </div>
  );
}

/** Publica o visual que a pessoa montou em Aparência, do jeito que está. */
function PublishTheme({ done }: { done: () => void }) {
  const look = useLook();
  const theme = cleanTheme(look);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const walls = [theme.wall_server && `servidores: ${WALLS[theme.wall_server].name}`, theme.wall_dm && `conversas: ${WALLS[theme.wall_dm].name}`].filter(Boolean);
  return (
    <form
      className="mb-5 space-y-2.5 rounded-[14px] bg-cocoa-3 p-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError("");
        try {
          await api("/store/themes", { json: { name, description, ...theme } });
          toast("Tema publicado.");
          done();
        } catch (x) {
          setError(errorText(x));
        } finally {
          setBusy(false);
        }
      }}
    >
      <p className="text-[13.5px] text-oat/60">
        O tema é o seu visual de agora em Aparência: cores do app, letra, cantos, balões, imagem de fundo, vidro, densidade, destaque e fundos do chat. Para mudar alguma coisa, ajuste em Aparência e volte aqui.
      </p>
      <ThemePreview theme={theme} />
      <p className="text-[12.5px] text-oat/50">
        Fundo do chat: {walls.length ? walls.join(" · ") : "nenhum"}
        {theme.tint === "servidor" ? " · o vidro segue a cor de cada servidor" : theme.tint === "perfil" ? " · o vidro segue a cor do perfil de quem usar" : ""}
      </p>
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
              {it.kind === "theme" && <span className="size-9 rounded-full" style={{ background: themeColor(cleanTheme(it.data)) }} />}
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
