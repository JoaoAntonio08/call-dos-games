"use client";

import "./globals.css";
import { display, sans } from "@/lib/fonts";
import { ErrorShell, GhostLink, LostBubble } from "@/components/telas-erro";

/** Falha no próprio esqueleto do site (layout raiz): desenha a página inteira sozinha. */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="pt-BR" className={`${display.variable} ${sans.variable} h-full`}>
      <body className="flex min-h-full flex-col">
        <ErrorShell
          code="500"
          title="O site tropeçou"
          text={
            <>
              Algo deu errado antes de a página carregar. Tente de novo em alguns segundos.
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
      </body>
    </html>
  );
}
