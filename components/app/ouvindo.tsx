"use client";

import { useEffect, useState } from "react";
import { Music2 } from "lucide-react";
import { api, errorText } from "@/lib/api";
import { useStore } from "@/lib/store";
import { toast } from "@/lib/ui";
import type { Listening } from "@/lib/types";
import { Section, Toggle } from "./bits";

/* ------------------------------------------------------------------ */
/* "Ouvindo agora": app de Windows (sessão de mídia) e conta do Spotify  */
/* ------------------------------------------------------------------ */

type Tocando = { title: string; artist: string; app: string } | null;
interface DesktopMusic {
  onMusic?: (cb: (now: Tocando) => void) => () => void;
}
const desktop = (): DesktopMusic | undefined => (typeof window === "undefined" ? undefined : (window as unknown as { cdgDesktop?: DesktopMusic }).cdgDesktop);

const PREF = "cdg:ouvindo-auto";
const prefOn = () => {
  try {
    return localStorage.getItem(PREF) !== "0";
  } catch {
    return true;
  }
};

let detected: Tocando = null;
let lastSent: string | undefined;
const listeners = new Set<(t: Tocando) => void>();

async function report(force = false) {
  const want = prefOn() ? detected : null;
  const key = JSON.stringify(want);
  if (!force && key === lastSent) return;
  try {
    await api("/me/ouvindo", { method: "PUT", json: want ?? { title: "" } });
    lastSent = key;
  } catch {
    /* tenta de novo na próxima */
  }
}

/** Fica ligado no app inteiro: manda a música que toca no PC (se a pessoa deixar). */
export function MusicReporter() {
  // só o id: com o perfil inteiro, cada mudança nele religava tudo aqui
  const meId = useStore((s) => s.me?.id);
  useEffect(() => {
    const d = desktop();
    if (!meId || !d?.onMusic) return;
    lastSent = undefined;
    const off = d.onMusic((now) => {
      detected = now?.title ? now : null;
      for (const l of listeners) l(detected);
      void report();
    });
    // a conexão pode cair e voltar (o servidor esquece a música): reenvia de vez em quando
    const t = window.setInterval(() => void report(true), 120_000);
    return () => {
      off();
      window.clearInterval(t);
    };
  }, [meId]);
  return null;
}

/** "Ouvindo agora" no cartão de perfil (só aparece quando está tocando). */
export function ListeningCard({ userId }: { userId: string }) {
  const now = useStore((s) => s.listening[userId]);
  if (!now) return null;
  return <ListeningLine now={now} />;
}

function ListeningLine({ now }: { now: Listening }) {
  return (
    <div className="mt-3 flex items-center gap-3 rounded-[12px] bg-black/20 p-2.5">
      <span className="grid size-10 shrink-0 place-items-center rounded-[10px] bg-[#1ed760]/10 text-[#1ed760]">
        <Music2 className="size-5" />
      </span>
      <span className="min-w-0 flex-1 leading-tight">
        <span className="label block text-oat/40">Ouvindo{now.app ? ` no ${now.app}` : ""}</span>
        <span className="mt-0.5 block truncate text-[14px] font-semibold">{now.title}</span>
        {now.artist && <span className="block truncate text-[12.5px] text-oat/55">{now.artist}</span>}
      </span>
    </div>
  );
}

/** Configurações → Jogos e música: o que toca no PC e a conta do Spotify. */
export function ListeningSettings() {
  const d = desktop();
  const [on, setOn] = useState(prefOn);
  const [now, setNow] = useState<Tocando>(detected);
  const [spotify, setSpotify] = useState<{ available: boolean; linked: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    listeners.add(setNow);
    api<{ available: boolean; linked: boolean }>("/me/spotify").then(setSpotify, () => {});
    // voltou do Spotify: avisa como foi e limpa o endereço
    const q = new URLSearchParams(window.location.search).get("spotify");
    if (q) {
      toast(q === "ok" ? "Spotify ligado: a turma vê o que você está ouvindo." : "Não deu para ligar o Spotify. Tente de novo.");
      const url = new URL(window.location.href);
      url.searchParams.delete("spotify");
      window.history.replaceState(null, "", url.toString());
    }
    return () => {
      listeners.delete(setNow);
    };
  }, []);

  async function link() {
    setBusy(true);
    try {
      const r = await api<{ url: string }>("/me/spotify/link", { method: "POST" });
      window.location.href = r.url;
    } catch (e) {
      toast(errorText(e));
      setBusy(false);
    }
  }
  async function unlink() {
    setBusy(true);
    try {
      await api("/me/spotify", { method: "DELETE" });
      setSpotify((s) => (s ? { ...s, linked: false } : s));
      toast("Spotify desligado.");
    } catch (e) {
      toast(errorText(e));
    }
    setBusy(false);
  }

  return (
    <Section title="Ouvindo agora" hint="Mostra para a turma a música que você está ouvindo, na lista de membros e no seu perfil. Só o nome da música, o artista e o app.">
      {d?.onMusic && (
        <>
          <label className="flex items-center justify-between gap-4 py-1">
            <span className="text-[14.5px] font-medium">Mostrar o que toca no PC</span>
            <Toggle
              checked={on}
              onChange={(x) => {
                setOn(x);
                try {
                  localStorage.setItem(PREF, x ? "1" : "0");
                } catch {
                  /* sem armazenamento */
                }
                void report();
              }}
              label="Mostrar o que toca no PC"
            />
          </label>
          <p className="mb-3 mt-1 flex items-center gap-2 text-[13px] text-oat/60">
            <Music2 className="size-4 text-[#1ed760]/80" />
            {now ? `Agora: ${now.title}${now.artist ? ` · ${now.artist}` : ""}` : "Nada tocando agora."}
          </p>
          <p className="mb-3 text-[12.5px] text-oat/45">Vale para Spotify, Deezer, Apple Music, TIDAL, Amazon Music e música no navegador (YouTube Music, SoundCloud).</p>
        </>
      )}
      {spotify?.available && (
        <div className="flex items-center gap-3 rounded-[14px] bg-cocoa-3 p-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-full bg-[#1ed760] text-[#0b0b0b]">
            <Music2 className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate font-semibold">Conta do Spotify</p>
            <p className="truncate text-[12.5px] text-oat/50">{spotify.linked ? "Ligada: funciona também no celular" : "Opcional: mostra o que toca mesmo fora do PC"}</p>
          </div>
          {spotify.linked ? (
            <button type="button" disabled={busy} onClick={() => void unlink()} className="btn-quiet h-9 px-3.5 text-[13.5px]">
              Desligar
            </button>
          ) : (
            <button type="button" disabled={busy} onClick={() => void link()} className="btn-ember h-9 px-3.5 text-[13.5px]">
              Ligar
            </button>
          )}
        </div>
      )}
      {!d?.onMusic && spotify && !spotify.available && (
        <p className="text-[13.5px] text-oat/55">No app de Windows, a música que toca no PC aparece sozinha. Fora dele, dá para ligar a conta do Spotify quando o servidor da turma tiver o Spotify configurado.</p>
      )}
    </Section>
  );
}
