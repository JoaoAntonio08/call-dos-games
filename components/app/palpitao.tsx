"use client";

// Palpitão: a turma palpita com fichas de brincadeira. As fichas não valem dinheiro e não passam de uma pessoa para outra.
import { useCallback, useEffect, useState } from "react";
import { Check, Coins, Crown, HandCoins, Plus, Trophy, X } from "lucide-react";
import { api, ApiError, errorText } from "@/lib/api";
import { AWARDS, awardsSeason, closesIn, num, packName, wouldReturn, type Palpitao, type Palpite } from "@/lib/palpitao";
import { useStore } from "@/lib/store";
import type { Server, User } from "@/lib/types";
import { ask, toast, useUI } from "@/lib/ui";
import { Avatar, FormError } from "./bits";
import { Barra, Lista } from "./lista";
import { Quando } from "./seletores";

const changed = (id: string) => window.dispatchEvent(new CustomEvent("cdg:palpitao-changed", { detail: { server_id: id } }));

/** A ficha da casa. */
function Chip({ className = "size-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden className={`shrink-0 ${className}`}>
      <circle cx="16" cy="16" r="15" fill="#c98a1b" />
      <circle cx="16" cy="16" r="13" fill="none" stroke="#fff3d6" strokeWidth="4" strokeDasharray="6.8 6.8" />
      <circle cx="16" cy="16" r="9.4" fill="#e5ab3d" stroke="#a86c0e" strokeWidth="1" />
      <path d="M12.6 16.4l2.5 2.5 4.6-5.2" fill="none" stroke="#5b3703" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
const Fichas = ({ n, className = "" }: { n: number; className?: string }) => (
  <span className={`inline-flex items-center gap-1 tabular-nums ${className}`}>
    <Chip className="size-[1.05em]" /> {num(n)}
  </span>
);

function localInput(d: Date) {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function PalpitaoView({ server }: { server: Server }) {
  const meId = useStore((s) => s.me?.id);
  const admin = server.members.find((m) => m.user.id === meId)?.role !== "member";
  const [data, setData] = useState<Palpitao | null>(null);
  const [missing, setMissing] = useState(false);
  const [form, setForm] = useState<"one" | "awards" | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const season = awardsSeason(now);

  const load = useCallback(() => {
    api<Palpitao>(`/servers/${server.id}/palpitao`)
      .then(setData)
      .catch((e) => (e instanceof ApiError && e.status === 404 ? setMissing(true) : toast(errorText(e))));
  }, [server.id]);
  useEffect(() => {
    load();
    const on = (e: Event) => {
      if ((e as CustomEvent<{ server_id: string }>).detail.server_id === server.id) load();
    };
    window.addEventListener("cdg:palpitao-changed", on);
    const t = window.setInterval(() => setNow(Date.now()), 20_000);
    return () => {
      window.removeEventListener("cdg:palpitao-changed", on);
      window.clearInterval(t);
    };
  }, [server.id, load]);

  const users: Record<string, User> = Object.fromEntries(server.members.map((m) => [m.user.id, m.user]));
  const nameOf = (id: string | null) => (id && (server.members.find((m) => m.user.id === id)?.nickname || users[id]?.display_name)) || "Alguém que saiu";
  // o relógio daqui passa na frente do servidor: fechou, fechou
  const items = (data?.items ?? []).map((p) => (p.status === "open" && Date.parse(p.closes_at) <= now ? { ...p, status: "closed" as const } : p));
  const open = items.filter((p) => p.status === "open");
  const waiting = items.filter((p) => p.status === "closed");
  const past = items.filter((p) => p.status === "done" || p.status === "void");
  const packs = [...new Set((data?.packs ?? []).map((p) => p.pack))].sort().reverse();
  const card = (p: Palpite) => <PalpiteCard key={p.id} p={p} data={data!} now={now} canSettle={p.author_id === meId || admin} serverId={server.id} users={users} nameOf={nameOf} />;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex h-12 shrink-0 items-center gap-2.5 border-b border-cocoa-0/50 px-3 sm:px-4">
        <button type="button" onClick={() => useUI.setState({ navOpen: true })} className="press -ml-1 rounded-md p-1.5 text-oat/60 md:hidden" aria-label="Abrir menu">
          <Coins className="size-5" />
        </button>
        <Coins className="hidden size-5 text-ember-2 md:block" />
        <h1 className="font-semibold">Palpitão</h1>
        {data && (
          <button type="button" onClick={() => setForm("one")} className="btn-ember ml-auto inline-flex h-8 items-center gap-1.5 px-3 text-[13px]">
            <Plus className="size-4" /> Abrir palpite
          </button>
        )}
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-[1060px] px-4 pb-16 pt-8 sm:px-8">
          <div className="flex flex-wrap items-end justify-between gap-6">
            <div className="max-w-[520px]">
              <h2 className="font-display text-[clamp(34px,5vw,52px)] leading-[0.95]">Quem acerta?</h2>
              <p className="mt-3 text-[15px] leading-relaxed text-oat/55">
                Alguém pergunta, a turma põe fichas na resposta e quem acertou divide o bolo. É tudo de brincadeira: ficha não vale dinheiro, não se compra e não passa para outra pessoa.
              </p>
            </div>
            {data && (
              <div className="flex items-center gap-3 rounded-[16px] bg-cocoa-2 px-4 py-3">
                <Chip className="size-10" />
                <div>
                  <p className="font-display text-[26px] font-semibold leading-none tabular-nums">{num(data.fichas)}</p>
                  <p className="mt-1 text-[12.5px] text-oat/50">suas fichas aqui</p>
                </div>
                {data.help && (
                  <button
                    type="button"
                    onClick={() =>
                      void api(`/servers/${server.id}/palpitao/ajuda`, { method: "POST" })
                        .then(() => {
                          toast("A casa completou até 200 fichas. Amanhã tem mais, se precisar.");
                          load();
                        })
                        .catch((e) => toast(errorText(e)))
                    }
                    className="btn-quiet ml-2 inline-flex h-9 items-center gap-1.5 px-3 text-[13px]"
                  >
                    <HandCoins className="size-4" /> Pedir ajuda
                  </button>
                )}
              </div>
            )}
          </div>

          {missing && <p className="mt-12 text-[14.5px] text-oat/50">O Palpitão chega assim que o servidor do app for atualizado.</p>}
          {!data && !missing && <p className="mt-12 text-[14px] text-oat/40">Abrindo a mesa…</p>}

          {data && season && !form && !items.some((p) => p.pack === season.pack) && (
            <button type="button" onClick={() => setForm("awards")} className="press mt-8 flex w-full items-center gap-4 rounded-[18px] bg-honey/[0.12] p-4 text-left hover:bg-honey/[0.17]">
              <Trophy className="size-8 shrink-0 text-honey" />
              <span className="min-w-0 flex-1">
                <span className="block font-display text-[19px] font-semibold">Palpites da turma na Noite da premiação</span>
                <span className="block text-[13.5px] text-oat/60">As categorias já vêm prontas. É só escrever os indicados.</span>
              </span>
              <span className="btn-ember px-3.5 py-2 text-[13.5px]">Montar</span>
            </button>
          )}
          {form && data && <NewForm key={form} server={server} awards={form === "awards" ? season : null} onDone={() => setForm(null)} />}

          {data && (
            <div className="mt-10 grid gap-8 lg:grid-cols-[minmax(0,1fr)_280px]">
              <div className="min-w-0 space-y-8">
                {!items.length && !form && (
                  <div className="border-l-2 border-ember/50 pl-5">
                    <p className="font-display text-[22px]">Nenhum palpite aberto.</p>
                    <p className="mt-1 max-w-[440px] text-[14.5px] text-oat/50">Quem dorme primeiro na call? Quem ganha o clássico? Abra o primeiro.</p>
                  </div>
                )}
                {open.length > 0 && <Group title="Valendo">{open.map(card)}</Group>}
                {waiting.length > 0 && <Group title="Esperando o resultado">{waiting.map(card)}</Group>}
                {past.length > 0 && <Group title="Já saiu">{past.map(card)}</Group>}
              </div>
              {data.ranking.length > 0 && (
                <aside className="space-y-8">
                  <section>
                    <h3 className="font-display text-[20px]">Mais fichas</h3>
                    <ol className="mt-3 space-y-1">
                      {data.ranking.slice(0, 10).map((r, i) => (
                        <Line key={r.user_id} i={i} user={users[r.user_id]} name={nameOf(r.user_id)} me={r.user_id === meId} hint={r.total ? `acertou ${r.hits} de ${r.total}` : undefined}>
                          <Fichas n={r.fichas} />
                        </Line>
                      ))}
                    </ol>
                  </section>
                  {packs.map((k) => (
                    <section key={k}>
                      <h3 className="font-display text-[20px]">{packName(k)}</h3>
                      <ol className="mt-3 space-y-1">
                        {data.packs
                          .filter((r) => r.pack === k)
                          .slice(0, 10)
                          .map((r, i) => (
                            <Line key={r.user_id} i={i} user={users[r.user_id]} name={nameOf(r.user_id)} me={r.user_id === meId}>
                              {r.hits} de {r.total}
                            </Line>
                          ))}
                      </ol>
                    </section>
                  ))}
                </aside>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="mb-3 text-[13px] font-semibold text-oat/50">{title}</h3>
      <div className="space-y-3">{children}</div>
    </section>
  );
}

function Line({ i, user, name, me, hint, children }: { i: number; user?: User; name: string; me: boolean; hint?: string; children: React.ReactNode }) {
  return (
    <li className={`flex items-center gap-2.5 rounded-[10px] px-2 py-1.5 text-[14px] ${me ? "bg-oat/[0.07]" : ""}`}>
      <span className="grid w-5 place-items-center text-[13px] font-bold tabular-nums text-oat/45">{i === 0 ? <Crown className="size-4 text-honey" /> : i + 1}</span>
      {user && <Avatar name={user.display_name} avatar={user.avatar} accent={user.accent} size={26} />}
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{name}</span>
        {hint && <span className="block text-[11.5px] text-oat/45">{hint}</span>}
      </span>
      <span className="shrink-0 text-[13px] font-semibold text-oat/75">{children}</span>
    </li>
  );
}

function PalpiteCard({ p, data, now, canSettle, serverId, users, nameOf }: { p: Palpite; data: Palpitao; now: number; canSettle: boolean; serverId: string; users: Record<string, User>; nameOf: (id: string | null) => string }) {
  const [pick, setPick] = useState<number | null>(null);
  const have = data.fichas + (p.me?.fichas ?? 0);
  const cap = Math.min(data.max, have);
  const [amount, setAmount] = useState(() => Math.min(p.me?.fichas ?? 100, Math.max(data.min, cap)));
  const [settling, setSettling] = useState(false);
  const [busy, setBusy] = useState(false);
  const pot = p.options.reduce((n, o) => n + o.fichas, 0);
  const isOpen = p.status === "open";
  const value = Math.max(data.min, Math.min(amount, cap));

  const run = async (job: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await job();
      setPick(null);
      setSettling(false);
      changed(serverId);
    } catch (e) {
      toast(errorText(e));
    }
    setBusy(false);
  };
  const settle = async (winner: number | null) => {
    const ok = await ask(
      winner === null
        ? { title: "Cancelar este palpite?", text: "As fichas voltam para quem palpitou.", ok: "Cancelar palpite", danger: true }
        : { title: `Deu “${p.options[winner].text}”?`, text: "As fichas são divididas na hora e não dá para voltar atrás.", ok: "Confirmar resultado" },
    );
    if (ok) await run(() => api(`/palpites/${p.id}/resultado`, { json: { winner } }));
  };

  return (
    <article className={`rounded-[18px] bg-cocoa-2 p-4 ${p.status === "void" ? "opacity-60" : ""}`}>
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h4 className="text-[17px] font-semibold leading-snug [overflow-wrap:anywhere]">{p.question}</h4>
          <p className="mt-0.5 text-[12.5px] text-oat/50">
            {nameOf(p.author_id)} perguntou · {p.status === "open" ? closesIn(p.closes_at, now) : p.status === "closed" ? "fechado, esperando o resultado" : p.status === "void" ? "cancelado, as fichas voltaram" : `resultado dado por ${nameOf(p.settled_by)}`}
          </p>
        </div>
        {pot > 0 && (
          <span className="shrink-0 text-right">
            <Fichas n={pot} className="text-[15px] font-semibold" />
            <span className="block text-[11.5px] text-oat/45">no bolo</span>
          </span>
        )}
      </div>
      <div className="mt-3 space-y-1.5" role={isOpen ? "radiogroup" : undefined} aria-label={p.question}>
        {p.options.map((o, i) => {
          const share = pot ? o.fichas / pot : 0;
          const mine = p.me?.option === i;
          const won = p.status === "done" && p.winner === i;
          const Tag = isOpen || settling ? "button" : "div";
          return (
            <Tag
              key={i}
              {...(isOpen || settling ? { type: "button" as const, disabled: busy, onClick: () => (settling ? void settle(i) : setPick(i)) } : {})}
              {...(isOpen ? { role: "radio", "aria-checked": pick === i || (pick === null && mine) } : {})}
              className={`relative flex w-full items-center gap-3 overflow-hidden rounded-[12px] px-3 py-2.5 text-left text-[14.5px] ${won ? "bg-moss/20" : "bg-cocoa-0"} ${isOpen || settling ? "press hover:bg-cocoa-4" : ""} ${pick === i ? "shadow-[inset_0_0_0_2px_var(--color-ember)]" : ""}`}
            >
              <span aria-hidden className={`absolute inset-y-0 left-0 transition-[width] duration-500 ${won ? "bg-moss/25" : mine ? "bg-ember/25" : "bg-oat/[0.13]"}`} style={{ width: `${share * 100}%` }} />
              <span className="relative min-w-0 flex-1 truncate font-medium" title={o.text}>
                {won && <Check className="mr-1 inline size-4 text-moss" aria-label="Resposta certa:" />}
                {o.text}
              </span>
              {o.people.length > 0 && (
                <span className="relative hidden -space-x-1.5 sm:flex">
                  {o.people.slice(0, 5).map((id) => {
                    const u = users[id];
                    return u ? (
                      <span key={id} title={nameOf(id)} className="rounded-full ring-2 ring-cocoa-0">
                        <Avatar name={u.display_name} avatar={u.avatar} accent={u.accent} size={20} />
                      </span>
                    ) : null;
                  })}
                </span>
              )}
              {mine && <span className="relative shrink-0 rounded-full bg-ember px-2 py-0.5 text-[11.5px] font-semibold text-white">você: {num(p.me!.fichas)}</span>}
              <span className="relative w-[42px] shrink-0 text-right text-[13px] tabular-nums text-oat/55">{Math.round(share * 100)}%</span>
            </Tag>
          );
        })}
      </div>

      {isOpen && pick !== null && (
        <div className="mt-3 rounded-[12px] bg-cocoa-0/60 p-3">
          {cap < data.min ? (
            <p className="text-[13.5px] text-oat/60">Você está sem fichas para este. Peça a ajuda da casa lá em cima.</p>
          ) : (
            <>
              <div className="flex items-center gap-3">
                <Barra min={data.min} max={Math.max(data.min + 1, cap)} step={10} value={value} onChange={(e) => setAmount(Number(e.target.value))} aria-label="Quantas fichas" aria-valuetext={`${value} fichas`} className="min-w-0 flex-1" />
                <Fichas n={value} className="w-[74px] justify-end text-[15px] font-semibold" />
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <p className="min-w-0 flex-1 text-[13px] text-oat/55">
                  Se der “{p.options[pick].text}” agora, voltam <strong className="text-oat">{num(wouldReturn(p, pick, value))}</strong>.
                </p>
                <button type="button" onClick={() => setPick(null)} className="press rounded-[10px] px-3 py-2 text-[13.5px] font-semibold text-oat/60 hover:bg-cocoa-4">
                  Deixa
                </button>
                <button type="button" disabled={busy} onClick={() => void run(() => api(`/palpites/${p.id}/aposta`, { method: "PUT", json: { option: pick, fichas: value } }))} className="btn-ember px-4 py-2 text-[13.5px]">
                  {p.me ? "Trocar palpite" : "Palpitar"}
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {p.status === "done" && p.me && (
        <p className={`mt-3 text-[13.5px] font-semibold ${p.me.back > p.me.fichas ? "text-moss" : "text-oat/55"}`}>
          {p.me.back > p.me.fichas ? `Você acertou e ganhou ${num(p.me.back - p.me.fichas)} fichas.` : p.me.back === p.me.fichas ? "Ninguém acertou: suas fichas voltaram." : `Não foi dessa vez: ${num(p.me.fichas)} fichas a menos.`}
        </p>
      )}
      {canSettle && (isOpen || p.status === "closed") && pick === null && (
        <div className="mt-3 flex flex-wrap items-center gap-2 text-[13px]">
          {p.status === "closed" &&
            (settling ? (
              <p className="font-semibold text-honey">Clique na resposta certa.</p>
            ) : (
              <button type="button" onClick={() => setSettling(true)} className="btn-ember px-3.5 py-2 text-[13.5px]">
                Dar o resultado
              </button>
            ))}
          <button type="button" disabled={busy} onClick={() => (settling ? setSettling(false) : void settle(null))} className="press ml-auto rounded-[8px] px-2.5 py-1.5 font-semibold text-oat/45 hover:bg-cocoa-4 hover:text-oat">
            {settling ? "Voltar" : "Cancelar palpite"}
          </button>
        </div>
      )}
    </article>
  );
}

function NewForm({ server, awards, onDone }: { server: Server; awards: { pack: string; night: string; year: number } | null; onDone: () => void }) {
  const texts = server.channels.filter((c) => c.type === "text");
  const [question, setQuestion] = useState("");
  const [options, setOptions] = useState(["", ""]);
  const [cats, setCats] = useState<Record<string, string>>({});
  const [when, setWhen] = useState(() => (awards ? `${awards.night}T20:00` : localInput(new Date(Date.now() + 2 * 3_600_000))));
  const [tell, setTell] = useState(texts[0]?.id ?? "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const at = new Date(when);
    if (Number.isNaN(at.getTime())) return setError("Escolha o dia e a hora em que fecha.");
    const items = awards
      ? AWARDS.filter((c) => cats[c]?.trim()).map((c) => ({ question: c, options: cats[c].split("\n") }))
      : [{ question, options }];
    if (!items.length) return setError("Escreva os indicados de pelo menos uma categoria.");
    setBusy(true);
    try {
      await api(`/servers/${server.id}/palpitao`, { json: { items, closes_at: at.toISOString(), pack: awards?.pack ?? "" } });
      changed(server.id);
      // o aviso é uma mensagem da própria pessoa: valem as regras do canal
      if (tell)
        await api(`/channels/${tell}/messages`, {
          json: { content: awards ? `Abri os palpites da **Noite da premiação**: ${items.length} ${items.length === 1 ? "categoria" : "categorias"}. Está no Palpitão, na lateral.` : `Abri um palpite: **${question.trim()}** Está no Palpitão, na lateral.` },
        }).catch((err) => toast(`O palpite abriu, mas o aviso não saiu: ${errorText(err)}`));
      onDone();
    } catch (err) {
      setError(errorText(err));
    }
    setBusy(false);
  }

  return (
    <form onSubmit={(e) => void save(e)} className="mt-8 rounded-[18px] bg-cocoa-2 p-5">
      <div className="flex items-center gap-2">
        <h3 className="flex-1 font-display text-[22px]">{awards ? `Noite da premiação ${awards.year}` : "Abrir um palpite"}</h3>
        <button type="button" onClick={onDone} className="rounded-md p-1.5 text-oat/50 hover:text-oat" aria-label="Fechar">
          <X className="size-4" />
        </button>
      </div>
      {awards ? (
        <>
          <p className="mt-1 text-[13.5px] text-oat/55">Um indicado por linha. Categoria em branco fica de fora.</p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {AWARDS.map((c) => (
              <label key={c} className="block text-[13px] font-semibold text-oat/70">
                {c}
                <textarea className="field mt-1 min-h-[92px] resize-y text-[14px] font-normal" value={cats[c] ?? ""} onChange={(e) => setCats({ ...cats, [c]: e.target.value })} maxLength={620} />
              </label>
            ))}
          </div>
        </>
      ) : (
        <>
          <label className="mt-4 block text-[13px] font-semibold text-oat/70">
            Pergunta
            <input className="field mt-1 font-normal" value={question} maxLength={140} placeholder="Quem dorme primeiro na call hoje?" onChange={(e) => setQuestion(e.target.value)} autoFocus />
          </label>
          <p className="mb-1 mt-4 text-[13px] font-semibold text-oat/70">Respostas</p>
          <div className="grid gap-2 sm:grid-cols-2">
            {options.map((o, i) => (
              <input key={i} className="field h-10 py-0 text-[14px]" value={o} maxLength={60} placeholder={`Resposta ${i + 1}`} aria-label={`Resposta ${i + 1}`} onChange={(e) => setOptions(options.map((x, j) => (j === i ? e.target.value : x)))} />
            ))}
            {options.length < 10 && (
              <button type="button" onClick={() => setOptions([...options, ""])} className="press flex h-10 items-center gap-1.5 rounded-[12px] px-3 text-[13.5px] font-semibold text-oat/55 hover:bg-cocoa-4">
                <Plus className="size-4" /> Mais uma
              </button>
            )}
          </div>
        </>
      )}
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <div className="text-[13px] font-semibold text-oat/70">
          Fecha em
          <Quando type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} required aria-label="Quando os palpites fecham" className="field mt-1 font-normal" />
        </div>
        <div className="text-[13px] font-semibold text-oat/70">
          Avisar no chat
          <Lista className="field mt-1 font-normal" value={tell} onChange={(e) => setTell(e.target.value)} aria-label="Avisar em qual canal">
            <option value="">Não avisar</option>
            {texts.map((c) => (
              <option key={c.id} value={c.id}>
                #{c.name}
              </option>
            ))}
          </Lista>
        </div>
      </div>
      <FormError>{error}</FormError>
      <div className="mt-4 flex justify-end gap-2">
        <button type="submit" disabled={busy} className="btn-ember px-5 py-2.5 text-[14px]">
          {busy ? "Abrindo…" : awards ? "Abrir os palpites" : "Abrir palpite"}
        </button>
      </div>
    </form>
  );
}

/** Saiu o resultado de um palpite seu: avisa onde você estiver no app. */
export function PalpiteAlert() {
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<{ question: string; put: number; back: number; void: boolean }>).detail;
      toast(
        d.void ? `“${d.question}” foi cancelado. Suas ${num(d.put)} fichas voltaram.` : d.back > d.put ? `Acertou “${d.question}”! Mais ${num(d.back - d.put)} fichas.` : d.back === d.put ? `Ninguém acertou “${d.question}”. Suas fichas voltaram.` : `Saiu o resultado de “${d.question}”. Não foi dessa vez.`,
      );
    };
    window.addEventListener("cdg:palpite-result", on);
    return () => window.removeEventListener("cdg:palpite-result", on);
  }, []);
  return null;
}
