import type { Metadata } from "next";
import { ErrorShell, GhostLink, LostBubble, PrimaryLink, TeapotHint } from "@/components/telas-erro";

export const metadata: Metadata = { title: "Página não encontrada · Call dos Games" };

export default function NotFound() {
  return (
    <ErrorShell
      code="404"
      title="Essa sala está vazia"
      text="O link pode estar quebrado, o convite pode ter expirado ou o canal foi apagado. Acontece até com quem chega cedo."
      art={<LostBubble />}
    >
      <TeapotHint />
      <PrimaryLink href="/app">Abrir o app</PrimaryLink>
      <GhostLink href="/">Página inicial</GhostLink>
    </ErrorShell>
  );
}
