"use client";

// Tela de entrada: o que o app guarda e o que pode parecer invasivo, antes de usar. Aparece uma vez por conta (e de
// novo se PRIVACY_VERSION subir). Enquanto não aceita, o resto do app nem é montado: nada de microfone, jogo ou clipe.
import { useState } from "react";
import { Database, Ear, Globe, Scissors, ShieldCheck, ToggleLeft } from "lucide-react";
import { api, errorText } from "@/lib/api";
import { PRIVACY_VERSION } from "@/lib/consentimento";
import { CONTACT_EMAIL } from "@/lib/contato";
import { logout, useStore } from "@/lib/store";
import type { Me } from "@/lib/types";
import { FormError, Toggle } from "./bits";

const BLOCKS: { icon: React.ReactNode; title: string; items: [string, string][] }[] = [
  {
    icon: <Database />,
    title: "O que fica guardado",
    items: [
      ["Conta e perfil", "nome, e-mail, senha embaralhada, foto e o que você puser no perfil."],
      ["O que você manda", "mensagens, arquivos, reações e recados de voz."],
      ["Uso", "tempo em call e em live, minigames, eventos e as músicas que você põe para tocar. Serve para conquistas e retrospectiva."],
      ["Aparelhos", "quando e de onde você entrou, para você poder sair dos outros."],
    ],
  },
  {
    icon: <Ear />,
    title: "O que pode parecer invasivo",
    items: [
      ["Discord", "em canal ligado ao Discord, o que você escreve e fala também vai para lá."],
      ["Quem cuida do servidor", "tem acesso técnico ao banco de dados. É usado só para manter o app funcionando."],
    ],
  },
  {
    icon: <ToggleLeft />,
    title: "Só se você deixar",
    items: [["Desligado até você ligar ou aceitar", "o jogo aberto e a música no PC, Steam, Spotify, aniversário, avisos e legenda ao vivo."]],
  },
  {
    icon: <Globe />,
    title: "Empresas de fora",
    items: [["Seu endereço de internet (IP)", "aparece para a Cloudflare, que protege o site, e para Google, YouTube e GIPHY quando você usa algo deles. O LiveKit leva a voz e o vídeo das calls."]],
  },
];

export function Consentimento() {
  const name = useStore((s) => s.me?.display_name);
  const [laugh, setLaugh] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const accept = async () => {
    setBusy(true);
    setError("");
    try {
      const me = await api<Me>("/me/privacidade", { json: { version: PRIVACY_VERSION, laugh_ok: laugh } });
      useStore.setState({ me });
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  };
  return (
    <main className="fixed inset-0 z-10 flex flex-col bg-cocoa-1">
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-[680px] px-5 pb-8 pt-8 sm:pt-10">
          <ShieldCheck className="size-8 text-ember-2" aria-hidden />
          <h1 className="mt-3 font-display text-[30px] font-semibold leading-tight sm:text-[36px]">Antes de entrar{name ? `, ${name}` : ""}</h1>
          <p className="mt-2 max-w-[54ch] text-[15px] leading-relaxed text-oat/65">
            Isto é o que o Call dos Games guarda e usa. Não tem anúncio nem rastreador, nada é vendido, e o servidor não grava as calls.
          </p>

          {/* em cima de tudo: já vem ligado, então ninguém pode aceitar sem ter visto */}
          <section className="mt-6 rounded-[16px] bg-cocoa-3 p-4 sm:p-5">
            <div className="flex items-start gap-4">
              <Scissors className="mt-0.5 hidden size-5 shrink-0 text-ember-2 sm:block" aria-hidden />
              <div className="min-w-0 flex-1">
                <h2 className="text-[15.5px] font-semibold">Sua voz e sua tela nos clipes</h2>
                <p className="mt-1 text-[13.5px] leading-relaxed text-oat/65">
                  O app de cada pessoa na call guarda os últimos 40 segundos no aparelho dela. Qualquer um pode salvar esse trecho no chat, e quando duas
                  pessoas riem juntas ele é salvo sozinho. Para perceber a risada, o app ouve o seu microfone aqui no seu aparelho.
                </p>
                <p className="mt-2 text-[13px] text-oat/50">Já vem ligado. Não quer ser gravado? Desligue, e os clipes saem sem você. Dá para mudar depois em Configurações › Voz e vídeo › Clipes.</p>
              </div>
              <Toggle checked={laugh} onChange={setLaugh} label="Sua voz e sua tela nos clipes" />
            </div>
          </section>

          {BLOCKS.map((b) => (
            <section key={b.title} className="mt-8">
              <h2 className="flex items-center gap-2.5 font-display text-[19px] font-semibold [&_svg]:size-[18px] [&_svg]:text-oat/50">
                {b.icon}
                {b.title}
              </h2>
              <dl className="mt-2 space-y-2 text-[14px] leading-relaxed sm:pl-[28px]">
                {b.items.map(([t, d]) => (
                  <div key={t}>
                    <dt className="inline font-semibold text-oat">{t}: </dt>
                    <dd className="inline text-oat/65">{d}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}

          <p className="mt-6 text-[13.5px] leading-relaxed text-oat/55">
            Você pode baixar seus dados ou apagar a conta quando quiser, em Configurações › Conta. Tudo em detalhes na{" "}
            <a href="/privacidade" target="_blank" rel="noreferrer" className="font-semibold text-ember-2 hover:underline">
              Política de privacidade
            </a>
            . Não quer aceitar e quer seus dados ou a conta apagada? Escreva para{" "}
            <a href={`mailto:${CONTACT_EMAIL}`} className="break-words font-semibold text-ember-2 hover:underline">
              {CONTACT_EMAIL}
            </a>
            .
          </p>
        </div>
      </div>
      <footer className="shrink-0 border-t border-white/[0.06] bg-cocoa-2 px-5 pb-[max(12px,env(safe-area-inset-bottom))] pt-3">
        <div className="mx-auto max-w-[680px]">
          <FormError>{error}</FormError>
          <div className="flex items-center justify-between gap-3">
            <button type="button" onClick={() => void logout()} disabled={busy} className="btn-quiet h-11 px-4 text-[14px]">
              Não aceito
            </button>
            <button type="button" onClick={() => void accept()} disabled={busy} className="btn-ember h-11 px-5 text-[14.5px]">
              {busy ? "Só um instante…" : laugh ? "Aceitar tudo e entrar" : "Aceitar e entrar"}
            </button>
          </div>
        </div>
      </footer>
    </main>
  );
}
