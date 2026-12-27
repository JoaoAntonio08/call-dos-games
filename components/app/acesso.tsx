"use client";

/*
 * Convites e Acesso do servidor, no molde do Discord:
 * - Convites: tabela de quem convidou, código, usos, validade e cargos; pausar convites; criar convite que já dá cargos.
 * - Acesso: entrar só por convite ou mediante pedido (com a fila para aprovar), e as regras que quem entra aceita.
 */

import { useCallback, useEffect, useState } from "react";
import { Check, Copy, Link2, Loader2, Mail, Pause, Play, Plus, ScrollText, Trash2, UserCheck, X } from "lucide-react";
import { api, errorText } from "@/lib/api";
import { shareLink } from "@/lib/share";
import { ask, toast } from "@/lib/ui";
import type { Server } from "@/lib/types";
import { Avatar, Section } from "./bits";
import { Lista } from "@/components/app/lista";

function Title({ children, sub, right }: { children: React.ReactNode; sub?: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-start gap-3 pr-10">
      <div className="mr-auto min-w-0">
        <h2 className="font-display text-[30px] leading-tight">{children}</h2>
        {sub && <p className="mt-1.5 max-w-xl text-[14px] leading-relaxed text-oat/55">{sub}</p>}
      </div>
      {right}
    </div>
  );
}

function Loading() {
  return (
    <p className="flex items-center gap-2 text-[14px] text-oat/50">
      <Loader2 className="size-4 animate-spin" /> Carregando…
    </p>
  );
}

const fmtLeft = (iso: string | null) => {
  if (!iso) return "Nunca";
  const min = Math.round((new Date(iso).getTime() - Date.now()) / 60_000);
  if (min < 60) return `${Math.max(1, min)} min`;
  if (min < 1440) return `${Math.round(min / 60)} h`;
  return `${Math.round(min / 1440)} dias`;
};

/* ------------------------------------------------------------------ convites */

type InviteRow = { code: string; uses: number; max_uses: number | null; expires_at: string | null; by: string | null; creator_id: string | null; roles: string[] };

