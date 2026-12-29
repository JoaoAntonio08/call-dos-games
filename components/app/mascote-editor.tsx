"use client";

// Configurações do servidor › Mascote: escolher a imagem, tirar o fundo, dar nome e ver como fica antes de salvar.
import { useMemo, useRef, useState } from "react";
import { ImagePlus, Trash2 } from "lucide-react";
import { api, errorText, upload } from "@/lib/api";
import { readPixels, toCanvas, type Form } from "@/lib/mascote";
import { boundsOf, hasCutout, removeBackground, roundCut, type Pixels } from "@/lib/mascote-pontos";
import { ask, toast } from "@/lib/ui";
import type { Server } from "@/lib/types";
import { FormError, Section } from "./bits";
import { Barra } from "./lista";
import { MascoteFigura } from "./mascote";

type Cut = "pronta" | "fundo" | "redondo";
const READY = [
  ["caramelo", "Caramelo"],
  ["gato", "Gato"],
  ["capivara", "Capivara"],
] as const;
const MOODS = [
  ["normal", "Acordado"],
  ["dorme", "Dormindo"],
  ["danca", "Dançando"],
  ["trofeu", "Troféu"],
] as const;
type Mood = (typeof MOODS)[number][0];
const SIDE = 384;
const pill = (on: boolean) => `press h-8 rounded-[8px] px-3 text-[13px] ${on ? "bg-cocoa-5 text-oat" : "bg-cocoa-4 text-oat/70 hover:text-oat"}`;

function cutOf(px: Pixels, cut: Cut, tolerance: number): Pixels | null {
  const done = cut === "fundo" ? removeBackground(px, tolerance) : cut === "redondo" ? roundCut(px) : px;
  const b = boundsOf(done);
  if (!b) return null;
  // corta a sobra e centraliza num quadrado: todo mascote ocupa o mesmo espaço
  const side = Math.round(Math.max(b.w, b.h) * 1.06);
  const c = document.createElement("canvas");
  c.width = c.height = side;
  const g = c.getContext("2d", { willReadFrequently: true })!;
  g.drawImage(toCanvas(done), b.x, b.y, b.w, b.h, (side - b.w) / 2, (side - b.h) / 2, b.w, b.h);
  return g.getImageData(0, 0, side, side);
}

