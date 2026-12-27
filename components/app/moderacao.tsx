"use client";

/*
 * Moderação do servidor, no molde das telas do Discord:
 * Segurança (nível de verificação), AutoMod, Registro de auditoria, Banimentos e a lista de Membros com castigo e banir.
 * Dono e admins ficam de fora do AutoMod e do nível de verificação (o servidor faz a conta).
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import { AtSign, Ban, Clock3, Link2, Loader2, MessageSquareWarning, Search, ShieldCheck, TextCursorInput, Timer } from "lucide-react";
import { api, errorText } from "@/lib/api";
import { useStore } from "@/lib/store";
import { ask, toast } from "@/lib/ui";
import type { Member, Server } from "@/lib/types";
import { Avatar, Section, Toggle } from "./bits";
import { MemberRoles } from "./cargos";
import { Lista } from "@/components/app/lista";

type Rule = { on: boolean; alert: boolean; timeout: boolean };
type AutoMod = {
  mentions: Rule & { limit: number };
  spam: Rule;
  words: Rule & { list: string[] };
  links: Rule & { allow: string[] };
  alert_channel: string | null;
  timeout_minutes: number;
};
type Moderation = { verification: string; levels: { id: string; label: string; hint: string }[]; automod: AutoMod; timeouts: number[] };

function Title({ children, sub }: { children: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div className="mb-6 pr-10">
      <h2 className="font-display text-[30px] leading-tight">{children}</h2>
      {sub && <p className="mt-1.5 text-[14px] leading-relaxed text-oat/55">{sub}</p>}
    </div>
  );
}

export const minutesLabel = (m: number) => (m < 60 ? `${m} min` : m < 1440 ? `${m / 60} h` : m < 10080 ? `${m / 1440} dia${m >= 2880 ? "s" : ""}` : "1 semana");

function useModeration(serverId: string) {
  const [data, setData] = useState<Moderation | null>(null);
  useEffect(() => {
    let live = true;
    api<Moderation>(`/servers/${serverId}/moderacao`)
      .then((d) => live && setData(d))
      .catch((e) => toast(errorText(e)));
    return () => {
      live = false;
    };
  }, [serverId]);
  const save = useCallback(
    async (patch: Partial<{ verification: string; automod: AutoMod }>) => {
      try {
        setData(await api<Moderation>(`/servers/${serverId}/moderacao`, { method: "PATCH", json: patch }));
        return true;
      } catch (e) {
        toast(errorText(e));
        return false;
      }
    },
    [serverId],
  );
  return { data, save };
}

function Loading() {
  return (
    <p className="flex items-center gap-2 text-[14px] text-oat/50">
      <Loader2 className="size-4 animate-spin" /> Carregando…
    </p>
  );
}

/* ------------------------------------------------------------------ segurança */

export function SecurityTab({ server }: { server: Server }) {
  const { data, save } = useModeration(server.id);
  if (!data) return <Loading />;
  return (
    <div className="max-w-2xl">
      <Title sub="Quem acabou de chegar precisa cumprir isso antes de escrever nos canais. Dono e admins não passam por aqui.">Configurações de Segurança</Title>
      <Section title="Nível de verificação">
        <div className="grid gap-2" role="radiogroup" aria-label="Nível de verificação">
          {data.levels.map((l) => {
            const on = data.verification === l.id;
            return (
              <button
                key={l.id}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => void save({ verification: l.id })}
                className={`press flex items-center gap-3 rounded-[12px] px-4 py-3 text-left ring-1 ${on ? "bg-cocoa-4 ring-ember" : "bg-cocoa-3 ring-transparent hover:bg-cocoa-4"}`}
              >
                <span className={`grid size-5 shrink-0 place-items-center rounded-full border-2 ${on ? "border-ember" : "border-oat/30"}`}>
                  {on && <span className="size-2.5 rounded-full bg-ember" />}
                </span>
                <span className="min-w-0">
                  <span className="block text-[14.5px] font-semibold">{l.label}</span>
                  <span className="block text-[13px] text-oat/55">{l.hint}</span>
                </span>
              </button>
            );
          })}
        </div>
      </Section>
    </div>
  );
}

/* ------------------------------------------------------------------ AutoMod */

