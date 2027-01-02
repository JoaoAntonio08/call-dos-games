"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { API_READY } from "@/lib/api";
import { dropPush } from "@/lib/push";
import { bootstrap, useStore } from "@/lib/store";
import { ApiPending } from "@/components/api-pending";
import { VoiceProvider } from "@/lib/voice";
import { needsConsent } from "@/lib/consentimento";
import { Consentimento } from "./consentimento";
import { Shell } from "./shell";
import { ScreenGuard } from "./screen-guard";
import { Intro } from "./intro";

const LAMP_LINES = ["Acendendo o abajur…", "Ajeitando as almofadas…", "Esquentando a pipoca…", "Chamando a turma…"];

export function AppRoot() {
  const phase = useStore((s) => s.phase);
  const ask = useStore((s) => needsConsent(s.me));
  const router = useRouter();
  const path = usePathname();

  useEffect(() => {
    if (!API_READY) return;
    void bootstrap();
    const onLogout = () => {
      void dropPush(); // sessão encerrada em outro aparelho ou vencida
      useStore.setState({ phase: "anon" });
    };
    window.addEventListener("cdg:logout", onLogout);
    return () => window.removeEventListener("cdg:logout", onLogout);
  }, []);

  // o app de Windows pede para abrir links do próprio site aqui dentro (sem recarregar e sem derrubar a call)
  useEffect(() => {
    const w = window as unknown as { __cdgOpen?: (p: string) => void };
    w.__cdgOpen = (p: string) => router.push(p);
    return () => {
      delete w.__cdgOpen;
    };
  }, [router]);

  useEffect(() => {
    if (API_READY && phase === "anon") router.replace(`/entrar?next=${encodeURIComponent(path)}`);
  }, [phase, router, path]);

  if (!API_READY) return <ApiPending />;
  // a animação de entrada fica no mesmo lugar da árvore nas duas telas: não corta quando o app termina de carregar
  if (phase !== "ready") {
    return withIntro(
      <main className="grid min-h-svh flex-1 place-items-center bg-cocoa-1">
        <div className="text-center">
          <p className="font-display-wonk text-[34px] text-oat">{LAMP_LINES[0]}</p>
          <p className="mt-3 text-[13px] text-oat/40">Se demorar, o servidor da turma pode estar dormindo.</p>
        </div>
      </main>,
    );
  }

  if (ask) return withIntro(<Consentimento />);

  return withIntro(
    <VoiceProvider>
      {/* última rede: um erro na casca não derruba a call */}
      <ScreenGuard resetKey={path}>
        <Shell />
      </ScreenGuard>
    </VoiceProvider>,
  );
}

function withIntro(content: React.ReactNode) {
  return (
    <>
      {content}
      <Intro />
    </>
  );
}
