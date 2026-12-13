"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { API_READY, api, errorText, getToken } from "@/lib/api";
import { ApiPending } from "@/components/api-pending";
import type { Media } from "@/lib/types";
import { AnimImg, FormError, ServerIcon } from "@/components/app/bits";

interface Preview {
  code: string;
  server: { id: string; name: string; description: string; icon: Media | null; banner: Media | null; background?: Media | null; members: number; online: number };
  inviter: string | null;
  join_mode: "convite" | "pedido";
  rules: string[];
}

export function InvitePage() {
  const { code } = useParams<{ code: string }>();
  const router = useRouter();
  const [p, setP] = useState<Preview | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [logged, setLogged] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (!API_READY) return;
    // lê o login do navegador logo depois de montar (no servidor não tem como saber)
    const t = window.setTimeout(() => setLogged(!!getToken()), 0);
    api<Preview>(`/invites/${code}`)
      .then((x) => {
        setP(x);
        document.title = `Convite para ${x.server.name} · Call dos Games`;
      })
      .catch((e) => setError(errorText(e)));
    return () => window.clearTimeout(t);
  }, [code]);

  async function join() {
    if (!logged) return router.push(`/criar-conta?next=${encodeURIComponent(`/convite/${code}`)}`);
    setBusy(true);
    try {
      const s = await api<{ id?: string; pending?: boolean }>(`/invites/${code}/join`, { json: { accept_rules: agreed, message } });
      if (s.pending) {
        setPending(true);
        setBusy(false);
        return;
      }
      router.push(`/app/s/${s.id}`);
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  }

  if (!API_READY) return <ApiPending />;

  return (
    <main className="relative grid min-h-svh flex-1 place-items-center overflow-hidden bg-cocoa-1 p-4">
      {/* fundo do convite escolhido pelo servidor (vantagem de graça), escurecido para o cartão ler bem */}
      {p?.server.background && (
        <>
          <AnimImg media={p.server.background} alt="" className="absolute inset-0 size-full object-cover" play />
          <span aria-hidden className="absolute inset-0 bg-cocoa-1/55" />
        </>
      )}
      <div className="relative w-full max-w-[440px] overflow-hidden rounded-[22px] bg-cocoa-2 shadow-2xl">
        <div className="relative h-[130px] bg-cocoa-4">{p?.server.banner && <AnimImg media={p.server.banner} alt="" className="size-full object-cover" play />}</div>
        <div className="px-6 pb-7">
          {p ? (
            <>
              <div className="-mt-10 inline-block rounded-[24px] bg-cocoa-2 p-1.5">
                <ServerIcon name={p.server.name} icon={p.server.icon} size={76} className="group" />
              </div>
              <p className="mt-3 text-[14px] text-oat/55">{p.inviter ? `${p.inviter} te chamou para` : "Você foi chamado para"}</p>
              <h1 className="font-display text-[38px] leading-[1.05]">{p.server.name}</h1>
              {p.server.description && <p className="mt-2 text-[14.5px] text-oat/65">{p.server.description}</p>}
              <p className="mt-3 flex items-center gap-4 text-[13.5px] text-oat/55">
                <span className="flex items-center gap-1.5">
                  <span className="size-2 rounded-full bg-moss" /> {p.server.online} online
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="size-2 rounded-full bg-cocoa-5" /> {p.server.members} {p.server.members === 1 ? "membro" : "membros"}
                </span>
              </p>
              {pending ? (
                <div className="mt-6 rounded-[14px] bg-moss/15 px-4 py-4 text-[14px] leading-relaxed text-oat/85">
                  <p className="font-semibold text-oat">Pedido enviado!</p>
                  A moderação de {p.server.name} vai olhar. Quando aprovarem, o servidor aparece sozinho na sua lista.
                  <Link href="/app" className="mt-3 block font-semibold text-ember-2 hover:underline">
                    Ir para o app
                  </Link>
                </div>
              ) : (
                <>
                  {logged && p.rules.length > 0 && (
                    <div className="mt-5 rounded-[14px] bg-cocoa-3 p-4">
                      <p className="text-[12px] font-bold uppercase tracking-wide text-oat/50">Regras do servidor</p>
                      <ol className="mt-2 max-h-[200px] space-y-1.5 overflow-y-auto">
                        {p.rules.map((r, i) => (
                          <li key={i} className="flex gap-2 text-[14px] leading-snug text-oat/85">
                            <span className="w-4 shrink-0 text-right font-bold text-oat/45">{i + 1}.</span>
                            <span>{r}</span>
                          </li>
                        ))}
                      </ol>
                      <label className="mt-3 flex cursor-pointer items-center gap-2.5 border-t border-oat/[0.08] pt-3 text-[14px] font-semibold">
                        <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="size-4 accent-[var(--color-ember)]" />
                        Li e concordo com as regras
                      </label>
                    </div>
                  )}
                  {logged && p.join_mode === "pedido" && (
                    <label className="mt-4 block">
                      <span className="mb-1.5 block text-[13px] font-semibold text-oat/70">Este servidor aprova quem entra. Quer deixar um recado?</span>
                      <textarea value={message} onChange={(e) => setMessage(e.target.value)} maxLength={300} placeholder="Ex.: sou amigo do João, jogo com a turma às sextas" className="field min-h-[72px] text-[14px]" />
                    </label>
                  )}
                  <FormError>{error}</FormError>
                  <button type="button" onClick={() => void join()} disabled={busy || (logged && p.rules.length > 0 && !agreed)} className="btn-ember mt-6 h-12 w-full text-[15.5px]">
                    {busy ? "Só um instante…" : !logged ? "Criar conta e entrar" : p.join_mode === "pedido" ? "Pedir para entrar" : "Entrar no servidor"}
                  </button>
                </>
              )}
              {!logged && !pending && (
                <p className="mt-3 text-center text-[13.5px] text-oat/50">
                  Já tem conta?{" "}
                  <Link href={`/entrar?next=${encodeURIComponent(`/convite/${code}`)}`} className="font-semibold text-ember-2 hover:underline">
                    Entrar
                  </Link>
                </p>
              )}
            </>
          ) : error ? (
            <div className="pt-8">
              <h1 className="font-display text-[32px] leading-tight">Convite sem validade</h1>
              <p className="mt-2 text-[14.5px] text-oat/60">{error}</p>
              <Link href="/" className="btn-quiet mt-6 inline-block px-5 py-3 text-[14px]">
                Ir para o início
              </Link>
            </div>
          ) : (
            <p className="pt-10 font-display-wonk text-[24px] text-oat/60">Abrindo o convite…</p>
          )}
        </div>
      </div>
    </main>
  );
}