const RULES: { key: "mentions" | "spam" | "words" | "links"; title: string; text: string; icon: typeof AtSign }[] = [
  { key: "mentions", title: "Bloquear spam de menções", text: "Mensagens que marcam gente demais de uma vez.", icon: AtSign },
  { key: "spam", title: "Bloquear spam", text: "Muitas mensagens em poucos segundos, ou a mesma mensagem 3 vezes seguidas.", icon: MessageSquareWarning },
  { key: "words", title: "Bloquear palavras personalizadas", text: "Uma lista sua. Sem diferença de acento ou maiúscula; termine com * para pegar o começo (spoil*).", icon: TextCursorInput },
  { key: "links", title: "Bloquear links", text: "Links e convites de outros servidores. Dá para liberar alguns sites.", icon: Link2 },
];

export function AutoModTab({ server }: { server: Server }) {
  const { data, save } = useModeration(server.id);
  // rascunho só existe enquanto há mudança sem salvar (null = igual ao salvo)
  const [edit, setDraft] = useState<AutoMod | null>(null);
  const [busy, setBusy] = useState(false);
  if (!data) return <Loading />;
  const draft = edit ?? data.automod;
  const dirty = JSON.stringify(draft) !== JSON.stringify(data.automod);
  const texts = server.channels.filter((c) => c.type === "text");
  const setRule = <K extends keyof AutoMod>(key: K, patch: Partial<AutoMod[K]>) => setDraft({ ...draft, [key]: { ...(draft[key] as object), ...patch } });

  return (
    <div className="max-w-2xl pb-16">
      <Title sub="Filtros que barram a mensagem antes de ela aparecer. Dono e admins não passam pelo AutoMod.">AutoMod</Title>
      <div className="space-y-3">
        {RULES.map(({ key, title, text, icon: Icon }) => {
          const rule = draft[key];
          return (
            <div key={key} className={`rounded-[14px] p-4 ring-1 transition-colors ${rule.on ? "bg-cocoa-3 ring-oat/10" : "bg-cocoa-3/60 ring-transparent"}`}>
              <div className="flex items-start gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-full bg-cocoa-1 text-oat/70">
                  <Icon className="size-5" aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-semibold">{title}</span>
                  <span className="block text-[13px] leading-relaxed text-oat/55">{text}</span>
                </span>
                <Toggle checked={rule.on} onChange={(on) => setRule(key, { on })} label={title} />
              </div>
              {rule.on && (
                <div className="mt-3 space-y-3 pl-[52px]">
                  {key === "mentions" && (
                    <label className="flex items-center gap-2 text-[13.5px] text-oat/70">
                      Bloquear com mais de
                      <Lista value={draft.mentions.limit} onChange={(e) => setRule("mentions", { limit: Number(e.target.value) })} className="rounded-[8px] bg-cocoa-0 px-2 py-1 text-[13px] outline-none">
                        {[2, 3, 5, 8, 10, 15, 20].map((n) => (
                          <option key={n} value={n}>
                            {n}
                          </option>
                        ))}
                      </Lista>
                      menções
                    </label>
                  )}
                  {key === "words" && (
                    <textarea
                      value={draft.words.list.join(", ")}
                      onChange={(e) => setRule("words", { list: e.target.value.split(/[,\n]/).map((w) => w.trimStart()) })}
                      onBlur={() => setRule("words", { list: draft.words.list.map((w) => w.trim()).filter(Boolean) })}
                      placeholder="spoiler, palavra*, outra palavra"
                      aria-label="Palavras bloqueadas"
                      className="field min-h-[72px] text-[13.5px]"
                    />
                  )}
                  {key === "links" && (
                    <input
                      value={draft.links.allow.join(", ")}
                      onChange={(e) => setRule("links", { allow: e.target.value.split(",").map((w) => w.trimStart()) })}
                      onBlur={() => setRule("links", { allow: draft.links.allow.map((w) => w.trim()).filter(Boolean) })}
                      placeholder="Sites liberados: youtube.com, twitch.tv"
                      aria-label="Sites liberados"
                      className="field h-10 text-[13.5px]"
                    />
                  )}
                  <div className="flex flex-wrap gap-1.5">
                    <Chip on fixed icon={Ban}>
                      Bloquear mensagem
                    </Chip>
                    <Chip on={rule.alert} icon={MessageSquareWarning} onClick={() => setRule(key, { alert: !rule.alert })}>
                      Enviar alerta
                    </Chip>
                    <Chip on={rule.timeout} icon={Timer} onClick={() => setRule(key, { timeout: !rule.timeout })}>
                      Membro de castigo
                    </Chip>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <Section title="Para onde vão os alertas" hint="O AutoMod avisa aqui quem foi bloqueado e por qual regra. A mensagem e o canal ficam no registro de auditoria, que só admins veem.">
        <Lista value={draft.alert_channel ?? ""} onChange={(e) => setDraft({ ...draft, alert_channel: e.target.value || null })} className="field h-10 text-[14px]">
          <option value="">Nenhum canal (só bloqueia)</option>
          {texts.map((c) => (
            <option key={c.id} value={c.id}>
              #{c.name}
            </option>
          ))}
        </Lista>
      </Section>
      <Section title="Tempo do castigo" hint="Quem cai numa regra com castigo fica sem escrever no servidor por esse tempo.">
        <div className="flex flex-wrap gap-1.5">
          {data.timeouts.map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setDraft({ ...draft, timeout_minutes: m })}
              className={`press h-9 rounded-[10px] px-3 text-[13.5px] font-semibold ${draft.timeout_minutes === m ? "bg-ember text-white" : "bg-cocoa-0 text-oat/70 hover:text-oat"}`}
            >
              {minutesLabel(m)}
            </button>
          ))}
        </div>
      </Section>

      {dirty && (
        <div className="sticky bottom-0 mt-4 flex items-center gap-3 rounded-[14px] bg-cocoa-0 px-4 py-3 shadow-lg ring-1 ring-oat/10">
          <span className="flex-1 text-[14px] text-oat/75">Tem mudança sem salvar.</span>
          <button type="button" onClick={() => setDraft(null)} className="btn-quiet h-9 px-3 text-[13.5px]">
            Desfazer
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              if (await save({ automod: draft })) {
                setDraft(null);
                toast("AutoMod salvo.");
              }
              setBusy(false);
            }}
            className="btn-ember h-9 px-4 text-[13.5px]"
          >
            {busy ? "Salvando…" : "Salvar"}
          </button>
        </div>
      )}
    </div>
  );
}

function Chip({ on, fixed, icon: Icon, onClick, children }: { on: boolean; fixed?: boolean; icon: typeof Ban; onClick?: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      disabled={fixed}
      onClick={onClick}
      title={fixed ? "Toda regra bloqueia a mensagem" : undefined}
      className={`press inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12.5px] font-semibold ring-1 disabled:cursor-default ${
        on ? "bg-ember/15 text-oat ring-ember/40" : "bg-cocoa-1 text-oat/45 ring-oat/10 hover:text-oat/75"
      }`}
    >
      <Icon className="size-3.5" aria-hidden /> {children}
    </button>
  );
}

/* ------------------------------------------------------------------ registro de auditoria */

type AuditEntry = { id: string; action: string; label: string; actor: { id: string; name: string; username: string } | null; target: string; detail: string; at: string };

export function AuditTab({ server }: { server: Server }) {
  const [actor, setActor] = useState("");
  const [action, setAction] = useState("");
  const [actions, setActions] = useState<{ id: string; label: string }[]>([]);
  const [entries, setEntries] = useState<AuditEntry[] | null>(null);
  const [more, setMore] = useState(false);
  const fetchPage = useCallback(
    (before?: string) => {
      const q = new URLSearchParams();
      if (actor) q.set("actor", actor);
      if (action) q.set("action", action);
      if (before) q.set("before", before);
      return api<{ actions: { id: string; label: string }[]; entries: AuditEntry[] }>(`/servers/${server.id}/auditoria?${q}`);
    },
    [server.id, actor, action],
  );
  useEffect(() => {
    let live = true;
    fetchPage()
      .then((d) => {
        if (!live) return;
        setActions(d.actions);
        setEntries(d.entries);
        setMore(d.entries.length === 50);
      })
      .catch((e) => toast(errorText(e)));
    return () => {
      live = false;
    };
  }, [fetchPage]);
  const loadMore = async () => {
    try {
      const d = await fetchPage(entries?.at(-1)?.id);
      setEntries((old) => [...(old ?? []), ...d.entries]);
      setMore(d.entries.length === 50);
    } catch (e) {
      toast(errorText(e));
    }
  };
  const admins = server.members.filter((m) => m.role !== "member");

  return (
    <div className="max-w-3xl">
      <div className="mb-6 flex flex-wrap items-end gap-3 pr-10">
        <h2 className="mr-auto font-display text-[30px] leading-tight">Registro de auditoria</h2>
        <label className="text-[12px] font-semibold text-oat/50">
          Filtrar por usuário
          <Lista value={actor} onChange={(e) => setActor(e.target.value)} className="mt-1 block h-9 w-44 rounded-[10px] bg-cocoa-0 px-2 text-[13.5px] font-normal text-oat outline-none">
            <option value="">Todos os usuários</option>
            {admins.map((m) => (
              <option key={m.user.id} value={m.user.id}>
                {m.user.display_name}
              </option>
            ))}
          </Lista>
        </label>
        <label className="text-[12px] font-semibold text-oat/50">
          Filtrar por ação
          <Lista value={action} onChange={(e) => setAction(e.target.value)} className="mt-1 block h-9 w-48 rounded-[10px] bg-cocoa-0 px-2 text-[13.5px] font-normal text-oat outline-none">
            <option value="">Todas as ações</option>
            {actions.map((a) => (
              <option key={a.id} value={a.id}>
                {a.label}
              </option>
            ))}
          </Lista>
        </label>
      </div>
      {!entries ? (
        <Loading />
      ) : entries.length === 0 ? (
        <div className="mt-16 text-center">
          <p className="text-[16px] font-semibold">Ainda não há registros</p>
          <p className="mt-1 text-[13.5px] text-oat/50">Quando a moderação mexer no servidor, cada mudança aparece aqui.</p>
        </div>
      ) : (
        <ul className="space-y-1.5">
          {entries.map((e) => (
            <AuditRow key={e.id} e={e} server={server} />
          ))}
        </ul>
      )}
      {more && (
        <button type="button" onClick={() => void loadMore()} className="btn-quiet mt-4 h-9 w-full text-[13.5px]">
          Carregar mais
        </button>
      )}
    </div>
  );
}

function AuditRow({ e, server }: { e: AuditEntry; server: Server }) {
  const who = e.actor ? server.members.find((m) => m.user.id === e.actor!.id)?.user : null;
  const auto = !e.actor;
  return (
    <li className="flex items-center gap-3 rounded-[12px] bg-cocoa-3 px-3 py-2.5">
      {auto ? (
        <span className="grid size-8 shrink-0 place-items-center rounded-full bg-cocoa-1 text-oat/70">
          <ShieldCheck className="size-4" aria-hidden />
        </span>
      ) : (
        <Avatar name={e.actor!.name} avatar={who?.avatar ?? null} accent={who?.accent ?? "#5865f2"} size={32} />
      )}
      <span className="min-w-0 flex-1 text-[13.5px] leading-snug">
        <b className="font-semibold">{auto ? "AutoMod" : e.actor!.name}</b> <span className="text-oat/60">{e.label.toLowerCase()}</span>
        {e.target && <b className="font-semibold"> {e.target}</b>}
        {e.detail && <span className="line-clamp-3 break-words text-[12.5px] text-oat/45">{e.detail}</span>}
      </span>
      <time dateTime={e.at} title={new Date(e.at).toLocaleString("pt-BR")} className="shrink-0 text-[12px] text-oat/40">
        {when(e.at)}
      </time>
    </li>
  );
}

function when(iso: string) {
  const d = new Date(iso);
  const min = Math.round((Date.now() - d.getTime()) / 60_000);
  if (min < 1) return "agora";
  if (min < 60) return `há ${min} min`;
  if (min < 1440) return `há ${Math.round(min / 60)} h`;
  return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "short" });
}

