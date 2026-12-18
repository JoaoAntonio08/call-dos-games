"use client";

import { useEffect, useState } from "react";
import { Flag, ShieldCheck, Trash2 } from "lucide-react";
import { api, errorText } from "@/lib/api";
import { ask, toast } from "@/lib/ui";
import type { Server } from "@/lib/types";
import { AVISO_SQN } from "./jogos/so-que-nao";
import { FormError, Section } from "./bits";

/*
 * Baralho da turma do Só Que Não: cartas que a galera do servidor escreve. Todo membro cria e denuncia;
 * quem escreveu ou um admin apaga. Antes da primeira carta, a pessoa lê o aviso e clica em Entendi.
 */

type Card = {
  id: string;
  kind: "frase" | "resposta";
  text: string;
  author: { id: string; name: string } | null;
  mine: boolean;
  reported: boolean;
  reports?: number;
  reasons?: string[];
};
type Deck = { cards: Card[]; admin: boolean; noticed: boolean; max: number };

export function BaralhoTab({ server }: { server: Server }) {
  const [deck, setDeck] = useState<Deck | null>(null);
  const [kind, setKind] = useState<Card["kind"]>("frase");
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(false);
  const [filter, setFilter] = useState<"frase" | "resposta" | "denuncias">("frase");
  const [reporting, setReporting] = useState<string | null>(null);
  const [reason, setReason] = useState("");

  useEffect(() => {
    let live = true;
    api<Deck>(`/servers/${server.id}/baralho`)
      .then((d) => live && setDeck(d))
      .catch((e) => live && setError(errorText(e)));
    return () => {
      live = false;
    };
  }, [server.id]);

  const add = async (noticed = deck?.noticed) => {
    if (!deck || !text.trim()) return;
    if (!noticed) {
      setNotice(true);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const card = await api<Card>(`/servers/${server.id}/baralho`, { json: { kind, text } });
      setDeck((d) => (d ? { ...d, noticed: true, cards: [card, ...d.cards] } : d));
      setText("");
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const agree = async () => {
    setNotice(false);
    try {
      await api("/baralho/aviso", { method: "POST" });
    } catch (e) {
      setError(errorText(e));
      return;
    }
    setDeck((d) => (d ? { ...d, noticed: true } : d));
    await add(true); // a carta que a pessoa estava criando sai em seguida
  };
  const remove = async (c: Card) => {
    if (!(await ask({ title: "Apagar carta?", text: `“${c.text}” sai do baralho da turma.`, ok: "Apagar", danger: true }))) return;
    try {
      await api(`/servers/${server.id}/baralho/${c.id}`, { method: "DELETE" });
      setDeck((d) => (d ? { ...d, cards: d.cards.filter((x) => x.id !== c.id) } : d));
    } catch (e) {
      toast(errorText(e));
    }
  };
  const report = async (c: Card) => {
    try {
      await api(`/servers/${server.id}/baralho/${c.id}/denunciar`, { json: { reason } });
      setDeck((d) => (d ? { ...d, cards: d.cards.map((x) => (x.id === c.id ? { ...x, reported: true } : x)) } : d));
      setReporting(null);
      setReason("");
      toast("Denúncia enviada para os admins do servidor.");
    } catch (e) {
      toast(errorText(e));
    }
  };
  const keep = async (c: Card) => {
    try {
      await api(`/servers/${server.id}/baralho/${c.id}/denuncias`, { method: "DELETE" });
      setDeck((d) => (d ? { ...d, cards: d.cards.map((x) => (x.id === c.id ? { ...x, reports: 0, reasons: [] } : x)) } : d));
    } catch (e) {
      toast(errorText(e));
    }
  };

  if (!deck) return error ? <FormError>{error}</FormError> : <p className="text-oat/50">Carregando o baralho…</p>;
  const reported = deck.cards.filter((c) => (c.reports ?? 0) > 0);
  const shown = filter === "denuncias" ? reported : deck.cards.filter((c) => c.kind === filter);
  const count = (k: Card["kind"]) => deck.cards.filter((c) => c.kind === k).length;

  return (
    <div>
      <Section
        title="Nova carta"
        hint={
          <>
            Frase leva uma lacuna (<b>___</b>) onde entra a resposta; frase sem lacuna vira pergunta. As cartas só aparecem neste servidor, no Só Que Não com o baralho “Da turma” ou “Os dois”.
          </>
        }
      >
        <div className="mb-2 flex gap-1.5">
          {(["frase", "resposta"] as const).map((k) => (
            <button key={k} type="button" onClick={() => setKind(k)} className={`press rounded-full px-3 py-1 text-[13px] font-semibold ${kind === k ? "bg-oat text-cocoa-0" : "bg-cocoa-3 text-oat/70 hover:bg-cocoa-4"}`}>
              {k === "frase" ? "Frase com lacuna" : "Resposta"}
            </button>
          ))}
        </div>
        <div className="flex gap-2">
          <input
            className="field h-11 flex-1"
            value={text}
            maxLength={kind === "frase" ? 120 : 80}
            placeholder={kind === "frase" ? "Na festa da firma, o chefe apareceu com ___." : "um karaokê no velório"}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && void add()}
            aria-label="Texto da carta"
          />
          <button type="button" disabled={busy || !text.trim()} onClick={() => void add()} className="press rounded-[12px] bg-ember px-4 text-[14px] font-semibold text-white disabled:opacity-50">
            Adicionar
          </button>
        </div>
        {error && <FormError>{error}</FormError>}
      </Section>

      <Section title={`Cartas da turma · ${deck.cards.length} de ${deck.max}`}>
        <div className="mb-3 flex flex-wrap gap-1.5">
          <Tab on={filter === "frase"} onClick={() => setFilter("frase")} label={`Frases · ${count("frase")}`} />
          <Tab on={filter === "resposta"} onClick={() => setFilter("resposta")} label={`Respostas · ${count("resposta")}`} />
          {deck.admin && <Tab on={filter === "denuncias"} onClick={() => setFilter("denuncias")} label={`Denúncias · ${reported.length}`} warn={reported.length > 0} />}
        </div>
        {shown.length === 0 && (
          <p className="rounded-[12px] bg-cocoa-2 p-4 text-center text-[13.5px] text-oat/50">
            {filter === "denuncias" ? "Nenhuma carta denunciada." : "Nenhuma carta ainda. Escreva a primeira!"}
          </p>
        )}
        <ul className="flex flex-col gap-1.5">
          {shown.map((c) => (
            <li key={c.id} className="rounded-[12px] bg-cocoa-2 px-3 py-2.5">
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <p className="text-[14.5px] leading-snug">{c.text}</p>
                  <p className="mt-0.5 text-[12px] text-oat/45">
                    {c.kind === "frase" ? "Frase" : "Resposta"} · {c.mine ? "você escreveu" : `por ${c.author?.name ?? "alguém que saiu"}`}
                    {c.reported && !c.mine ? " · você denunciou" : ""}
                  </p>
                  {deck.admin && (c.reports ?? 0) > 0 && (
                    <p className="mt-1 text-[12.5px] text-[#f47f7f]">
                      {c.reports} {c.reports === 1 ? "denúncia" : "denúncias"}
                      {c.reasons?.length ? `: ${c.reasons.join(" · ")}` : ""}
                    </p>
                  )}
                </div>
                {deck.admin && (c.reports ?? 0) > 0 && (
                  <button type="button" title="Manter a carta (descarta as denúncias)" onClick={() => void keep(c)} className="press grid size-8 shrink-0 place-items-center rounded-[8px] text-oat/55 hover:bg-cocoa-3 hover:text-moss">
                    <ShieldCheck className="size-4" />
                  </button>
                )}
                {!c.mine && !c.reported && (
                  <button type="button" title="Denunciar" onClick={() => setReporting(reporting === c.id ? null : c.id)} className="press grid size-8 shrink-0 place-items-center rounded-[8px] text-oat/55 hover:bg-cocoa-3 hover:text-honey">
                    <Flag className="size-4" />
                  </button>
                )}
                {(c.mine || deck.admin) && (
                  <button type="button" title="Apagar" onClick={() => void remove(c)} className="press grid size-8 shrink-0 place-items-center rounded-[8px] text-oat/55 hover:bg-cocoa-3 hover:text-[#f23f43]">
                    <Trash2 className="size-4" />
                  </button>
                )}
              </div>
              {reporting === c.id && (
                <div className="mt-2 flex gap-2">
                  <input className="field h-9 flex-1 text-[13.5px]" value={reason} maxLength={200} placeholder="Motivo (opcional)" onChange={(e) => setReason(e.target.value)} aria-label="Motivo da denúncia" />
                  <button type="button" onClick={() => void report(c)} className="press rounded-[10px] bg-honey/90 px-3 text-[13px] font-semibold text-cocoa-0">
                    Denunciar
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      </Section>

      {notice && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4" role="dialog" aria-modal="true" aria-labelledby="aviso-baralho">
          <div className="pop-in w-full max-w-md rounded-[18px] bg-cocoa-2 p-5 shadow-2xl">
            <h3 id="aviso-baralho" className="font-display text-[19px] font-semibold">
              Antes de criar cartas
            </h3>
            <p className="mt-2 text-[14px] leading-relaxed text-oat/75">
              O baralho da turma é escrito por vocês e só aparece neste servidor. Humor pesado vale; ódio não.
            </p>
            <p className="mt-2 text-[14px] leading-relaxed text-oat/75">{AVISO_SQN}</p>
            <p className="mt-2 text-[13px] leading-relaxed text-oat/55">Cada carta mostra quem escreveu. Qualquer pessoa pode denunciar, e os admins do servidor decidem se a carta fica.</p>
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => setNotice(false)} className="press rounded-[12px] px-3 py-2 text-[14px] font-semibold text-oat/60 hover:bg-cocoa-3">
                Agora não
              </button>
              <button type="button" onClick={() => void agree()} className="press rounded-[12px] bg-ember px-4 py-2 text-[14px] font-semibold text-white">
                Entendi
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Tab({ on, onClick, label, warn }: { on: boolean; onClick: () => void; label: string; warn?: boolean }) {
  return (
    <button type="button" onClick={onClick} className={`press rounded-full px-3 py-1 text-[13px] font-semibold ${on ? "bg-oat text-cocoa-0" : warn ? "bg-[#f23f43]/15 text-[#f47f7f]" : "bg-cocoa-3 text-oat/70 hover:bg-cocoa-4"}`}>
      {label}
    </button>
  );
}
