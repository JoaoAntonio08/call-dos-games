"use client";

/* ------------------------------------------------------------------ */
/* Guia do servidor: "Canais e cargos" (perguntas que dão cargos) e     */
/* "Conferir canais" (esconder categorias só para si). O dono monta em  */
/* Configurações do servidor > Guia do servidor.                        */
/* ------------------------------------------------------------------ */

import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Check, Compass, Eye, EyeOff, Plus, Sparkles, Trash2, X } from "lucide-react";
import { api, errorText } from "@/lib/api";
import { useStore } from "@/lib/store";
import { ask, closeModal, openModal, toast, useUI } from "@/lib/ui";
import { loadGuideMine, SAFE_PERMS, setGuideMine, useGuideMine } from "@/lib/guia";
import type { Guide, GuideMine, GuideQuestion, Role, Server } from "@/lib/types";
import { CloseButton, FormError, Modal, Section, ServerIcon, Toggle } from "./bits";
import { Mascote } from "./mascote";
import { Lista } from "@/components/app/lista";

const EMPTY: GuideMine = { picks: [], hidden_categories: [], done: false };

/** Minhas respostas neste servidor (carrega uma vez). */
export function useMine(serverId: string) {
  const mine = useGuideMine((s) => s.by[serverId]);
  useEffect(() => {
    void loadGuideMine(serverId).catch(() => {});
  }, [serverId]);
  return mine;
}

function rolesById(server: Server) {
  return new Map((server.roles ?? []).map((r) => [r.id, r]));
}

/* ---------------- uma pergunta, com as respostas em pílulas ---------------- */

