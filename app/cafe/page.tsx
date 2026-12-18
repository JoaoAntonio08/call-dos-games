import type { Metadata } from "next";
import { ErrorShell, GhostLink, PrimaryLink, Teapot } from "@/components/telas-erro";

/*
 * Easter egg: HTTP 418 "I'm a teapot", da RFC 2324 (o protocolo de cafeteira de 1998, uma piada de 1º de abril).
 * Quem pede café aqui (/cafe, /coffee, /418, /bule) descobre que o servidor é um bule de chá.
 */
export const metadata: Metadata = { title: "418 · Eu sou um bule de chá" };

export default function Cafe() {
  return (
    <ErrorShell
      code="418"
      title="Eu sou um bule de chá"
      text={
        <>
          Você pediu café, mas este servidor é um bule e se recusa a passar café. Isso é sério: está na <b className="text-oat/85">RFC 2324</b>, de 1998, como o
          erro <b className="text-oat/85">418</b>.
        </>
      }
      art={<Teapot />}
    >
      <PrimaryLink href="/app">Voltar para a turma</PrimaryLink>
      <GhostLink href="/">Página inicial</GhostLink>
    </ErrorShell>
  );
}
