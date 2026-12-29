"use client";

/*
 * Conquistas em destaque no perfil: três espaços. Tocar num deles abre a janela: escolhe a conquista,
 * diz se ela aparece por escrito (placa) ou só a insígnia ao lado do nome, e vê o cartão mudar na hora.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { create } from "zustand";
import { Check, Plus, Trash2 } from "lucide-react";
import { api, errorText } from "@/lib/api";
import { setMe, useStore } from "@/lib/store";
import { toast } from "@/lib/ui";
import { cardLookOf, nameStyle, PLATES, RARITY, rarityOf, ringClass, SHOWCASE_MAX, showcaseOf } from "@/lib/badges";
import type { Achievements, Me, ShowItem } from "@/lib/types";
import { Avatar, CloseButton, Modal } from "./bits";
import { BadgeRow, Plate } from "./badges";
import { NameBadges, ProfileEffect, ShowPlates } from "./flair";
import { CardBanner, ThemeSong } from "./profile";
import { ServerTag } from "./estilo-cargo";

type Mode = ShowItem["mode"];
const MODE_LABEL: Record<Mode, string> = { placa: "Por escrito", selo: "Só a insígnia" };

/** Qual espaço está sendo editado (e, vindo da carta de uma conquista, qual já entra escolhida). */
const useEditor = create<{ slot: number | null; plate?: string }>(() => ({ slot: null }));

export async function saveShowcase(items: ShowItem[]): Promise<boolean> {
  try {
    setMe(await api<Me>("/me", { method: "PATCH", json: { showcase: items.map(({ plate, mode }) => ({ plate, mode })) } }));
    return true;
  } catch (e) {
    toast(errorText(e));
    return false;
  }
}

/** Abre a janela já com esta conquista: no espaço dela, ou no primeiro vazio. */
export function editShowcase(plate: string) {
  const me = useStore.getState().me;
  if (!me) return;
  const items = showcaseOf(me);
  const at = items.findIndex((x) => x.plate === plate);
  if (at < 0 && items.length >= SHOWCASE_MAX) return toast("Os 3 espaços estão cheios. Toque em um deles, no alto, para trocar.");
  useEditor.setState({ slot: at < 0 ? items.length : at, plate });
}

/** Os três espaços. `data` é a resposta de /me/conquistas (o que a pessoa já liberou). */
export function ShowcaseSlots({ data }: { data: Achievements | null }) {
  const me = useStore((s) => s.me)!;
  const { slot, plate } = useEditor();
  const items = showcaseOf(me);
  // sair da tela com a janela aberta não pode fazer ela reabrir depois
  useEffect(() => () => useEditor.setState({ slot: null, plate: undefined }), []);
  return (
    <>
      <div className="grid grid-cols-3 gap-2.5">
        {Array.from({ length: SHOWCASE_MAX }, (_, i) => {
          const it = items[i];
          const p = it && PLATES[it.plate];
          return (
            <button
              key={i}
              type="button"
              disabled={!data}
              onClick={() => useEditor.setState({ slot: Math.min(i, items.length), plate: undefined })}
              aria-label={p ? `Espaço ${i + 1}: ${p.title}, ${MODE_LABEL[it.mode].toLowerCase()}. Mudar` : `Espaço ${i + 1} vazio. Escolher uma conquista`}
              className={`press group flex min-h-[112px] flex-col items-center justify-center gap-1.5 rounded-[14px] p-3 text-center transition-colors ${
                p ? "bg-cocoa-3 hover:bg-cocoa-4" : "border-2 border-dashed border-oat/15 text-oat/45 hover:border-oat/35 hover:text-oat/80"
              }`}
            >
              {p ? (
                <>
                  <NameBadges user={{ showcase: [{ ...it, mode: "selo" }] }} size="lg" still />
                  <span className="line-clamp-2 text-[13px] font-semibold leading-tight">{p.title}</span>
                  <span className="text-[11.5px] text-oat/50">{MODE_LABEL[it.mode]}</span>
                </>
              ) : (
                <>
                  <Plus className="size-6" aria-hidden />
                  <span className="text-[12px] font-semibold">Espaço vazio</span>
                </>
              )}
            </button>
          );
        })}
      </div>
      {slot !== null && data && <Editor key={`${slot}:${plate ?? ""}`} slot={slot} start={plate} data={data} me={me} />}
    </>
  );
}