/* ------------------------------------------------------------------ banimentos */

type BanRow = { user_id: string; name: string; username: string; reason: string; by: string | null; at: string };

export function BansTab({ server }: { server: Server }) {
  const [rows, setRows] = useState<BanRow[] | null>(null);
  const [q, setQ] = useState("");
  const load = useCallback(() => {
    api<BanRow[]>(`/servers/${server.id}/bans`)
      .then(setRows)
      .catch((e) => toast(errorText(e)));
  }, [server.id]);
  useEffect(load, [load]);
  const needle = q.trim().toLowerCase();
  const shown = (rows ?? []).filter((r) => !needle || `${r.name} ${r.username} ${r.user_id}`.toLowerCase().includes(needle));
  return (
    <div className="max-w-2xl">
      <Title sub="Quem está aqui não entra mais, nem com convite novo. Revogar libera a pessoa a voltar por convite.">Lista de banimentos</Title>
      <label className="relative mb-4 block">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-oat/35" aria-hidden />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Procurar banimentos por nome ou ID" className="field h-10 pl-9 text-[14px]" />
      </label>
      {!rows ? (
        <Loading />
      ) : shown.length === 0 ? (
        <p className="mt-10 text-center text-[14px] text-oat/50">{rows.length ? "Ninguém com esse nome." : "Ninguém banido. Que turma boa."}</p>
      ) : (
        <ul className="space-y-1.5">
          {shown.map((r) => (
            <li key={r.user_id} className="group flex items-center gap-3 rounded-[12px] bg-cocoa-3 px-3 py-2.5">
              <Avatar name={r.name} avatar={null} accent="#5865f2" size={34} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px] font-semibold">
                  {r.name} <span className="font-normal text-oat/40">@{r.username}</span>
                </span>
                <span className="block truncate text-[12.5px] text-oat/45">
                  {r.reason ? `Motivo: ${r.reason}` : "Sem motivo"}
                  {r.by ? ` · por ${r.by}` : ""}
                </span>
              </span>
              <button
                type="button"
                onClick={async () => {
                  if (!(await ask({ title: `Revogar o banimento de ${r.name}?`, text: "A pessoa volta a poder entrar com um convite.", ok: "Revogar" }))) return;
                  try {
                    await api(`/servers/${server.id}/bans/${r.user_id}`, { method: "DELETE" });
                    load();
                  } catch (e) {
                    toast(errorText(e));
                  }
                }}
                className="btn-quiet h-8 px-3 text-[13px]"
              >
                Revogar
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ membros (tabela com castigo e banir) */

const TIMEOUT_CHOICES = [1, 5, 10, 60, 1440, 10080];

export function MembersTable({ server, owner }: { server: Server; owner: boolean }) {
  const me = useStore((s) => s.me)!;
  const [q, setQ] = useState("");
  const needle = q.trim().toLowerCase();
  const list = useMemo(
    () =>
      [...server.members]
        .sort((a, b) => b.joined_at.localeCompare(a.joined_at))
        .filter((m) => !needle || `${m.user.display_name} ${m.user.username} ${m.nickname}`.toLowerCase().includes(needle)),
    [server.members, needle],
  );
  return (
    <div className="max-w-3xl">
      <Title sub={`${server.members.length} ${server.members.length === 1 ? "membro" : "membros"}. Os mais novos aparecem primeiro.`}>Membros do servidor</Title>
      <label className="relative mb-3 block">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-oat/35" aria-hidden />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Pesquisar pelo nome de usuário ou apelido" className="field h-10 pl-9 text-[14px]" />
      </label>
      <div className="hidden grid-cols-[minmax(0,1fr)_88px_88px_292px] gap-3 px-3 pb-2 text-[11.5px] font-bold uppercase tracking-wide text-oat/40 sm:grid">
        <span>Nome</span>
        <span>Membro desde</span>
        <span>Conta criada</span>
        <span className="text-right">Ações</span>
      </div>
      <ul className="space-y-1">
        {list.map((m) => (
          <MemberLine key={m.user.id} server={server} m={m} owner={owner} self={m.user.id === me.id} />
        ))}
      </ul>
    </div>
  );
}

const shortDate = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit" });

function MemberLine({ server, m, owner, self }: { server: Server; m: Member; owner: boolean; self: boolean }) {
  const canPunish = !self && m.role !== "owner" && (owner || m.role === "member");
  const punished = !!m.timeout_until && new Date(m.timeout_until) > new Date();
  const run = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
    } catch (e) {
      toast(errorText(e));
    }
  };
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-[12px] px-3 py-2 hover:bg-cocoa-3 sm:grid-cols-[minmax(0,1fr)_88px_88px_292px]">
      <span className="flex min-w-0 items-center gap-3">
        <Avatar name={m.user.display_name} avatar={m.user.avatar} accent={m.user.accent} size={34} />
        <span className="min-w-0">
          <span className="flex items-center gap-1.5 truncate text-[14px] font-semibold">
            <span className="truncate">{m.user.display_name}</span>
            {m.role !== "member" && <span className="shrink-0 rounded-[6px] bg-cocoa-1 px-1.5 text-[11px] font-bold text-honey">{m.role === "owner" ? "Dono" : "Admin"}</span>}
            {punished && (
              <span className="inline-flex shrink-0 items-center gap-0.5 rounded-[6px] bg-rust/20 px-1.5 text-[11px] font-bold text-[#ffb1b3]" title={`De castigo até ${new Date(m.timeout_until!).toLocaleString("pt-BR")}`}>
                <Clock3 className="size-3" aria-hidden /> castigo
              </span>
            )}
          </span>
          <span className="block truncate text-[12px] text-oat/45">@{m.user.username}</span>
          <MemberRoles server={server} member={m} />
        </span>
      </span>
      <span className="hidden text-[12.5px] text-oat/60 sm:block">{shortDate(m.joined_at)}</span>
      <span className="hidden text-[12.5px] text-oat/60 sm:block">{m.user.created_at ? shortDate(m.user.created_at) : "—"}</span>
      <span className="flex items-center justify-end gap-1">
        {owner && m.role !== "owner" && (
          <Lista
            value={m.role}
            aria-label={`Função de ${m.user.display_name}`}
            onChange={async (e) => {
              const role = e.target.value;
              if (role === "owner" && !(await ask({ title: `Passar o servidor para ${m.user.display_name}?`, text: "Você vira admin e não consegue desfazer sozinho.", ok: "Passar a posse", danger: true }))) return;
              await run(() => api(`/servers/${server.id}/members/${m.user.id}`, { method: "PATCH", json: { role } }));
            }}
            className="rounded-[8px] bg-cocoa-0 px-1.5 py-1 text-[12.5px] outline-none"
          >
            <option value="member">Membro</option>
            <option value="admin">Admin</option>
            <option value="owner">Passar a posse</option>
          </Lista>
        )}
        {canPunish && (
          <>
            <Lista
              value=""
              aria-label={`Castigo para ${m.user.display_name}`}
              title="Castigo: fica sem escrever por um tempo"
              onChange={(e) => {
                const minutes = Number(e.target.value);
                void run(() => api(`/servers/${server.id}/members/${m.user.id}/castigo`, { json: { minutes } }));
              }}
              className="rounded-[8px] bg-cocoa-0 px-1.5 py-1 text-[12.5px] outline-none"
            >
              <option value="" disabled>
                Castigo
              </option>
              {punished && <option value="0">Tirar do castigo</option>}
              {TIMEOUT_CHOICES.map((n) => (
                <option key={n} value={n}>
                  {minutesLabel(n)}
                </option>
              ))}
            </Lista>
            <button
              type="button"
              onClick={async () => {
                if (!(await ask({ title: `Expulsar ${m.user.display_name}?`, text: "A pessoa só volta com um convite novo.", ok: "Expulsar", danger: true }))) return;
                await run(() => api(`/servers/${server.id}/members/${m.user.id}`, { method: "DELETE" }));
              }}
              className="press rounded-[8px] px-2 py-1 text-[12.5px] text-oat/60 hover:bg-cocoa-4 hover:text-oat"
            >
              Expulsar
            </button>
            <button
              type="button"
              onClick={async () => {
                if (!(await ask({ title: `Banir ${m.user.display_name}?`, text: "Sai do servidor e não volta nem com convite, até alguém revogar em Banimentos.", ok: "Banir", danger: true }))) return;
                await run(() => api(`/servers/${server.id}/bans/${m.user.id}`, { json: {} }));
              }}
              className="press rounded-[8px] px-2 py-1 text-[12.5px] text-[#ff8f92] hover:bg-rust hover:text-oat"
            >
              Banir
            </button>
          </>
        )}
      </span>
    </li>
  );
}