export function MascoteEditor({ server }: { server: Server }) {
  const mascot = server.mascot ?? null;
  const [name, setName] = useState<string | null>(null);
  const [source, setSource] = useState<Pixels | null>(null);
  const [cut, setCut] = useState<Cut>("pronta");
  const [tolerance, setTolerance] = useState(24);
  const [mood, setMood] = useState<Mood>("normal");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const shown = name ?? mascot?.name ?? "";
  const result = useMemo(() => (source ? cutOf(source, cut, tolerance) : null), [source, cut, tolerance]);
  const dirty = !!source || (name !== null && !!mascot && name.trim() !== mascot.name);

  async function pick(blob: Blob, suggested?: string) {
    setError("");
    try {
      const bmp = await createImageBitmap(blob);
      const px = readPixels(bmp, SIDE);
      bmp.close();
      setSource(px);
      setCut(hasCutout(px) ? "pronta" : "fundo");
      setMood("normal");
      if (suggested && !shown) setName(suggested);
    } catch {
      setError("Não consegui abrir essa imagem. Use PNG, JPG ou WebP.");
    }
  }

  async function save() {
    const clean = shown.trim();
    if (!clean) return setError("Dê um nome para o mascote.");
    if (source && !result) return setError("O recorte apagou a imagem quase toda. Diminua a força ou use o recorte redondo.");
    setBusy(true);
    setError("");
    try {
      if (result) {
        const blob = await new Promise<Blob | null>((ok) => toCanvas(result).toBlob(ok, "image/png"));
        if (!blob) throw new Error("Não consegui preparar a imagem.");
        await upload(`/servers/${server.id}/mascot`, new File([blob], "mascote.png", { type: "image/png" }), { name: clean });
      } else await api(`/servers/${server.id}`, { method: "PATCH", json: { mascot_name: clean } });
      setSource(null);
      setName(null);
      toast(`${clean} está pronto para a turma.`);
    } catch (e) {
      setError(errorText(e));
    }
    setBusy(false);
  }

  async function remove() {
    if (!(await ask({ title: `Tirar ${mascot?.name}?`, text: "O mascote some para a turma toda. Para voltar, é preciso mandar a imagem de novo.", ok: "Tirar mascote", danger: true }))) return;
    try {
      await api(`/servers/${server.id}/mascot`, { method: "DELETE" });
      setSource(null);
      setName(null);
    } catch (e) {
      toast(errorText(e));
    }
  }

  const look = result ? { pixels: result } : !source && mascot ? { src: mascot.url } : null;
  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_280px]">
      <div className="min-w-0">
        <Section title="Imagem" hint="Funciona melhor com um bicho ou personagem de corpo inteiro e fundo transparente ou liso. Como a imagem só tem a frente, ele balança e vira um pouco, mas não dá a volta.">
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => input.current?.click()} className="btn-ember flex h-9 items-center gap-2 px-3.5 text-[13.5px]">
              <ImagePlus className="size-4" /> {mascot || source ? "Trocar imagem" : "Escolher imagem"}
            </button>
            <input
              ref={input}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) void pick(f);
              }}
            />
            <span className="text-[13px] text-oat/45">ou comece com um pronto:</span>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {READY.map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() =>
                  void fetch(`/mascotes/${id}.webp`)
                    .then((r) => (r.ok ? r.blob() : Promise.reject(new Error())))
                    .then((b) => pick(b, label))
                    .catch(() => setError("Não consegui carregar esse mascote. Tente de novo."))
                }
                className="press flex w-[104px] flex-col items-center rounded-[12px] bg-cocoa-3 px-2 pb-2 pt-1.5 text-[13px] text-oat/75 hover:bg-cocoa-4 hover:text-oat"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/mascotes/${id}.webp`} alt="" className="size-[76px] object-contain" />
                {label}
              </button>
            ))}
          </div>
        </Section>
        {source && (
          <Section title="Recorte" hint="Foto com muita coisa atrás não sai bem no “Tirar o fundo”: recorte antes no celular ou use o redondo.">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ["pronta", "Imagem inteira"],
                  ["fundo", "Tirar o fundo"],
                  ["redondo", "Redondo"],
                ] as const
              ).map(([id, label]) => (
                <button key={id} type="button" aria-pressed={cut === id} onClick={() => setCut(id)} className={pill(cut === id)}>
                  {label}
                </button>
              ))}
            </div>
            {cut === "fundo" && (
              <label className="mt-3 flex max-w-sm items-center gap-3 text-[13px] text-oat/60">
                Força
                <Barra value={tolerance} min={2} max={80} onChange={(e) => setTolerance(Number(e.target.value))} aria-label="Força do recorte" className="flex-1" />
              </label>
            )}
          </Section>
        )}
        <Section title="Nome" hint="Aparece quando ele acorda, dança e entrega o troféu.">
          <input className="field max-w-sm" value={shown} maxLength={24} placeholder="Pipoca" onChange={(e) => setName(e.target.value)} />
        </Section>
        <FormError>{error}</FormError>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button type="button" disabled={!dirty || busy} onClick={() => void save()} className="btn-ember h-10 px-5 text-[14px]">
            {busy ? "Salvando…" : "Salvar mascote"}
          </button>
          {source && (
            <button type="button" onClick={() => (setSource(null), setName(null), setError(""))} className="btn-quiet h-10 px-4 text-[14px]">
              Desfazer
            </button>
          )}
          {mascot && !source && (
            <button type="button" onClick={() => void remove()} className="press flex h-10 items-center gap-2 rounded-[12px] px-3 text-[14px] text-[#ff8f92] hover:bg-rust/15">
              <Trash2 className="size-4" /> Tirar mascote
            </button>
          )}
        </div>
      </div>
      <div>
        <div className="sticky top-0">
          <p className="label mb-3 text-oat/50">Prévia</p>
          <div className="grid h-[280px] place-items-center rounded-[16px] bg-cocoa-1">
            {look ? (
              <MascoteFigura
                key={look.src ?? "previa"}
                {...look}
                size={250}
                accent={server.accent}
                label={`Prévia de ${shown || "mascote"}`}
                sleeping={mood === "dorme"}
                dancing={mood === "danca"}
                form={mood === "trofeu" ? ("trofeu" satisfies Form) : null}
              />
            ) : (
              <p className="px-6 text-center text-[13.5px] text-oat/45">{source ? "O recorte apagou quase tudo." : "Escolha uma imagem para ver o mascote se montar."}</p>
            )}
          </div>
          {look && (
            <div className="mt-3 flex flex-wrap justify-center gap-1.5">
              {MOODS.map(([id, label]) => (
                <button key={id} type="button" aria-pressed={mood === id} onClick={() => setMood(id)} className={pill(mood === id)}>
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
