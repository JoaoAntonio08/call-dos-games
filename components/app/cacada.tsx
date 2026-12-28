"use client";

// O item escondido da data (lib/cacadas.ts): cada lugar do app pergunta se é o esconderijo desta pessoa.
import { useEffect, useMemo, useState } from "react";
import { create } from "zustand";
import { api, errorText } from "@/lib/api";
import { hidingSpot, huntOf, type HuntId } from "@/lib/cacadas";
import { isLive, useEventPrefs } from "@/lib/efeitos";
import { appEventsFor } from "@/lib/eventos-app";
import { useStore } from "@/lib/store";
import { toast } from "@/lib/ui";
import { HuntArt } from "./cacada-itens";

/** O que o servidor disse que esta pessoa ainda não achou (null = ainda não perguntou). */
const useHidden = create<{ user: string; hidden: HuntId[] | null }>(() => ({ user: "", hidden: null }));

/** Pergunta uma vez por conta, e só em dia de caçada. */
function ask(user: string) {
  if (useHidden.getState().user === user) return;
  useHidden.setState({ user, hidden: null });
  api<{ hidden: HuntId[] }>("/me/caca")
    .then((r) => useHidden.getState().user === user && useHidden.setState({ hidden: r.hidden }))
    // sem resposta, a próxima tela pergunta de novo
    .catch(() => useHidden.getState().user === user && useHidden.setState({ user: "" }));
}

/** `flow`: no fim da página (configurações). Sem ele, fica preso na borda de baixo do lugar. */
export function HuntSpot({ place, flow }: { place: string; flow?: boolean }) {
  const me = useStore((s) => s.me?.id);
  const hasServer = useStore((s) => Object.keys(s.servers).length > 0);
  const appOn = useEventPrefs((s) => s.app);
  const off = useEventPrefs((s) => s.hidden);
  const { user, hidden } = useHidden();
  const [busy, setBusy] = useState(false);
  // quem desligou o evento não vê a caçada dele
  const live = useMemo(() => (appOn ? appEventsFor().filter((e) => isLive(e) && !off.includes(e.id) && huntOf(e)) : []), [appOn, off]);
  const any = live.length > 0;
  useEffect(() => {
    if (me && any) ask(me);
  }, [me, any]);

  const ev = user === me ? live.find((e) => hidden?.includes(huntOf(e)!)) : undefined;
  if (!me || !ev) return null;
  const spot = hidingSpot(me, ev.id, hasServer);
  if (spot.place !== place) return null;
  const id = huntOf(ev)!;

  const grab = async () => {
    setBusy(true);
    try {
      // a carta chega pelo aviso "conquista" (flair.tsx)
      await api("/me/caca", { json: { id } });
      useHidden.setState((s) => ({ hidden: (s.hidden ?? []).filter((x) => x !== id) }));
    } catch (e) {
      toast(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className={`hunt-spot ${flow ? "relative -mb-6 mt-10" : "absolute inset-x-0 bottom-0 z-10"}`}>
      <button type="button" disabled={busy} onClick={() => void grab()} className="hunt-item" style={{ left: `${spot.at}%` }} aria-label="Tem alguma coisa escondida aqui">
        <HuntArt id={id} className="size-12" />
      </button>
    </div>
  );
}
