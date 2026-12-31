"use client";

// Configurações → Conquistas: a coleção (ícones pequenos, por assunto) e o Equipar (o cartão muda na hora).
import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, Lock, Plus, Search } from "lucide-react";
import { api, errorText } from "@/lib/api";
import { FLAIR_SLOTS, nameStyle, PLATES, RARITY, rarityOf, rewardLabel, showcaseOf } from "@/lib/badges";
import { plateOfHunt, type HuntId } from "@/lib/cacadas";
import { albumOf, nearest, place, placesOf } from "@/lib/conquistas";
import { setMe, useStore } from "@/lib/store";
import type { Achievements, Flair, Me, Rarity, RewardInfo, ShowItem } from "@/lib/types";
import { toast } from "@/lib/ui";
import { Avatar, FormError } from "./bits";
import { HuntArt } from "./cacada-itens";
import { RewardArt } from "./conquista-icones";
import { CardPreview } from "./destaques";
import { RarityTag, RewardPreview } from "./flair";

/** O que a pessoa já ganhou (o servidor conta as horas). */
export function useAchievements() {
  const [data, setData] = useState<Achievements | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    api<Achievements>("/me/conquistas")
      .then((d) => live && setData(d))
      .catch((e) => live && setError(errorText(e)));
    return () => {
      live = false;
    };
  }, []);
  return { data, error };
}

type Group = "jogos" | "turma" | "eventos" | "secretas";
interface Won {
  key: string;
  reward: string;
  name: string;
  how: string;
  rarity: Rarity;
  groups: Group[];
  at?: string;
  first?: boolean;
  rewards: RewardInfo[];
}

const TABS: { id: "tudo" | Group; label: string }[] = [
  { id: "tudo", label: "Tudo" },
  { id: "jogos", label: "Jogos" },
  { id: "turma", label: "Turma" },
  { id: "eventos", label: "Eventos" },
  { id: "secretas", label: "Secretas" },
];
/** Quantas aparecem antes de "Ver todas". */
const FIRST = 14;

const amount = (n: number, unit: string) => `${Number.isInteger(n) ? n : n.toFixed(1).replace(".", ",")}${unit ? ` ${unit}` : ""}`;
const day = (iso?: string) => (iso ? iso.split("-").reverse().join("/") : "");
const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const RANK = Object.keys(RARITY) as Rarity[];

/** Quando a caçada foi achada pela primeira vez ("caca:natal-2026" → "2026-12-24"). */
function foundAt(when: Record<string, string> | undefined, hunt: string) {
  return Object.entries(when ?? {})
    .filter(([c]) => c.startsWith("caca:") && c.slice(5).replace(/-\d+$/, "") === hunt)
    .map(([, d]) => d)
    .sort()[0];
}

function wonOf(data: Achievements): Won[] {
  const out: Won[] = [];
  for (const t of data.tracks)
    for (const s of t.steps)
      if (s.unlocked)
        out.push({
          key: s.reward,
          reward: s.reward,
          name: s.reward.startsWith("plate:") ? (PLATES[s.reward.slice(6)]?.title ?? s.label) : s.label,
          how: `${t.name}: ${amount(s.at, t.unit)}.`,
          rarity: s.rarity ?? rarityOf(s.reward),
          groups: [t.group === "jogos" ? "jogos" : "turma"],
          rewards: [{ reward: s.reward, label: s.label, rarity: s.rarity ?? rarityOf(s.reward) }],
        });
  const cards = [
    ...(data.secrets ?? []).map((c) => ({ c, groups: ["secretas", c.group === "call" ? "turma" : "jogos"] as Group[], at: data.when?.[c.code] })),
    ...(data.specials ?? []).map((c) => ({ c, groups: ["turma"] as Group[], at: undefined })),
    ...(data.cacadas ?? []).flatMap((h) => (h.card ? [{ c: h.card, groups: ["eventos"] as Group[], at: foundAt(data.when, h.id) }] : [])),
  ];
  for (const { c, groups, at } of cards)
    out.push({
      key: c.code,
      reward: c.reward,
      name: c.name,
      how: c.how,
      rarity: c.rarity ?? rarityOf(c.reward),
      groups,
      at,
      first: c.first,
      rewards: c.rewards?.length ? c.rewards : [{ reward: c.reward, label: c.label, rarity: c.rarity ?? rarityOf(c.reward) }],
    });
  // mais raras primeiro; no empate, as mais novas
  return out.sort((a, b) => RANK.indexOf(b.rarity) - RANK.indexOf(a.rarity) || (b.at ?? "").localeCompare(a.at ?? ""));
}