export function InvitesTab({ server }: { server: Server }) {
  const [rows, setRows] = useState<InviteRow[] | null>(null);
  const [creating, setCreating] = useState(false);
  const paused = !!server.invites_paused;
  const load = useCallback(() => {
    api<InviteRow[]>(`/servers/${server.id}/invites`)
      .then(setRows)
      .catch((e) => toast(errorText(e)));
  }, [server.id]);
  useEffect(load, [load]);
  const roles = server.roles ?? [];

  async function togglePause() {
    if (!paused && !(await ask({ title: "Pausar os convites?", text: "Nenhum link do servidor abre enquanto estiver pausado, e ninguém cria convite novo. Dá para retomar quando quiser.", ok: "Pausar" }))) return;
    await api(`/servers/${server.id}/acesso`, { method: "PATCH", json: { invites_paused: !paused } }).catch((e) => toast(errorText(e)));
  }

  return (
    <div className="max-w-3xl">
      <Title
        sub="Todos os convites que ainda valem. Dá para criar um que já entrega cargos para quem entrar."
        right={
          <div className="flex gap-2">
            <button type="button" onClick={() => void togglePause()} className={`press flex h-9 items-center gap-1.5 rounded-[10px] px-3 text-[13.5px] font-semibold ${paused ? "bg-moss text-white" : "bg-cocoa-0 text-oat/80 hover:text-oat"}`}>
              {paused ? <Play className="size-4" aria-hidden /> : <Pause className="size-4" aria-hidden />}
              {paused ? "Retomar convites" : "Pausar convites"}
            </button>
            {!paused && (
              <button type="button" onClick={() => setCreating((v) => !v)} className="btn-ember flex h-9 items-center gap-1.5 px-3 text-[13.5px]">
                <Plus className="size-4" aria-hidden /> Criar convite
              </button>
            )}
          </div>
        }
      >
        Convites
      </Title>
      {paused && (
        <p className="mb-4 flex items-center gap-2 rounded-[12px] bg-honey/10 px-4 py-3 text-[13.5px] text-honey">
          <Pause className="size-4 shrink-0" aria-hidden /> Convites pausados: nenhum link abre agora.
        </p>
      )}
      {creating && !paused && (
        <NewInvite
          server={server}
          onDone={() => {
            setCreating(false);
            load();
          }}
        />
      )}
      {!rows ? (
        <Loading />
      ) : rows.length === 0 ? (
        <div className="mt-14 text-center">
          <Link2 className="mx-auto size-8 text-oat/25" aria-hidden />
          <p className="mt-3 text-[15px] font-semibold">Nenhum convite valendo</p>
          <p className="mt-1 text-[13.5px] text-oat/50">Crie um aqui ou pelo botão Convidar do servidor.</p>
        </div>
      ) : (
        <>
          <div className="hidden grid-cols-[minmax(0,1fr)_110px_70px_80px_minmax(0,140px)_64px] gap-3 px-3 pb-2 text-[11.5px] font-bold uppercase tracking-wide text-oat/40 sm:grid">
            <span>Convidador</span>
            <span>Código</span>
            <span>Usos</span>
            <span>Expira em</span>
            <span>Cargos</span>
            <span />
          </div>
          <ul className="space-y-1">
            {rows.map((i) => {
              const inviter = server.members.find((m) => m.user.id === i.creator_id)?.user;
              const names = i.roles.map((r) => roles.find((x) => x.id === r)).filter(Boolean);
              return (
                <li key={i.code} className="group grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-[12px] px-3 py-2 hover:bg-cocoa-3 sm:grid-cols-[minmax(0,1fr)_110px_70px_80px_minmax(0,140px)_64px]">
                  <span className="flex min-w-0 items-center gap-2.5">
                    <Avatar name={i.by ?? "?"} avatar={inviter?.avatar ?? null} accent={inviter?.accent ?? "#5865f2"} size={28} />
                    <span className="truncate text-[14px] font-semibold">{i.by ?? "Alguém que saiu"}</span>
                  </span>
                  <span className="hidden font-mono text-[13px] text-oat/80 sm:block">{i.code}</span>
                  <span className="hidden text-[13px] text-oat/65 sm:block">
                    {i.uses}
                    {i.max_uses ? `/${i.max_uses}` : ""}
                  </span>
                  <span className="hidden text-[13px] text-oat/65 sm:block">{fmtLeft(i.expires_at)}</span>
                  <span className="hidden min-w-0 flex-wrap gap-1 sm:flex">
                    {names.length ? (
                      names.map((r) => (
                        <span key={r!.id} className="inline-flex max-w-full items-center gap-1 truncate rounded-full bg-cocoa-1 px-2 py-0.5 text-[11.5px]">
                          <span className="size-2 shrink-0 rounded-full" style={{ background: r!.color || "#9a9188" }} />
                          {r!.name}
                        </span>
                      ))
                    ) : (
                      <span className="text-[12.5px] text-oat/35">—</span>
                    )}
                  </span>
                  <span className="flex justify-end gap-0.5">
                    <button
                      type="button"
                      aria-label={`Copiar o convite ${i.code}`}
                      title="Copiar link"
                      onClick={async () => {
                        const url = `${location.origin}/convite/${i.code}`;
                        const r = await shareLink(url, `Entra no ${server.name}`);
                        if (r === "copied") toast("Link copiado.");
                        else if (r === "failed") toast(url);
                      }}
                      className="press grid size-8 place-items-center rounded-[8px] text-oat/55 hover:bg-cocoa-4 hover:text-oat"
                    >
                      <Copy className="size-4" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Revogar o convite ${i.code}`}
                      title="Revogar"
                      onClick={async () => {
                        if (!(await ask({ title: `Revogar o convite ${i.code}?`, text: "Quem tiver esse link não entra mais por ele.", ok: "Revogar", danger: true }))) return;
                        await api(`/servers/${server.id}/invites/${i.code}`, { method: "DELETE" }).catch((e) => toast(errorText(e)));
                        load();
                      }}
                      className="press grid size-8 place-items-center rounded-[8px] text-[#ff8f92] hover:bg-rust hover:text-oat"
                    >
                      <X className="size-4" />
                    </button>
                  </span>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}

function NewInvite({ server, onDone }: { server: Server; onDone: () => void }) {
  const [hours, setHours] = useState<number | null>(168);
  const [maxUses, setMaxUses] = useState<number | null>(null);
  const [roles, setRoles] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const all = server.roles ?? [];
  return (
    <div className="mb-5 rounded-[14px] bg-cocoa-3 p-4 ring-1 ring-oat/10">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-[12.5px] font-semibold text-oat/60">
          Expira depois de
          <Lista value={String(hours)} onChange={(e) => setHours(e.target.value === "null" ? null : Number(e.target.value))} className="field mt-1 h-10 text-[14px] font-normal">
            <option value="1">1 hora</option>
            <option value="24">1 dia</option>
            <option value="168">7 dias</option>
            <option value="720">30 dias</option>
            <option value="null">Nunca</option>
          </Lista>
        </label>
        <label className="text-[12.5px] font-semibold text-oat/60">
          Número máximo de usos
          <Lista value={String(maxUses)} onChange={(e) => setMaxUses(e.target.value === "null" ? null : Number(e.target.value))} className="field mt-1 h-10 text-[14px] font-normal">
            <option value="null">Sem limite</option>
            {[1, 5, 10, 25, 50, 100].map((n) => (
              <option key={n} value={n}>
                {n} {n === 1 ? "uso" : "usos"}
              </option>
            ))}
          </Lista>
        </label>
      </div>
      <p className="mt-4 text-[12.5px] font-semibold text-oat/60">Cargos para quem entrar por este convite</p>
      {all.length ? (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {all.map((r) => {
            const on = roles.includes(r.id);
            return (
              <button
                key={r.id}
                type="button"
                aria-pressed={on}
                onClick={() => setRoles(on ? roles.filter((x) => x !== r.id) : [...roles, r.id])}
                className={`press inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12.5px] font-semibold ring-1 ${on ? "bg-ember/15 text-oat ring-ember/40" : "bg-cocoa-1 text-oat/55 ring-oat/10 hover:text-oat"}`}
              >
                <span className="size-2 rounded-full" style={{ background: r.color || "#9a9188" }} />
                {r.name}
                {on && <Check className="size-3.5" aria-hidden />}
              </button>
            );
          })}
        </div>
      ) : (
        <p className="mt-1 text-[13px] text-oat/45">O servidor ainda não tem cargos. Crie em Cargos.</p>
      )}
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" onClick={onDone} className="btn-quiet h-9 px-3 text-[13.5px]">
          Cancelar
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              const { code } = await api<{ code: string }>(`/servers/${server.id}/invites`, { json: { expires_hours: hours, max_uses: maxUses, roles } });
              const r = await shareLink(`${location.origin}/convite/${code}`, `Entra no ${server.name}`);
              toast(r === "copied" ? "Convite criado e link copiado." : "Convite criado.");
              onDone();
            } catch (e) {
              toast(errorText(e));
              setBusy(false);
            }
          }}
          className="btn-ember h-9 px-4 text-[13.5px]"
        >
          {busy ? "Criando…" : "Criar e copiar link"}
        </button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ acesso */

type Access = {
  invites_paused: boolean;
  join_mode: "convite" | "pedido";
  rules: string[];
  requests: { user_id: string; name: string; username: string; message: string; invite: string | null; at: string; account_at: string }[];
};

const MODES: { id: Access["join_mode"]; title: string; text: string; icon: typeof Mail }[] = [
  { id: "convite", title: "Só por convite", text: "Quem tem um link de convite entra direto.", icon: Mail },
  { id: "pedido", title: "Mediante pedido", text: "Quem abre o convite manda um pedido, e a moderação aprova antes de a pessoa entrar.", icon: UserCheck },
];

export function AccessTab({ server }: { server: Server }) {
  const [data, setData] = useState<Access | null>(null);
  const [rules, setRules] = useState<string[] | null>(null);
  useEffect(() => {
    let live = true;
    api<Access>(`/servers/${server.id}/acesso`)
      .then((d) => live && setData(d))
      .catch((e) => toast(errorText(e)));
    return () => {
      live = false;
    };
  }, [server.id]);
  const patch = async (json: Partial<Pick<Access, "join_mode" | "rules">>) => {
    try {
      setData(await api<Access>(`/servers/${server.id}/acesso`, { method: "PATCH", json }));
      return true;
    } catch (e) {
      toast(errorText(e));
      return false;
    }
  };
  if (!data) return <Loading />;
  const draft = rules ?? data.rules;
  const dirty = rules !== null && JSON.stringify(rules.map((r) => r.trim()).filter(Boolean)) !== JSON.stringify(data.rules);

  return (
    <div className="max-w-2xl pb-10">
      <Title sub="Como a turma nova chega no servidor.">Acesso</Title>
      <Section title="Como as pessoas entram">
        <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Como as pessoas entram">
          {MODES.map(({ id, title, text, icon: Icon }) => {
            const on = data.join_mode === id;
            return (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => void patch({ join_mode: id })}
                className={`press flex flex-col items-start gap-2 rounded-[14px] p-4 text-left ring-1 ${on ? "bg-cocoa-4 ring-ember" : "bg-cocoa-3 ring-transparent hover:bg-cocoa-4"}`}
              >
                <span className={`grid size-9 place-items-center rounded-full ${on ? "bg-ember text-white" : "bg-cocoa-1 text-oat/70"}`}>
                  <Icon className="size-4.5" aria-hidden />
                </span>
                <span className="text-[14.5px] font-semibold">{title}</span>
                <span className="text-[13px] leading-relaxed text-oat/55">{text}</span>
              </button>
            );
          })}
        </div>
      </Section>

      {(data.join_mode === "pedido" || data.requests.length > 0) && (
        <Section title={`Pedidos para entrar${data.requests.length ? ` (${data.requests.length})` : ""}`}>
          {data.requests.length === 0 ? (
            <p className="text-[13.5px] text-oat/45">Nenhum pedido esperando.</p>
          ) : (
            <ul className="space-y-1.5">
              {data.requests.map((r) => (
                <li key={r.user_id} className="flex items-start gap-3 rounded-[12px] bg-cocoa-3 px-3 py-2.5">
                  <Avatar name={r.name} avatar={null} accent="#5865f2" size={34} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] font-semibold">
                      {r.name} <span className="font-normal text-oat/40">@{r.username}</span>
                    </span>
                    <span className="block text-[12px] text-oat/40">
                      Conta de {new Date(r.account_at).toLocaleDateString("pt-BR")} · pediu {new Date(r.at).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}
                    </span>
                    {r.message && <span className="mt-1 block whitespace-pre-wrap rounded-[8px] bg-cocoa-1 px-2.5 py-1.5 text-[13px] text-oat/80">{r.message}</span>}
                  </span>
                  <span className="flex shrink-0 gap-1">
                    <button
                      type="button"
                      onClick={async () => setData(await api<Access>(`/servers/${server.id}/pedidos/${r.user_id}?approve=false`, { method: "POST" }).catch((e) => (toast(errorText(e)), data)))}
                      className="btn-quiet h-8 px-3 text-[13px]"
                    >
                      Recusar
                    </button>
                    <button
                      type="button"
                      onClick={async () => setData(await api<Access>(`/servers/${server.id}/pedidos/${r.user_id}?approve=true`, { method: "POST" }).catch((e) => (toast(errorText(e)), data)))}
                      className="btn-ember h-8 px-3 text-[13px]"
                    >
                      Aprovar
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Section>
      )}

      <Section title="Regras do servidor" hint="Quem entra lê as regras e precisa marcar que concorda. Sem regras, ninguém vê essa etapa.">
        <ol className="space-y-1.5">
          {draft.map((rule, i) => (
            <li key={i} className="flex items-center gap-2">
              <span className="w-5 shrink-0 text-right text-[13px] font-bold text-oat/45">{i + 1}.</span>
              <input
                value={rule}
                onChange={(e) => setRules(draft.map((x, j) => (j === i ? e.target.value : x)))}
                maxLength={300}
                placeholder="Ex.: Nada de spoiler fora do canal certo"
                aria-label={`Regra ${i + 1}`}
                className="field h-10 flex-1 text-[14px]"
              />
              <button type="button" aria-label={`Apagar a regra ${i + 1}`} onClick={() => setRules(draft.filter((_, j) => j !== i))} className="press grid size-9 place-items-center rounded-[8px] text-oat/45 hover:bg-cocoa-4 hover:text-oat">
                <Trash2 className="size-4" />
              </button>
            </li>
          ))}
        </ol>
        <div className="mt-3 flex items-center gap-2">
          {draft.length < 15 && (
            <button type="button" onClick={() => setRules([...draft, ""])} className="btn-quiet flex h-9 items-center gap-1.5 px-3 text-[13.5px]">
              <ScrollText className="size-4" aria-hidden /> Adicionar regra
            </button>
          )}
          {dirty && (
            <>
              <button type="button" onClick={() => setRules(null)} className="btn-quiet ml-auto h-9 px-3 text-[13.5px]">
                Desfazer
              </button>
              <button
                type="button"
                onClick={async () => {
                  if (await patch({ rules: draft.map((r) => r.trim()).filter(Boolean) })) {
                    setRules(null);
                    toast("Regras salvas.");
                  }
                }}
                className="btn-ember h-9 px-4 text-[13.5px]"
              >
                Salvar regras
              </button>
            </>
          )}
        </div>
      </Section>
    </div>
  );
}