function QuestionPicker({ q, picks, onChange, roles }: { q: GuideQuestion; picks: Set<string>; onChange: (next: Set<string>) => void; roles: Map<string, Role> }) {
  return (
    <fieldset>
      <legend className="text-[15.5px] font-semibold">
        {q.title}
        {q.required && <span className="ml-1.5 text-[12px] font-semibold text-ember-2">obrigatória</span>}
      </legend>
      <p className="mt-0.5 text-[12.5px] text-oat/45">{q.multi ? "Pode marcar mais de uma." : "Escolha uma."}</p>
      <div className="mt-2.5 flex flex-wrap gap-2">
        {q.options.map((o) => {
          const on = picks.has(o.id);
          const color = o.role_ids.map((id) => roles.get(id)?.color).find(Boolean);
          return (
            <button
              key={o.id}
              type="button"
              aria-pressed={on}
              onClick={() => {
                const next = new Set(picks);
                if (on) next.delete(o.id);
                else {
                  if (!q.multi) for (const other of q.options) next.delete(other.id);
                  next.add(o.id);
                }
                onChange(next);
              }}
              className={`press flex h-10 items-center gap-2 rounded-full border px-3.5 text-[14px] transition ${
                on ? "border-ember bg-ember/15 font-semibold text-oat" : "border-oat/10 bg-cocoa-0/60 text-oat/80 hover:border-oat/25"
              }`}
            >
              {o.emoji && <span aria-hidden>{o.emoji}</span>}
              {o.label}
              {color && <span className="size-2 rounded-full" style={{ background: color }} aria-hidden />}
              {on && <Check className="size-3.5 text-ember-2" aria-hidden />}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

/* ---------------- conferir canais: esconder categorias só para si ---------------- */

function CategoryChecklist({ server, hidden, onChange }: { server: Server; hidden: Set<string>; onChange: (next: Set<string>) => void }) {
  const cats = [...(server.categories ?? [])].sort((a, b) => a.position - b.position);
  if (!cats.length) return <p className="text-[13.5px] text-oat/50">Este servidor ainda não separou os canais em categorias.</p>;
  return (
    <ul className="divide-y divide-oat/[0.06] overflow-hidden rounded-[14px] bg-cocoa-0/60">
      {cats.map((c) => {
        const count = server.channels.filter((ch) => ch.category_id === c.id).length;
        const shown = !hidden.has(c.id);
        return (
          <li key={c.id} className="flex items-center gap-3 px-4 py-3">
            {shown ? <Eye className="size-4 shrink-0 text-oat/50" aria-hidden /> : <EyeOff className="size-4 shrink-0 text-oat/30" aria-hidden />}
            <span className={`min-w-0 flex-1 ${shown ? "" : "text-oat/45"}`}>
              <span className="block truncate text-[14.5px] font-medium">{c.name}</span>
              <span className="text-[12.5px] text-oat/40">{count === 1 ? "1 canal" : `${count} canais`}</span>
            </span>
            <Toggle
              checked={shown}
              onChange={(v) => {
                const next = new Set(hidden);
                if (v) next.delete(c.id);
                else next.add(c.id);
                onChange(next);
              }}
              label={`Mostrar ${c.name}`}
            />
          </li>
        );
      })}
    </ul>
  );
}

async function saveHidden(serverId: string, hidden: Set<string>) {
  try {
    setGuideMine(serverId, await api<GuideMine>(`/servers/${serverId}/guia/canais`, { method: "PUT", json: { hidden_categories: [...hidden] } }));
  } catch (e) {
    toast(errorText(e));
  }
}

async function saveAnswers(serverId: string, picks: Set<string>) {
  const mine = await api<GuideMine>(`/servers/${serverId}/guia/respostas`, { json: { picks: [...picks] } });
  setGuideMine(serverId, mine);
  return mine;
}

/* ---------------- página "Guia do servidor" ---------------- */

export function GuideView({ server }: { server: Server }) {
  const me = useStore((s) => s.me);
  const admin = server.members.find((m) => m.user.id === me?.id)?.role !== "member";
  const mine = useMine(server.id) ?? EMPTY;
  const guide = server.guide ?? { enabled: false, intro: "", questions: [] };
  const roles = rolesById(server);
  // rascunho das respostas: vale enquanto o que veio do servidor não mudar
  const [draft, setDraft] = useState<{ from: string; picks: Set<string> } | null>(null);
  const key = mine.picks.join(",");
  const picks = draft && draft.from === key ? draft.picks : new Set(mine.picks);
  const dirty = draft?.from === key && [...picks].sort().join(",") !== [...mine.picks].sort().join(",");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const visible = guide.enabled || admin;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex h-12 shrink-0 items-center gap-2.5 border-b border-cocoa-0/50 px-3 sm:px-4">
        <button type="button" onClick={() => useUI.setState({ navOpen: true })} className="press -ml-1 rounded-md p-1.5 text-oat/60 md:hidden" aria-label="Abrir menu">
          <Compass className="size-5" />
        </button>
        <Compass className="hidden size-5 text-ember-2 md:block" />
        <h1 className="font-semibold">Guia do servidor</h1>
        {admin && (
          <button type="button" onClick={() => openModal({ kind: "server-settings", serverId: server.id, tab: "guia" })} className="btn-quiet ml-auto h-8 px-3 text-[13px]">
            Editar guia
          </button>
        )}
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-[760px] px-4 pb-16 pt-8 sm:px-8">
          <div className="flex items-center gap-4">
            <ServerIcon name={server.name} icon={server.icon} accent={server.accent} size={64} />
            <div className="min-w-0">
              <p className="label text-ember-2">Boas-vindas</p>
              <h2 className="mt-1 truncate font-display text-[clamp(28px,4vw,40px)] leading-none">{server.name}</h2>
            </div>
          </div>
          {guide.intro && <p className="mt-4 whitespace-pre-wrap text-[15px] leading-relaxed text-oat/70">{guide.intro}</p>}
          {admin && !guide.enabled && (
            <p className="mt-4 rounded-[12px] bg-ember/10 px-4 py-3 text-[13.5px] text-oat/75">
              O guia está escondido: só quem administra vê esta página. Ligue em <b>Editar guia</b> quando estiver pronto.
            </p>
          )}

          {visible && guide.questions.length > 0 && (
            <section className="mt-8">
              <h3 className="font-display text-[22px]">Canais e cargos</h3>
              <p className="mt-1 text-[13.5px] text-oat/55">Suas respostas viram cargos ao lado do seu nome. Dá para mudar quando quiser.</p>
              <div className="mt-4 space-y-6 rounded-[18px] bg-cocoa-2 p-5">
                {guide.questions.map((q) => (
                  <QuestionPicker key={q.id} q={q} picks={picks} roles={roles} onChange={(next) => setDraft({ from: key, picks: next })} />
                ))}
                <FormError>{error}</FormError>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    disabled={busy || (!dirty && mine.done)}
                    onClick={async () => {
                      setBusy(true);
                      setError("");
                      try {
                        await saveAnswers(server.id, picks);
                        setDraft(null);
                        toast("Respostas salvas.");
                      } catch (e) {
                        setError(errorText(e));
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className="btn-ember h-10 px-5 text-[14px]"
                  >
                    {busy ? "Salvando…" : "Salvar respostas"}
                  </button>
                  {mine.done && !dirty && <span className="flex items-center gap-1 text-[13px] text-moss"><Check className="size-4" /> Respondido</span>}
                </div>
              </div>
            </section>
          )}

          {visible && server.birthdays_on !== false && <BirthdaySection server={server} />}

          {visible && (
            <section className="mt-8">
              <h3 className="font-display text-[22px]">Conferir canais</h3>
              <p className="mt-1 mb-4 text-[13.5px] text-oat/55">Esconda as categorias que não te interessam. Some só para você; dá para trazer de volta aqui.</p>
              <CategoryChecklist server={server} hidden={new Set(mine.hidden_categories)} onChange={(next) => void saveHidden(server.id, next)} />
            </section>
          )}

          {!visible && <p className="mt-8 text-[14px] text-oat/50">Este servidor ainda não tem guia.</p>}
        </div>
      </div>
    </div>
  );
}

/* ---------------- boas-vindas: o guia em passos, para quem acabou de entrar ---------------- */

const SEEN = "cdg:guia-visto";

/** Abre o guia sozinho na primeira visita de quem ainda não respondeu (uma vez por sessão). */
export function GuideAuto({ server }: { server: Server }) {
  const mine = useMine(server.id);
  const guide = server.guide;
  const busy = useUI((s) => !!s.modal);
  useEffect(() => {
    if (!mine || mine.done || busy || !guide?.enabled || !guide.questions.length) return;
    const seen = new Set<string>(JSON.parse(sessionStorage.getItem(SEEN) || "[]"));
    if (seen.has(server.id)) return;
    seen.add(server.id);
    sessionStorage.setItem(SEEN, JSON.stringify([...seen]));
    openModal({ kind: "guide", serverId: server.id });
  }, [mine, guide, server.id, busy]);
  return null;
}

export function GuideModal({ server }: { server: Server }) {
  const mine = useGuideMine((s) => s.by[server.id]) ?? EMPTY;
  const guide: Guide = server.guide ?? { enabled: false, intro: "", questions: [] };
  const roles = rolesById(server);
  const hasCats = (server.categories ?? []).length > 0;
  // passo 0: oi; 1..n: perguntas; depois o aniversário (se o servidor usa) e conferir canais
  const askBday = server.birthdays_on !== false;
  const bdayStep = askBday ? guide.questions.length + 1 : -1;
  const catsStep = hasCats ? guide.questions.length + (askBday ? 1 : 0) + 1 : -1;
  const last = guide.questions.length + (askBday ? 1 : 0) + (hasCats ? 1 : 0);
  const [bday, setBday] = useState<{ day: number; month: number; share: boolean; loaded: boolean; had: boolean }>({ day: 0, month: 0, share: true, loaded: false, had: false });
  useEffect(() => {
    if (!askBday) return;
    let alive = true;
    api<{ birthday: string; share: boolean }>(`/servers/${server.id}/aniversario`)
      .then((r) => {
        if (!alive) return;
        const [m, d] = r.birthday ? r.birthday.split("-").map(Number) : [0, 0];
        setBday({ day: d, month: m, share: r.birthday ? r.share : true, loaded: true, had: !!r.birthday });
      })
      .catch(() => alive && setBday((b) => ({ ...b, loaded: true })));
    return () => {
      alive = false;
    };
  }, [askBday, server.id]);
  const [step, setStep] = useState(0);
  const [picks, setPicks] = useState(() => new Set(mine.picks));
  const [hidden, setHidden] = useState(() => new Set(mine.hidden_categories));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const q = step >= 1 && step <= guide.questions.length ? guide.questions[step - 1] : null;
  const blocked = !!q?.required && !q.options.some((o) => picks.has(o.id));

  async function finish() {
    setBusy(true);
    setError("");
    try {
      await saveAnswers(server.id, picks);
      if (hasCats) await saveHidden(server.id, hidden);
      // aniversário: só manda se a pessoa preencheu (ou se já tinha e mudou algo)
      if (askBday && bday.loaded && ((bday.day && bday.month) || bday.had)) {
        await api(`/servers/${server.id}/aniversario`, { method: "PUT", json: { day: bday.day, month: bday.month, share: bday.share } });
      }
      closeModal();
      toast("Tudo certo! Seus cargos já estão aí.");
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={closeModal} label="Guia do servidor" className="w-[min(520px,100%)]">
      <div className="p-6">
        <div className="flex items-center gap-3">
          <ServerIcon name={server.name} icon={server.icon} accent={server.accent} size={36} />
          <p className="min-w-0 flex-1 truncate text-[13.5px] font-semibold text-oat/60">{server.name}</p>
          <CloseButton onClick={closeModal} />
        </div>
        {/* andamento */}
        <div className="mt-4 flex gap-1" aria-hidden>
          {Array.from({ length: last + 1 }, (_, i) => (
            <span key={i} className={`h-1 flex-1 rounded-full ${i <= step ? "bg-ember" : "bg-oat/10"}`} />
          ))}
        </div>

        <div className="mt-5 min-h-[180px]">
          {step === 0 && (
            <>
              <div className="flex justify-center empty:hidden">
                <Mascote server={server} size={200} always />
              </div>
              <h2 className="font-display text-[28px] leading-tight">Boas-vindas a {server.name}</h2>
              <p className="mt-2 whitespace-pre-wrap text-[14.5px] leading-relaxed text-oat/70">{guide.intro || "Responda umas perguntas rápidas para escolher seus cargos."}</p>
              <p className="mt-4 flex items-center gap-2 text-[13px] text-oat/45">
                <Sparkles className="size-4 text-ember-2" /> {guide.questions.length} {guide.questions.length === 1 ? "pergunta" : "perguntas"}, menos de um minuto.
              </p>
            </>
          )}
          {q && <QuestionPicker q={q} picks={picks} roles={roles} onChange={setPicks} />}
          {step === bdayStep && <BirthdayStep value={bday} onChange={(p) => setBday((b) => ({ ...b, ...p }))} serverName={server.name} />}
          {step === catsStep && (
            <>
              <h2 className="text-[15.5px] font-semibold">Conferir canais</h2>
              <p className="mb-3 mt-0.5 text-[12.5px] text-oat/45">Desligue o que não te interessa. Some só para você.</p>
              <CategoryChecklist server={server} hidden={hidden} onChange={setHidden} />
            </>
          )}
        </div>
        <FormError>{error}</FormError>
        <div className="mt-5 flex items-center gap-2">
          {step > 0 && (
            <button type="button" onClick={() => setStep(step - 1)} className="btn-quiet h-10 px-4 text-[14px]">
              Voltar
            </button>
          )}
          {step === 0 && (
            <button type="button" onClick={closeModal} className="link-u text-[13.5px] text-oat/50">
              Agora não
            </button>
          )}
          <span className="flex-1" />
          {q && !q.required && !blocked && !q.options.some((o) => picks.has(o.id)) && step < last && (
            <button type="button" onClick={() => setStep(step + 1)} className="link-u mr-2 text-[13.5px] text-oat/50">
              Pular
            </button>
          )}
          {step < last ? (
            <button type="button" disabled={blocked} onClick={() => setStep(step + 1)} className="btn-ember h-10 px-5 text-[14px]">
              {step === 0 ? "Começar" : "Próxima"}
            </button>
          ) : (
            <button type="button" disabled={busy || blocked} onClick={() => void finish()} className="btn-ember h-10 px-5 text-[14px]">
              {busy ? "Salvando…" : "Concluir"}
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}

/** Na página do guia: o aniversário fica para mudar quando quiser (quem já fez o guia não vê a janela de novo). */
function BirthdaySection({ server }: { server: Server }) {
  const [v, setV] = useState<{ day: number; month: number; share: boolean } | null>(null);
  const [saved, setSaved] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let alive = true;
    api<{ birthday: string; share: boolean }>(`/servers/${server.id}/aniversario`)
      .then((r) => {
        if (!alive) return;
        const [m, d] = r.birthday ? r.birthday.split("-").map(Number) : [0, 0];
        const next = { day: d, month: m, share: r.birthday ? r.share : true };
        setV(next);
        setSaved(JSON.stringify(next));
      })
      .catch(() => alive && setV({ day: 0, month: 0, share: true }));
    return () => {
      alive = false;
    };
  }, [server.id]);
  if (!v) return null;
  const incomplete = (v.day > 0) !== (v.month > 0);
  return (
    <section className="mt-8">
      <div className="rounded-[18px] bg-cocoa-2 p-5">
        <BirthdayStep value={v} onChange={(p) => setV({ ...v, ...p })} serverName={server.name} />
        <FormError>{error}</FormError>
        <button
          type="button"
          disabled={busy || incomplete || JSON.stringify(v) === saved}
          onClick={async () => {
            setBusy(true);
            setError("");
            try {
              // o que vale é o que o servidor guardou, não o que a tela pediu
              const r = await api<{ birthday: string; share: boolean }>(`/servers/${server.id}/aniversario`, { method: "PUT", json: v });
              const kept = r.birthday ? { ...v, share: r.share } : v;
              setV(kept);
              setSaved(JSON.stringify(kept));
              toast(v.day ? "Aniversário guardado." : "Aniversário tirado.");
            } catch (e) {
              setError(errorText(e));
            } finally {
              setBusy(false);
            }
          }}
          className="btn-ember mt-4 h-10 px-5 text-[14px]"
        >
          {busy ? "Salvando…" : "Salvar aniversário"}
        </button>
      </div>
    </section>
  );
}

const MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

/** Passo do aniversário no guia: opcional, só dia e mês, e a pessoa decide se a turma pode saber. */
function BirthdayStep({ value, onChange, serverName }: { value: { day: number; month: number; share: boolean }; onChange: (p: Partial<{ day: number; month: number; share: boolean }>) => void; serverName: string }) {
  const days = value.month ? new Date(2024, value.month, 0).getDate() : 31;
  return (
    <>
      <h2 className="text-[15.5px] font-semibold">🎂 Quando é o seu aniversário?</h2>
      <p className="mb-3 mt-0.5 text-[12.5px] text-oat/45">Opcional. Só o dia e o mês, sem o ano. No dia, a turma vê e o Call dos Games dá parabéns.</p>
      <div className="flex gap-2">
        <Lista value={value.day} onChange={(e) => onChange({ day: Number(e.target.value) })} className="field h-10 w-[88px]!" aria-label="Dia">
          <option value={0}>Dia</option>
          {Array.from({ length: days }, (_, i) => (
            <option key={i + 1} value={i + 1}>
              {i + 1}
            </option>
          ))}
        </Lista>
        <Lista value={value.month} onChange={(e) => onChange({ month: Number(e.target.value), day: Math.min(value.day, new Date(2024, Number(e.target.value), 0).getDate() || 31) })} className="field h-10 flex-1" aria-label="Mês">
          <option value={0}>Mês</option>
          {MONTHS.map((m, i) => (
            <option key={m} value={i + 1}>
              {m}
            </option>
          ))}
        </Lista>
        {(value.day > 0 || value.month > 0) && (
          <button type="button" onClick={() => onChange({ day: 0, month: 0 })} className="btn-quiet h-10 px-3 text-[13px]">
            Limpar
          </button>
        )}
      </div>
      <label className="mt-3 flex items-center justify-between gap-4 rounded-[10px] bg-cocoa-3 px-3 py-2.5">
        <span className="text-[13.5px]">
          Pode contar para a turma de <b>{serverName}</b>
          <span className="block text-[12px] text-oat/45">Sem isso, ninguém aqui fica sabendo. Dá para mudar depois refazendo o guia.</span>
        </span>
        <Toggle checked={value.share} onChange={(x) => onChange({ share: x })} label="Pode contar para a turma" />
      </label>
    </>
  );
}

/* ---------------- editor (Configurações do servidor > Guia do servidor) ---------------- */

const blankQuestion = (): GuideQuestion => ({ id: "", title: "", multi: false, required: false, options: [{ id: "", label: "", emoji: "", role_ids: [] }] });

export function GuideEditor({ server }: { server: Server }) {
  const saved: Guide = server.guide ?? { enabled: false, intro: "", questions: [] };
  const savedKey = JSON.stringify(saved);
  const [draft, setDraft] = useState<{ from: string; g: Guide } | null>(null);
  const g = draft && draft.from === savedKey ? draft.g : saved;
  const dirty = draft?.from === savedKey && JSON.stringify(draft.g) !== savedKey;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (next: Guide) => setDraft({ from: savedKey, g: next });
  const setQ = (i: number, q: GuideQuestion) => set({ ...g, questions: g.questions.map((x, j) => (j === i ? q : x)) });
  const roles = [...(server.roles ?? [])].sort((a, b) => a.position - b.position);
  const pickable = roles.filter((r) => r.perms.every((p) => SAFE_PERMS.has(p)));
  const byId = rolesById(server);

  async function save(next: Guide) {
    setBusy(true);
    setError("");
    try {
      await api(`/servers/${server.id}/guia`, { method: "PUT", json: next });
      setDraft(null);
      toast("Guia salvo.");
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  async function template() {
    if (saved.questions.length && !(await ask({ title: "Trocar pelo modelo pronto?", text: "As perguntas de agora saem. Os cargos que já existem com o mesmo nome são reaproveitados.", ok: "Usar modelo" }))) return;
    setBusy(true);
    setError("");
    try {
      await api(`/servers/${server.id}/guia/modelo`, { method: "POST" });
      setDraft(null);
      toast("Modelo pronto carregado. Revise e ligue o guia quando quiser.");
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <Section title="Guia do servidor" hint="Quem entra responde umas perguntas e ganha cargos (cor, avisos, região…). Também dá para esconder categorias só para si.">
        <label className="flex items-center justify-between gap-4 py-1">
          <span className="text-[14.5px] font-medium">Mostrar o guia para quem entrar</span>
          <Toggle checked={g.enabled} onChange={(v) => set({ ...g, enabled: v })} label="Mostrar o guia para quem entrar" />
        </label>
        <label className="mt-3 block">
          <span className="mb-1.5 block text-[13px] font-semibold text-oat/70">Mensagem de boas-vindas</span>
          <textarea className="field min-h-[80px] py-2" maxLength={400} value={g.intro} onChange={(e) => set({ ...g, intro: e.target.value })} placeholder="Que bom que você chegou! Conta um pouco de você." />
        </label>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button type="button" disabled={busy} onClick={() => void template()} className="btn-quiet flex h-9 items-center gap-2 px-3 text-[13.5px]">
            <Sparkles className="size-4" /> Usar modelo pronto
          </button>
          <span className="text-[12.5px] text-oat/45">Cor favorita, avisos, idade, região e rotina, com os cargos criados.</span>
        </div>
      </Section>

      <Section title="Perguntas" hint="Cada resposta pode dar até 5 cargos. Cargos com poder de moderação não aparecem aqui: ninguém se dá poder sozinho.">
        <div className="space-y-3">
          {g.questions.map((q, i) => (
            <div key={q.id || `nova-${i}`} className="rounded-[14px] bg-cocoa-0/60 p-4">
              <div className="flex items-center gap-2">
                <input className="field flex-1" value={q.title} maxLength={90} placeholder="Pergunta" aria-label={`Pergunta ${i + 1}`} onChange={(e) => setQ(i, { ...q, title: e.target.value })} />
                <button type="button" disabled={i === 0} onClick={() => set({ ...g, questions: swap(g.questions, i, i - 1) })} aria-label="Subir pergunta" className="press grid size-9 place-items-center rounded-md text-oat/50 hover:bg-cocoa-4 disabled:opacity-30">
                  <ArrowUp className="size-4" />
                </button>
                <button type="button" disabled={i === g.questions.length - 1} onClick={() => set({ ...g, questions: swap(g.questions, i, i + 1) })} aria-label="Descer pergunta" className="press grid size-9 place-items-center rounded-md text-oat/50 hover:bg-cocoa-4 disabled:opacity-30">
                  <ArrowDown className="size-4" />
                </button>
                <button type="button" onClick={() => set({ ...g, questions: g.questions.filter((_, j) => j !== i) })} aria-label="Apagar pergunta" className="press grid size-9 place-items-center rounded-md text-oat/50 hover:bg-[#ff6b6e]/15 hover:text-[#ff8f92]">
                  <Trash2 className="size-4" />
                </button>
              </div>
              <div className="mt-2 flex flex-wrap gap-4 text-[13px] text-oat/70">
                <label className="flex items-center gap-2">
                  <Toggle checked={q.multi} onChange={(v) => setQ(i, { ...q, multi: v })} label="Várias respostas" /> Várias respostas
                </label>
                <label className="flex items-center gap-2">
                  <Toggle checked={q.required} onChange={(v) => setQ(i, { ...q, required: v })} label="Obrigatória" /> Obrigatória
                </label>
              </div>
              <ul className="mt-3 space-y-3">
                {q.options.map((o, k) => {
                  const setO = (next: typeof o) => setQ(i, { ...q, options: q.options.map((x, j) => (j === k ? next : x)) });
                  return (
                    <li key={o.id || `op-${k}`} className="grid grid-cols-[52px_minmax(0,1fr)_32px] items-center gap-x-2 gap-y-1.5">
                      <input className="field w-full! px-0 text-center" value={o.emoji} maxLength={8} placeholder="🙂" aria-label="Emoji" onChange={(e) => setO({ ...o, emoji: e.target.value })} />
                      <input className="field w-full!" value={o.label} maxLength={40} placeholder="Resposta" aria-label="Resposta" onChange={(e) => setO({ ...o, label: e.target.value })} />
                      <button type="button" disabled={q.options.length === 1} onClick={() => setQ(i, { ...q, options: q.options.filter((_, j) => j !== k) })} aria-label="Apagar resposta" className="press grid size-8 place-items-center rounded-md text-oat/40 hover:bg-cocoa-4 disabled:opacity-30">
                        <X className="size-4" />
                      </button>
                      <div className="col-start-2 col-end-4 flex flex-wrap items-center gap-1">
                        {o.role_ids.map((rid) => {
                          const r = byId.get(rid);
                          return (
                            <span key={rid} className="flex h-7 items-center gap-1.5 rounded-full bg-cocoa-3 pl-2.5 pr-1 text-[12.5px]">
                              <span className="size-2 rounded-full" style={{ background: r?.color || "#99aab5" }} aria-hidden />
                              {r?.name ?? "cargo apagado"}
                              <button type="button" onClick={() => setO({ ...o, role_ids: o.role_ids.filter((x) => x !== rid) })} aria-label={`Tirar ${r?.name ?? "cargo"}`} className="grid size-5 place-items-center rounded-full hover:bg-cocoa-4">
                                <X className="size-3" />
                              </button>
                            </span>
                          );
                        })}
                        {o.role_ids.length < 5 && (
                          <Lista
                            className="h-7 rounded-full border border-dashed border-oat/20 bg-transparent px-2.5 text-[12.5px] text-oat/60 hover:border-oat/40"
                            value=""
                            aria-label="Dar cargo"
                            onChange={(e) => e.target.value && setO({ ...o, role_ids: [...o.role_ids, e.target.value] })}
                          >
                            <option value="">+ cargo</option>
                            {pickable.filter((r) => !o.role_ids.includes(r.id)).map((r) => (
                              <option key={r.id} value={r.id}>
                                {r.name}
                              </option>
                            ))}
                          </Lista>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
              {q.options.length < 12 && (
                <button type="button" onClick={() => setQ(i, { ...q, options: [...q.options, { id: "", label: "", emoji: "", role_ids: [] }] })} className="link-u mt-2 text-[13px] text-oat/60">
                  + Adicionar resposta
                </button>
              )}
            </div>
          ))}
        </div>
        {g.questions.length < 8 && (
          <button type="button" onClick={() => set({ ...g, questions: [...g.questions, blankQuestion()] })} className="btn-quiet mt-3 flex h-9 items-center gap-2 px-3 text-[13.5px]">
            <Plus className="size-4" /> Adicionar pergunta
          </button>
        )}
        {!pickable.length && <p className="mt-2 text-[12.5px] text-oat/45">Crie cargos em Cargos (ou use o modelo pronto) para dar nas respostas.</p>}
      </Section>

      <FormError>{error}</FormError>
      {(dirty || error) && (
        <div className="sticky bottom-0 mt-4 flex items-center gap-3 rounded-[14px] bg-cocoa-0 p-3 shadow-lg">
          <span className="flex-1 text-[13.5px] text-oat/70">Tem mudanças no guia.</span>
          <button type="button" onClick={() => setDraft(null)} className="link-u text-[13.5px] text-oat/60">
            Desfazer
          </button>
          <button type="button" disabled={busy} onClick={() => void save(g)} className="btn-ember h-9 px-4 text-[14px]">
            {busy ? "Salvando…" : "Salvar guia"}
          </button>
        </div>
      )}
    </div>
  );
}

function swap<T>(list: T[], a: number, b: number): T[] {
  const next = [...list];
  [next[a], next[b]] = [next[b], next[a]];
  return next;
}