const GRID = "grid grid-cols-3 gap-2 sm:grid-cols-[repeat(auto-fill,minmax(108px,1fr))]";

/** O desenho do prêmio. Moldura e nome aparecem de verdade, com a foto e a letra da pessoa. */
function Face({ reward, small }: { reward: string; small?: boolean }) {
  const me = useStore((s) => s.me)!;
  const [slot, value] = reward.split(":");
  if (slot === "deco") return <Avatar name={me.display_name} avatar={me.avatar} accent={me.accent} size={small ? 26 : 34} deco={value} />;
  if (slot === "name") {
    const st = nameStyle({ ...me, flair: { name: value } as Flair });
    return (
      <span className={`font-display font-semibold leading-none ${small ? "text-[19px]" : "text-[24px]"} ${st.className}`} style={st.style}>
        Aa
      </span>
    );
  }
  return <RewardArt reward={reward} className={small ? "size-7" : "size-[34px]"} />;
}

/** Um quadradinho: o desenho dentro do anel da raridade, e o nome embaixo. */
function Tile({ reward, name, rarity, on, off, first, sub, pct, onClick, label }: { reward: string; name: string; rarity: Rarity; on?: boolean; off?: boolean; first?: boolean; sub?: string; pct?: number; onClick?: () => void; label?: string }) {
  const body = (
    <>
      <span className={`conq-anel rar-${rarity} relative mx-auto grid size-[54px] place-items-center rounded-full ${off ? "is-off" : ""}`} style={{ ["--rar" as string]: RARITY[rarity].color }}>
        <Face reward={reward} />
        {first && <span className="absolute -bottom-1 -right-1 grid h-5 min-w-5 place-items-center rounded-full bg-honey px-1 text-[10.5px] font-bold text-cocoa-0">1º</span>}
      </span>
      <span className="mt-2 line-clamp-2 block text-[12.5px] font-semibold leading-[1.2]">{name}</span>
      {sub && <span className="mt-0.5 block text-[11.5px] text-oat/50">{sub}</span>}
      {pct !== undefined && (
        <span className="mx-3 mt-2 block h-1 overflow-hidden rounded-full bg-cocoa-5">
          <span className="block h-full rounded-full bg-ember" style={{ width: `${Math.round(pct * 100)}%` }} />
        </span>
      )}
    </>
  );
  const shape = "block w-full rounded-[12px] px-1.5 pb-2.5 pt-3 text-center";
  if (!onClick) return <div className={`${shape} bg-cocoa-3/60 text-oat/60`}>{body}</div>;
  return (
    <button type="button" onClick={onClick} aria-pressed={!!on} aria-label={label} className={`press ${shape} transition-colors ${on ? "bg-ember/20 ring-2 ring-ember" : "bg-cocoa-3 hover:bg-cocoa-4"}`}>
      {body}
    </button>
  );
}

