"use client";

import { useState, useSyncExternalStore } from "react";
import { ThemeSong } from "@/components/app/profile";
import { useVoice, VoiceProvider } from "@/lib/voice";

const song = { video_id: "abcdefghijk", start: 5, title: "Tema sintético" };

function Controls() {
  const { prefs, setPrefs } = useVoice();
  const [open, setOpen] = useState(true);
  const [preview, setPreview] = useState(true);
  return (
    <main className="mx-auto max-w-sm space-y-4 p-4">
      <label className="flex gap-2">
        <input type="checkbox" checked={prefs.profileSongs} onChange={(e) => setPrefs({ profileSongs: e.target.checked })} />
        Tocar temas dos perfis
      </label>
      <button type="button" onClick={() => setOpen(false)}>Fechar perfil</button>
      {open && (
        <section aria-label="Cartão do perfil" className="relative h-40 rounded-xl bg-cocoa-2">
          <ThemeSong song={song} />
        </section>
      )}
      <button type="button" onClick={() => setPreview(false)}>Fechar prévia</button>
      {preview && (
        <section aria-label="Prévia manual" className="relative h-40 rounded-xl bg-cocoa-2">
          <ThemeSong song={song} autoplay={false} />
        </section>
      )}
    </main>
  );
}

const subscribe = () => () => {};

export default function ProfileSongFixture() {
  // Assim como no app autenticado, o provedor de voz monta só no navegador.
  const mounted = useSyncExternalStore(subscribe, () => true, () => false);
  return mounted ? <VoiceProvider><Controls /></VoiceProvider> : null;
}
