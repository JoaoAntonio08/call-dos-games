"use client";

import { useEffect } from "react";
import { ErrorShell, GhostLink, LostBubble } from "@/components/telas-erro";

/** Algo quebrou ao montar a tela: oferece tentar de novo sem perder o resto do site. */
export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <ErrorShell
      code="500"
      title="Deu ruim aqui"
      text={
        <>
          Alguma coisa travou ao abrir esta tela. Tentar de novo costuma resolver.
          {error.digest && <span className="mt-2 block text-[12px] text-oat/35">Código para o suporte: {error.digest}</span>}
        </>
      }
      art={<LostBubble />}
    >
      <button type="button" onClick={reset} className="press rounded-[12px] bg-ember px-5 py-2.5 text-[14.5px] font-semibold text-white">
        Tentar de novo
      </button>
      <GhostLink href="/">Página inicial</GhostLink>
    </ErrorShell>
  );
}