function Editor({ slot, start, data, me }: { slot: number; start?: string; data: Achievements; me: Me }) {
  const items = showcaseOf(me);
  const now = items[slot];
  const [plate, setPlate] = useState<string | null>(start ?? now?.plate ?? null);
  const [mode, setMode] = useState<Mode>(now?.mode ?? "placa");
  const [picking, setPicking] = useState(!plate);
  const [busy, setBusy] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const close = () => useEditor.setState({ slot: null, plate: undefined });

  // Esc fecha só esta janela, não as configurações atrás dela
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      close();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  const firsts = useMemo(() => new Set((data.cacadas ?? []).flatMap((h) => (h.card?.first ? [h.card.reward.slice(6)] : []))), [data]);
  // da mais rara para a mais comum
  const owned = useMemo(() => {
    const order = Object.keys(RARITY);
    return data.unlocked
      .filter((r) => r.startsWith("plate:") && PLATES[r.slice(6)])
      .sort((a, b) => order.indexOf(rarityOf(b)) - order.indexOf(rarityOf(a)))
      .map((r) => r.slice(6));
  }, [data]);
  const itemOf = (id: string, m: Mode): ShowItem => ({ ...(items.find((x) => x.plate === id) ?? {}), plate: id, mode: m, ...(firsts.has(id) ? { first: true } : {}) });
  const others = items.filter((x, i) => i !== slot && x.plate !== plate);
  const next = plate ? [...items.slice(0, slot).filter((x) => x.plate !== plate), itemOf(plate, mode), ...items.slice(slot + 1).filter((x) => x.plate !== plate)] : others;

  const save = async (value: ShowItem[], done: string) => {
    setBusy(true);
    const ok = await saveShowcase(value);
    setBusy(false);
    if (!ok) return;
    toast(done);
    close();
  };

  return (
    <Modal open onClose={close} label="Conquista em destaque" className="w-[min(820px,100%)]">
      <div className="flex items-start justify-between px-5 pt-5">
        <div>
          <h2 className="font-display text-[24px] leading-tight">{picking ? "Escolha uma conquista" : "Como ela aparece?"}</h2>
          <p className="mt-1 text-[13.5px] text-oat/55">{picking ? "As que você já ganhou, da mais rara para a mais comum." : "O cartão muda na hora. Só vale depois de salvar."}</p>
        </div>
        <CloseButton onClick={close} />
      </div>
      <div className="grid gap-6 p-5 md:grid-cols-[minmax(0,1fr)_300px]">
        <div className="flex min-w-0 flex-col">
          {picking ? (
            owned.length ? (
              <div ref={list} className="grid max-h-[min(440px,60svh)] content-start gap-2 overflow-y-auto pr-1">
                {owned.map((id) => {
                  const taken = items.some((x, i) => i !== slot && x.plate === id);
                  return (
                    <button
                      key={id}
                      type="button"
                      disabled={taken}
                      onClick={() => {
                        setPlate(id);
                        setPicking(false);
                      }}
                      aria-label={`${PLATES[id].title}${taken ? ", já está em outro espaço" : ""}`}
                      className={`press relative block w-full rounded-[13px] text-left outline-none focus-visible:ring-2 focus-visible:ring-ember disabled:cursor-not-allowed ${taken ? "opacity-40" : "hover:brightness-125"} ${id === plate ? "ring-2 ring-ember" : ""}`}
                    >
                      <Plate id={id} first={firsts.has(id)} />
                      {taken && <span className="absolute inset-y-0 right-3 grid place-items-center text-[11.5px] font-semibold">Em outro espaço</span>}
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="rounded-[14px] bg-cocoa-3 p-4 text-[14px] leading-relaxed text-oat/60">Você ainda não ganhou nenhuma placa. Criar um servidor ou transmitir a tela por 1 hora já libera a primeira.</p>
            )
          ) : (
            <>
              <div className="flex items-center gap-2">
                <Plate id={plate!} first={firsts.has(plate!)} className="min-w-0 flex-1" />
                <button type="button" onClick={() => setPicking(true)} className="btn-quiet h-9 shrink-0 px-3 text-[13px]">
                  Trocar
                </button>
              </div>
              <div role="radiogroup" aria-label="Como ela aparece" className="mt-4 grid grid-cols-2 gap-2.5">
                {(
                  [
                    ["placa", "A placa inteira, com o nome da conquista."],
                    ["selo", "Um quadradinho ao lado do seu nome, no perfil e no chat."],
                  ] as const
                ).map(([m, hint]) => (
                  <button
                    key={m}
                    type="button"
                    role="radio"
                    aria-checked={mode === m}
                    onClick={() => setMode(m)}
                    className={`press relative rounded-[14px] border-2 p-3 text-left ${mode === m ? "border-ember bg-ember/10" : "border-transparent bg-cocoa-3 hover:bg-cocoa-4"}`}
                  >
                    <span className="mb-2.5 flex h-12 items-center justify-center overflow-hidden rounded-[10px] bg-cocoa-0 px-2">
                      {m === "placa" ? (
                        <span className="max-w-full truncate rounded-[7px] bg-oat/10 px-2 py-1 text-[11.5px] font-semibold">{PLATES[plate!].title}</span>
                      ) : (
                        <span className="flex w-full min-w-0 items-center justify-center gap-1.5 text-[13px] font-semibold">
                          <span className="min-w-0 truncate">{me.display_name}</span>
                          <NameBadges user={{ showcase: [itemOf(plate!, "selo")] }} still />
                        </span>
                      )}
                    </span>
                    <span className="block text-[14px] font-semibold">{MODE_LABEL[m]}</span>
                    <span className="mt-0.5 block text-[12px] leading-snug text-oat/50">{hint}</span>
                    {mode === m && (
                      <span className="absolute right-2 top-2 grid size-5 place-items-center rounded-full bg-ember text-white">
                        <Check className="size-3.5" aria-hidden />
                      </span>
                    )}
                  </button>
                ))}
              </div>
            </>
          )}
          <div className="mt-auto flex items-center gap-2 pt-5">
            {now && (
              <button type="button" disabled={busy} onClick={() => void save(items.filter((_, i) => i !== slot), "Tirada do perfil.")} className="press flex h-10 items-center gap-1.5 rounded-[10px] px-3 text-[13.5px] font-semibold text-[#ff8f92] hover:bg-rust/15">
                <Trash2 className="size-4" aria-hidden /> Tirar
              </button>
            )}
            <button type="button" onClick={close} className="btn-quiet ml-auto h-10 px-4 text-[14px]">
              Cancelar
            </button>
            {!picking && (
              <button type="button" disabled={busy} onClick={() => void save(next, "Pronto, já está no seu perfil.")} className="btn-ember h-10 px-5 text-[14px]">
                {busy ? "Salvando…" : "Salvar"}
              </button>
            )}
          </div>
        </div>
        <div className="min-w-0">
          <p className="label mb-2 text-oat/40">Como fica</p>
          <CardPreview user={{ ...me, showcase: next }} />
        </div>
      </div>
    </Modal>
  );
}

/** Prévia do cartão de perfil (a mesma em Perfil e na escolha das conquistas). */
export function CardPreview({ user: u, song = false }: { user: Me; song?: boolean }) {
  const look = cardLookOf(u);
  const top = look.fullImage ? 132 : 100;
  return (
    <div className="relative overflow-hidden rounded-[18px] bg-cocoa-0" style={{ ["--dot-ring" as string]: look.ring ?? "var(--color-cocoa-0)", background: look.bg }}>
      <CardBanner user={u} height={top} />
      <ProfileEffect id={u.flair?.effect} />
      <div className="relative" style={{ height: top }}>
        {song && u.theme_song && <ThemeSong key={u.theme_song.video_id + u.theme_song.start} song={u.theme_song} autoplay={false} />}
      </div>
      <div className="relative px-4 pb-4">
        <span className={`-mt-10 inline-block rounded-full p-1.5 ${ringClass(u)}`} style={{ background: look.ring ?? "var(--color-cocoa-0)" }}>
          <Avatar name={u.display_name} avatar={u.avatar} accent={u.accent} size={72} status={u.status} play deco={u.flair?.deco} />
        </span>
        <BadgeRow user={u} className="mt-1" />
        <ShowPlates user={u} className="mt-2" />
        <div className={`relative mt-2 rounded-[14px] p-3 ${look.panel}`}>
          <p className={`relative font-display text-[22px] font-semibold leading-tight ${nameStyle(u).className}`} style={{ ...nameStyle(u).style, color: u.name_color || undefined }}>
            {u.display_name || " "}
            <NameBadges user={u} card className="mb-1 ml-2" />
          </p>
          <p className="flex flex-wrap items-center gap-x-1.5 text-[13px] text-oat/55">
            <span>
              @{u.username}
              {u.pronouns && ` · ${u.pronouns}`}
            </span>
            <ServerTag tag={u.tag} />
          </p>
          {u.custom_status && <p className="mt-2 text-[13px]">{u.custom_status}</p>}
          {u.bio && <p className="mt-2 whitespace-pre-wrap border-t border-oat/[0.08] pt-2 text-[13px] text-oat/80">{u.bio}</p>}
        </div>
      </div>
    </div>
  );
}
