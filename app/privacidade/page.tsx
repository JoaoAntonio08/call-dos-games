import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Privacidade · Call dos Games",
  description: "O que o Call dos Games guarda, para quê, quem vê e como baixar ou apagar seus dados.",
};

/* Escrita para a turma ler: curta, sem juridiquês. Ao mudar o que o app guarda, atualize aqui. */
const UPDATED = "29 de novembro de 2026";

export default function PrivacidadePage() {
  return (
    <main className="min-h-full bg-cocoa-1">
      <header className="sticky top-0 z-20 border-b border-white/[0.05] bg-cocoa-1/85 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-[760px] items-center gap-3 px-4 sm:px-6">
          <Link href="/" className="flex items-center gap-2 font-display text-[17px] font-bold">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/icons/icon-192.png" alt="" className="size-7 rounded-[8px]" />
            <span className="hidden sm:inline">Call dos Games</span>
          </Link>
          <span className="hidden text-oat/25 sm:inline">/</span>
          <span className="text-[14px] font-semibold text-oat/70">Privacidade</span>
          <Link href="/app" className="btn-ember ml-auto inline-flex h-9 items-center px-4 text-[13.5px]">
            Abrir o app
          </Link>
        </div>
      </header>

      <article className="mx-auto max-w-[760px] px-4 pb-24 pt-10 text-[15.5px] leading-relaxed text-oat/80 sm:px-6 [&_h2]:mb-2 [&_h2]:mt-10 [&_h2]:font-display [&_h2]:text-[22px] [&_h2]:font-semibold [&_h2]:text-oat [&_li]:mt-1.5 [&_ul]:list-disc [&_ul]:pl-5">
        <h1 className="font-display text-[34px] font-semibold leading-tight text-oat">Privacidade</h1>
        <p className="mt-2 text-[13.5px] text-oat/45">Atualizada em {UPDATED}</p>
        <p className="mt-6">
          O Call dos Games é um app feito para uma turma de amigos, rodando num servidor próprio. Não tem anúncio e nada do que você faz aqui é
          vendido ou repassado para fazer propaganda. Esta página conta o que fica guardado e o que você pode fazer com isso.
        </p>

        <h2>O que fica guardado</h2>
        <ul>
          <li>
            <b className="text-oat">Conta:</b> nome de usuário, nome de exibição, e-mail, a senha (só embaralhada, ninguém consegue ler) e, se você
            entrar pelo Google, o identificador da sua conta Google.
          </li>
          <li>
            <b className="text-oat">Perfil:</b> foto, banner, bio, pronomes, cores, status, som de entrada e os enfeites que você escolheu.
          </li>
          <li>
            <b className="text-oat">O que você manda:</b> mensagens, arquivos, figurinhas, emojis, reações e recados de voz, nos servidores e nas
            conversas diretas.
          </li>
          <li>
            <b className="text-oat">Sessões:</b> quando você entrou e de qual aparelho (o nome do navegador ou do app), para você poder sair dos
            outros aparelhos.
          </li>
          <li>
            <b className="text-oat">Uso:</b> tempo em call, tempo transmitindo e assistindo e partidas dos minigames, para as conquistas e a
            retrospectiva.
          </li>
          <li>
            <b className="text-oat">Jogos:</b> se você ligar a Steam, o seu ID da Steam. No app de Windows, se você deixar, o nome do jogo aberto
            (o app compara com uma lista de jogos e só manda o nome do jogo, nada da sua lista de programas).
          </li>
        </ul>

        <h2>O que não fica guardado</h2>
        <ul>
          <li>A voz e o vídeo das calls não são gravados no servidor. Eles passam pelo servidor de voz só para chegar em quem está na call.</li>
          <li>
            Os clipes guardam os últimos segundos da call só no seu aparelho, e só viram arquivo quando alguém aperta para clipar. O clipe de risada
            só acontece se todo mundo na call tiver ligado a opção.
          </li>
          <li>Buscas de GIF passam pelo nosso servidor e vão para o GIPHY sem nada que identifique você.</li>
        </ul>

        <h2>Quem vê o quê</h2>
        <ul>
          <li>Seu perfil, status e o jogo que você está jogando aparecem para quem divide um servidor, uma conversa ou uma amizade com você.</li>
          <li>Mensagens de um canal aparecem para quem pode ver aquele canal. Conversas diretas, só para quem está nelas.</li>
          <li>No modo invisível você aparece offline, e ninguém vê por onde você está conectado.</li>
          <li>Quem cuida do servidor tem acesso técnico ao banco de dados, como em qualquer serviço. Isso só é usado para manter o app funcionando.</li>
        </ul>

        <h2>Seus direitos</h2>
        <ul>
          <li>
            <b className="text-oat">Baixar seus dados:</b> em Configurações › Conta › Baixar meus dados você recebe um arquivo com seu perfil,
            servidores, amizades, mensagens que mandou, figurinhas e emojis.
          </li>
          <li>
            <b className="text-oat">Corrigir:</b> quase tudo do perfil dá para mudar em Configurações a qualquer momento.
          </li>
          <li>
            <b className="text-oat">Apagar a conta:</b> em Configurações › Conta › Apagar conta. O perfil, as amizades, as sessões, a coleção de
            figurinhas e emojis e a foto, o banner e o som de entrada são apagados na hora. As mensagens que você mandou continuam nas conversas,
            sem seu nome, para não deixar buraco na conversa dos outros. Se quiser que elas sumam também, apague antes ou fale com quem cuida do
            servidor.
          </li>
        </ul>

        <h2>Por quanto tempo</h2>
        <p>Tudo fica guardado enquanto a conta existir. Mensagens temporárias somem no prazo que foi escolhido, e recados de voz somem quando vencem.</p>

        <h2>Dúvidas</h2>
        <p>
          Fale com quem cuida do servidor da sua turma, ou abra uma conversa no{" "}
          <a href="https://github.com/JoaoAntonio08/call-dos-games/issues" className="font-semibold text-ember-2 hover:underline">
            repositório do projeto
          </a>
          .
        </p>
      </article>
    </main>
  );
}