function More({ open, onClick, children }: { open?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} aria-expanded={!!open} className="press mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-[12px] bg-cocoa-3 py-3 text-[13.5px] font-semibold text-oat/70 hover:bg-cocoa-4 hover:text-oat">
      {children} <ChevronDown className={`size-4 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden />
    </button>
  );
}

function Title({ children, note }: { children: React.ReactNode; note?: React.ReactNode }) {
  return (
    <h3 className="mb-2.5 mt-6 flex items-baseline gap-2 text-[15px] font-semibold first:mt-0">
      {children} {note !== undefined && <span className="text-[13px] font-normal text-oat/50">{note}</span>}
    </h3>
  );
}

export function ConquistasTab({ start }: { start?: "equipar" }) {
  const { data, error } = useAchievements();
  const [page, setPage] = useState<"lista" | "equipar">(start === "equipar" ? "equipar" : "lista");
  return (
    <div className="max-w-4xl">
      <div className="mb-5 flex flex-wrap items-center gap-x-5 gap-y-3 pr-10">
        <h2 className="font-display text-[30px] leading-tight">Conquistas</h2>
        <div role="tablist" aria-label="Conquistas" className="flex rounded-[12px] bg-cocoa-3 p-1">
          {(
            [
              ["lista", "Coleção"],
              ["equipar", "Equipar"],
            ] as const
          ).map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={page === id} onClick={() => setPage(id)} className={`press h-8 rounded-[9px] px-4 text-[13.5px] font-semibold ${page === id ? "bg-cocoa-5 text-oat" : "text-oat/55 hover:text-oat"}`}>
              {label}
            </button>
          ))}
        </div>
      </div>
      <FormError>{error}</FormError>
      {!data && !error && <p className="text-[14px] text-oat/50">Carregando…</p>}
      {data && (page === "lista" ? <Collection data={data} goEquip={() => setPage("equipar")} /> : <Equip data={data} />)}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* a coleção                                                            */
/* ------------------------------------------------------------------ */

function Collection({ data, goEquip }: { data: Achievements; goEquip: () => void }) {
  const [tab, setTab] = useState<(typeof TABS)[number]["id"]>("tudo");
  const [q, setQ] = useState("");
  const [all, setAll] = useState(false);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const won = useMemo(() => wonOf(data), [data]);
  const near = useMemo(() => nearest(data), [data]);
  const find = plain(q.trim());
  const list = won.filter((w) => (tab === "tudo" || w.groups.includes(tab)) && (!find || plain(`${w.name} ${w.how}`).includes(find)));
  const shown = all || find ? list : list.slice(0, FIRST);
  const opened = won.find((w) => w.key === openKey);
  const total = data.secrets_total ?? 0;
  const foundSecrets = data.secrets?.length ?? 0;
  const nearHere = tab === "tudo" ? near : tab === "secretas" || tab === "eventos" ? [] : near.filter((n) => (n.track.group === "jogos" ? "jogos" : "turma") === tab);
  const pick = (key: string) => setOpenKey((k) => (k === key ? null : key));
  return (
    <>
      <div className="mb-5 flex flex-wrap items-center gap-2">
        <div role="tablist" aria-label="Assunto" className="flex flex-wrap gap-1">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => {
                setTab(t.id);
                setAll(false);
                setOpenKey(null);
              }}
              className={`press rounded-[10px] px-3.5 py-2 text-[13.5px] ${tab === t.id ? "bg-cocoa-4 font-semibold text-oat" : "text-oat/55 hover:bg-cocoa-3 hover:text-oat"}`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <label className="relative ml-auto w-full sm:w-[200px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-oat/40" aria-hidden />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar" aria-label="Buscar conquista" className="field h-9 w-full !pl-9 text-[14px]" />
        </label>
      </div>

      {tab === "eventos" && !find ? (
        <Album data={data} openKey={openKey} onPick={pick} />
      ) : (
        <section>
          <Title note={tab === "secretas" ? `${foundSecrets} de ${total} encontradas` : list.length}>{find ? "Encontradas na busca" : "Conquistadas"}</Title>
          {list.length ? (
            <div className={GRID}>
              {shown.map((w) => (
                <Tile key={w.key} reward={w.reward} name={w.name} rarity={w.rarity} first={w.first} on={openKey === w.key} onClick={() => pick(w.key)} />
              ))}
            </div>
          ) : (
            <p className="rounded-[14px] bg-cocoa-3 p-4 text-[14px] leading-relaxed text-oat/60">
              {find ? "Nada com esse nome." : tab === "secretas" ? "Nenhuma ainda. Elas não dão pista: aparecem quando você menos espera." : "Nenhuma por aqui ainda. As mais fáceis estão logo abaixo."}
            </p>
          )}
          {!find && list.length > FIRST && (
            <More open={all} onClick={() => setAll((a) => !a)}>
              {all ? "Mostrar menos" : `Ver todas as ${list.length}`}
            </More>
          )}
        </section>
      )}

      {opened && <Detail won={opened} goEquip={goEquip} />}

      {!find && !!nearHere.length && (
        <section>
          <Title>Quase lá</Title>
          <div className={GRID}>
            {nearHere.map(({ track: t, step: s, pct }) => (
              <Tile key={s.reward} reward={s.reward} name={s.label} rarity={s.rarity ?? rarityOf(s.reward)} off pct={pct} sub={`${amount(t.value, t.unit)} de ${amount(s.at, t.unit)}`} />
            ))}
          </div>
          <p className="mt-2.5 text-[13px] text-oat/50">As horas contam numa call com mais alguém. As vitórias contam em qualquer minijogo.</p>
        </section>
      )}
    </>
  );
}

function Detail({ won: w, goEquip }: { won: Won; goEquip: () => void }) {
  const me = useStore((s) => s.me)!;
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.scrollIntoView({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [w.key]);
  return (
    <div ref={ref} className="enter-pop mt-3 rounded-[16px] bg-cocoa-3 p-4" aria-live="polite">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <b className="text-[17px] font-semibold">{w.name}</b>
        <RarityTag rarity={w.rarity} />
        <button type="button" onClick={goEquip} className="btn-ember ml-auto h-9 px-4 text-[13.5px]">
          Equipar
        </button>
      </div>
      <p className="mt-1 text-[13.5px] text-oat/65">
        {w.how}
        {w.at && <span className="text-oat/45"> Em {day(w.at)}.</span>}
      </p>
      {w.first && <p className="mt-1 text-[13px] font-semibold text-honey">Você foi a primeira pessoa a achar.</p>}
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {w.rewards.map((r) => (
          <div key={r.reward} className="min-w-0">
            <p className="mb-1 text-[12px] text-oat/45">{rewardLabel(r.reward)}</p>
            <RewardPreview reward={r.reward} user={me} />
          </div>
        ))}
      </div>
    </div>
  );
}

function Album({ data, openKey, onPick }: { data: Achievements; openKey: string | null; onPick: (key: string) => void }) {
  const years = [...albumOf(data)];
  const [open, setOpen] = useState<number[]>([]);
  const live = (data.cacadas ?? []).filter((h) => h.live && !h.unlocked);
  return (
    <section>
      {!!live.length && (
        <p className="mb-4 flex items-center gap-2.5 rounded-[12px] bg-ember/15 px-4 py-3 text-[14px]">
          <Lock className="size-4 shrink-0 text-ember-2" aria-hidden />
          {live.length === 1 ? "Tem um item escondido no app agora." : `Tem ${live.length} itens escondidos no app agora.`}
        </p>
      )}
      {!years.length && (
        <p className="rounded-[14px] bg-cocoa-3 p-4 text-[14px] leading-relaxed text-oat/60">
          Seu álbum está vazio. Em cada data tem um item escondido no app, e 10 minutos em call com mais alguém valem o selo.
        </p>
      )}
      {years.map(([year, list], i) => {
        const show = i === 0 || open.includes(year);
        return (
          <div key={year} className="mb-3">
            {i === 0 ? (
              <Title note={`${list.length} ${list.length === 1 ? "figurinha" : "figurinhas"}`}>Álbum {year}</Title>
            ) : (
              <More open={show} onClick={() => setOpen((o) => (o.includes(year) ? o.filter((y) => y !== year) : [...o, year]))}>
                Álbum {year} · {list.length} {list.length === 1 ? "figurinha" : "figurinhas"}
              </More>
            )}
            {show && (
              <div className={`${GRID} ${i ? "mt-2.5" : ""}`}>
                {list.map((s) => {
                  const key = `caca:${s.event}`;
                  const inside = (
                    <>
                      <span className="mx-auto grid size-[54px] place-items-center">
                        {plateOfHunt(s.event) in PLATES ? <HuntArt id={s.event as HuntId} className={`size-[50px] ${s.item ? "" : "opacity-70 grayscale"}`} /> : <span className="text-[34px] leading-none">{s.icon}</span>}
                      </span>
                      <span className="mt-2 line-clamp-2 block text-[12.5px] font-semibold leading-[1.2]">{s.name}</span>
                      <span className="mt-1.5 flex justify-center gap-1 text-[10.5px] font-semibold">
                        {s.item && <span className="rounded-full bg-honey/20 px-1.5 py-0.5 text-honey">Item</span>}
                        {s.badge && <span className="rounded-full bg-moss/25 px-1.5 py-0.5 text-oat/85">Selo</span>}
                      </span>
                    </>
                  );
                  const shape = "figurinha block w-full rounded-[12px] px-1.5 pb-2.5 pt-3 text-center";
                  return s.item ? (
                    <button key={`${s.event}${year}`} type="button" aria-pressed={openKey === key} onClick={() => onPick(key)} className={`press ${shape} ${openKey === key ? "bg-ember/20 ring-2 ring-ember" : "bg-cocoa-3 hover:bg-cocoa-4"}`}>
                      {inside}
                    </button>
                  ) : (
                    <div key={`${s.event}${year}`} className={`${shape} bg-cocoa-3`}>
                      {inside}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* equipar                                                              */
/* ------------------------------------------------------------------ */

type FlairSlot = Exclude<keyof Flair, "plate">;
type SlotId = "d0" | "d1" | "d2" | "placa" | "selo" | FlairSlot;
const SHOW_SLOTS: { id: SlotId; label: string; hint: string }[] = [
  { id: "d0", label: "Destaque 1", hint: "Aparece no cartão, com o nome embaixo." },
  { id: "d1", label: "Destaque 2", hint: "Aparece no cartão, com o nome embaixo." },
  { id: "d2", label: "Destaque 3", hint: "Aparece no cartão, com o nome embaixo." },
  { id: "placa", label: "Placa", hint: "A conquista por escrito, na largura do cartão." },
  { id: "selo", label: "Selo", hint: "Um quadradinho ao lado do seu nome, no perfil e no chat." },
];
const FLAIR_LABEL: Record<FlairSlot, string> = { deco: "Moldura", name: "Nome", effect: "Efeito", nameplate: "Lista", ring: "Aro", banner: "Banner" };

function Equip({ data }: { data: Achievements }) {
  const me = useStore((s) => s.me)!;
  const [slot, setSlot] = useState<SlotId>("d0");
  const [all, setAll] = useState(false);
  const [draft, setDraft] = useState<{ showcase?: ShowItem[]; flair?: Flair } | null>(null);
  const saving = useRef(0);
  const unlocked = useMemo(() => new Set(data.unlocked), [data]);
  const won = useMemo(() => wonOf(data), [data]);
  const items = draft?.showcase ?? showcaseOf(me);
  const flair: Flair = { ...(me.flair ?? {}), ...draft?.flair };
  const places = placesOf(items);
  const firsts = new Set(won.filter((w) => w.first).map((w) => w.reward));

  const save = async (showcase: ShowItem[] | null, patch: Record<string, string> | null) => {
    const turn = ++saving.current;
    // muda na hora; se o servidor recusar, volta
    setDraft((d) => ({ showcase: showcase ?? d?.showcase, flair: { ...d?.flair, ...patch } as Flair }));
    try {
      const next = await api<Me>("/me", { method: "PATCH", json: { ...(showcase && { showcase: showcase.map(({ plate, mode }) => ({ plate, mode })) }), ...(patch && { flair: patch }) } });
      if (turn === saving.current) {
        setMe(next);
        setDraft(null);
      }
    } catch (e) {
      if (turn === saving.current) setDraft(null);
      toast(errorText(e));
    }
  };

  const isShow = (id: SlotId): boolean => id === "placa" || id === "selo" || /^d\d$/.test(id);
  const flairSlots = (Object.keys(FLAIR_LABEL) as FlairSlot[])
    .map((id) => ({ id, options: (FLAIR_SLOTS.find((s) => s.slot === id)?.options ?? []).filter((o) => unlocked.has(`${id}:${o.value}`)) }))
    .filter((s) => s.options.length || s.id === "deco");
  const inSlot = (id: SlotId): string | null => {
    if (id === "placa" || id === "selo") return places[id] ? `plate:${places[id]!.plate}` : null;
    if (isShow(id)) return places.d[Number(id[1])] ? `plate:${places.d[Number(id[1])]!.plate}` : null;
    return flair[id as FlairSlot] ? `${id}:${flair[id as FlairSlot]}` : null;
  };
  const current = inSlot(slot);
  const plates = won.flatMap((w) => w.rewards.filter((r) => r.reward.startsWith("plate:") && PLATES[r.reward.slice(6)]).map((r) => ({ reward: r.reward, name: PLATES[r.reward.slice(6)].title, rarity: r.rarity })));
  const options = isShow(slot) ? plates : (flairSlots.find((s) => s.id === slot)?.options ?? []).map((o) => ({ reward: `${slot}:${o.value}`, name: o.label, rarity: o.rarity }));
  const shown = all ? options : options.slice(0, FIRST);
  const choose = (reward: string) => {
    const off = current === reward;
    const value = reward.slice(reward.indexOf(":") + 1);
    if (isShow(slot)) void save(place(items, slot, off ? null : value), null);
    else void save(null, { [slot]: off ? "" : value });
  };
  const worn = items.length > 0 || flairSlots.some((s) => flair[s.id]);
  const preview: Me = { ...me, flair, showcase: items.map((x) => ({ ...x, ...(firsts.has(`plate:${x.plate}`) ? { first: true } : {}) })) };
  const title = isShow(slot) ? SHOW_SLOTS.find((s) => s.id === slot)!.label : FLAIR_LABEL[slot as FlairSlot];
  const hint = isShow(slot) ? SHOW_SLOTS.find((s) => s.id === slot)!.hint : (FLAIR_SLOTS.find((s) => s.slot === slot)?.title ?? "");

  const box = (id: SlotId, label: string) => {
    const reward = inSlot(id);
    return (
      <button
        key={id}
        type="button"
        aria-pressed={slot === id}
        aria-label={`${label}: ${reward ? (reward.startsWith("plate:") ? PLATES[reward.slice(6)].title : rewardLabel(reward)) : "vazio"}`}
        onClick={() => {
          setSlot(id);
          setAll(false);
        }}
        className={`press rounded-[12px] px-0.5 pb-2 pt-2.5 text-center text-[12px] sm:text-[11px] ${slot === id ? "bg-cocoa-4 text-oat ring-2 ring-ember" : "bg-cocoa-3 text-oat/60 hover:bg-cocoa-4"}`}
      >
        <span className={`conq-anel mx-auto mb-1.5 grid size-11 place-items-center rounded-full ${reward ? "" : "is-off"}`} style={{ ["--rar" as string]: reward ? RARITY[rarityOf(reward)].color : "transparent" }}>
          {reward ? <Face reward={reward} small /> : <Plus className="size-5 text-oat/35" aria-hidden />}
        </span>
        <span className="block whitespace-nowrap font-semibold tracking-tight">{label}</span>
      </button>
    );
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[276px_minmax(0,1fr)]">
      <div className="mx-auto w-full max-w-[320px] self-start lg:sticky lg:top-0">
        <CardPreview user={preview} />
      </div>
      <div className="min-w-0">
        <p className="mb-3 text-[13.5px] text-oat/55">Escolha um espaço e depois o item. O cartão muda na hora.</p>
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
          {SHOW_SLOTS.map((s) => box(s.id, s.label))}
          {flairSlots.filter((s) => s.id === "deco").map((s) => box(s.id, FLAIR_LABEL[s.id]))}
        </div>
        {flairSlots.length > 1 && (
          <>
            <p className="mb-2 mt-4 text-[13px] text-oat/50">Mais enfeites</p>
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">{flairSlots.filter((s) => s.id !== "deco").map((s) => box(s.id, FLAIR_LABEL[s.id]))}</div>
          </>
        )}
        <Title note={hint}>{title}</Title>
        {options.length ? (
          <div className={GRID}>
            {shown.map((o) => (
              <Tile key={o.reward} reward={o.reward} name={o.name} rarity={o.rarity} first={firsts.has(o.reward)} on={current === o.reward} onClick={() => choose(o.reward)} />
            ))}
          </div>
        ) : (
          <p className="rounded-[14px] bg-cocoa-3 p-4 text-[14px] leading-relaxed text-oat/60">
            {isShow(slot) ? "Você ainda não ganhou nenhuma placa. Criar um servidor ou transmitir a tela por 1 hora já libera a primeira." : "Você ainda não ganhou nada para este espaço. Veja o que está perto em Coleção."}
          </p>
        )}
        {options.length > FIRST && (
          <More open={all} onClick={() => setAll((a) => !a)}>
            {all ? "Mostrar menos" : `Ver todos os ${options.length}`}
          </More>
        )}
        {worn && (
          <button type="button" onClick={() => void save([], Object.fromEntries(flairSlots.filter((s) => flair[s.id]).map((s) => [s.id, ""])))} className="press mt-4 rounded-[10px] px-3 py-2 text-[13.5px] font-semibold text-[#ff8f92] hover:bg-rust/15">
            Tirar tudo
          </button>
        )}
      </div>
    </div>
  );
}
