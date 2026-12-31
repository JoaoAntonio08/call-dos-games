import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Por que mudar · Call dos Games",
  description: "O que uma turma pequena ganha no Call dos Games, o que ainda é melhor no Discord e como fazer a mudança.",
};

/* Só entra aqui o que o app faz de verdade. A coluna do Discord fica: quem compara de forma honesta decide melhor. */
const GAINS: [string, string][] = [
  ["Minigames que começam na call", "Impostor, Truco, Poker, Stop, Adivinhe a música e mais sete. Ninguém instala nada nem manda link: abriu, a turma já está dentro."],
  ["A noite da turma tem hora marcada", "O app lembra todo mundo, abre a call com o vídeo ou a música pronta e guarda quem veio."],
  ["Ele lembra do que vocês viveram", "Hall da Fama, linha do tempo de cada pessoa e uma retrospectiva todo mês, com as músicas que não saíram da call."],
  ["Fantasy e Palpitão só entre vocês", "Escalação de futebol e palpites sobre qualquer coisa, com placar da casa. Sem dinheiro no meio."],
  ["Os enfeites não custam nada", "Moldura, banner, tema e cor do nome vêm de jogar e aparecer, não de assinatura."],
  ["O código é aberto", "Dá para ler o que o app faz e pedir mudança para quem escreve."],
];
const THEIRS = [
  "Comunidade grande e pública. Aqui a casa é feita para uma turma que se conhece.",
  "Milhares de bots prontos.",
  "App para iPhone. Aqui, no iPhone, é pelo navegador.",
  "Todo mundo já tem conta lá. Aqui cada um cria a sua.",
];

export default function MudarPage() {
  return (
    <main className="min-h-full bg-cocoa-1">
      <header className="mx-auto flex h-16 max-w-[1080px] items-center px-5 sm:px-8">
        <Link href="/" className="flex items-center gap-2 font-display text-[17px] font-bold">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icons/icon-192.png" alt="" className="size-7 rounded-[8px]" />
          Call dos Games
        </Link>
        <Link href="/app" className="btn-ember ml-auto inline-flex h-9 items-center px-4 text-[13.5px]">
          Abrir o app
        </Link>
      </header>
      <div className="mx-auto max-w-[1080px] px-5 pb-24 pt-14 sm:px-8 sm:pt-20">
        <h1 className="max-w-[12ch] font-display text-[clamp(46px,9vw,104px)] font-extrabold leading-[0.88] tracking-[-0.03em]">Por que mudar?</h1>
        <p className="mt-6 max-w-[54ch] text-[18px] leading-relaxed text-oat/70">
          Talvez nem precise. Se o Discord dá conta, fique. Mas se vocês são meia dúzia num servidor feito para milhares, vale conhecer uma casa do tamanho da turma.
        </p>

        <dl className="mt-16 border-t border-oat/10">
          {GAINS.map(([title, text]) => (
            <div key={title} className="grid gap-x-10 gap-y-1.5 border-b border-oat/10 py-7 md:grid-cols-[1fr_1.15fr]">
              <dt className="font-display text-[25px] font-semibold leading-[1.1] [text-wrap:balance]">{title}</dt>
              <dd className="max-w-[52ch] text-[16px] leading-relaxed text-oat/65">{text}</dd>
            </div>
          ))}
        </dl>

        <section className="mt-16 grid gap-10 rounded-[24px] bg-[#f3ead9] p-7 text-[#1c1712] sm:p-10 md:grid-cols-[0.8fr_1.2fr]">
          <h2 className="font-display text-[clamp(30px,4vw,44px)] font-bold leading-[1]">O que ainda é melhor lá</h2>
          <ul className="space-y-3.5 text-[16.5px] font-medium leading-snug">
            {THEIRS.map((t) => (
              <li key={t} className="border-l-[3px] border-[#d5401f] pl-4">
                {t}
              </li>
            ))}
          </ul>
        </section>

        <section className="mt-16">
          <h2 className="font-display text-[clamp(30px,4vw,44px)] font-bold leading-[1]">A mudança, na prática</h2>
          <ol className="mt-7 grid gap-8 md:grid-cols-3">
            {[
              ["Traga a planta", "Gere o modelo do servidor no Discord e cole o link aqui. Os canais nascem com os mesmos nomes. As mensagens continuam lá."],
              ["Marque a noite", "Uma data só para todo mundo chegar junto. Quem vem ganha o selo de Fundador da casa."],
              ["Deixe a ponte ligada", "Se quem hospeda ligou o bot, o canal daqui e o de lá conversam. Quem demorar não perde o papo."],
            ].map(([title, text], i) => (
              <li key={title}>
                <span className="font-display text-[56px] font-extrabold leading-none text-honey">{i + 1}</span>
                <h3 className="mt-2 text-[18px] font-semibold">{title}</h3>
                <p className="mt-1 text-[15px] leading-relaxed text-oat/60">{text}</p>
              </li>
            ))}
          </ol>
          <div className="mt-10 flex flex-wrap items-center gap-4">
            <Link href="/app" className="btn-ember px-6 py-3.5 text-[16px]">
              Começar a mudança
            </Link>
            <p className="text-[14px] text-oat/50">No app: botão de adicionar servidor, depois “Já tenho um no Discord”.</p>
          </div>
        </section>
      </div>
    </main>
  );
}
