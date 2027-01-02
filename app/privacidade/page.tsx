import type { Metadata } from "next";
import Link from "next/link";
import { CONTACT_EMAIL } from "@/lib/contato";

export const metadata: Metadata = {
  title: "Privacidade · Call dos Games",
  description: "O que o Call dos Games guarda, para quê, quem vê e como baixar ou apagar seus dados.",
};

/* Escrita para a turma ler: curta, sem juridiquês. Ao mudar o que o app guarda, atualize aqui. */
const UPDATED = "2 de janeiro de 2027";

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

        <h2>Quem responde por isso</h2>
        <p>
          O app é feito pela Kairós Interactive. O servidor onde os dados ficam é cuidado por uma pessoa da turma. Para qualquer pedido, dúvida ou
          problema com seus dados, escreva para{" "}
          <a href={`mailto:${CONTACT_EMAIL}`} className="break-words font-semibold text-ember-2 hover:underline">
            {CONTACT_EMAIL}
          </a>
          .
        </p>

        <h2>O que fica guardado, e para quê</h2>
        <ul>
          <li>
            <b className="text-oat">Conta:</b> nome de usuário, nome de exibição, e-mail, a senha (só embaralhada, ninguém consegue ler) e, se você entrar pelo Google, o identificador da sua conta Google. Serve para você entrar e recuperar o acesso.
          </li>
          <li>
            <b className="text-oat">Perfil:</b> foto, banner, bio, pronomes, cores, status, som de entrada, música do perfil, enfeites e o perfil diferente que você montar em cada servidor.
          </li>
          <li>
            <b className="text-oat">O que você manda:</b> mensagens, arquivos, figurinhas, emojis, reações, votos, mensagens agendadas, o que você publica na Loja e recados de voz.
          </li>
          <li>
            <b className="text-oat">Só seu:</b> anotações sobre pessoas, mensagens salvas, GIFs favoritos e conversas fixadas. As outras pessoas não veem.
          </li>
          <li>
            <b className="text-oat">Sessões:</b> quando você entrou, o último uso e de qual aparelho (o nome do navegador ou do app), para você poder sair dos outros aparelhos.
          </li>
          <li>
            <b className="text-oat">Uso:</b> tempo em call, transmitindo e assistindo, minigames, presença em eventos, músicas que você pôs para tocar na call, selos, o time do Fantasy e, no Palpitão, seus palpites e as fichas de brincadeira. Serve para as conquistas, a retrospectiva e os placares.
          </li>
          <li>
            <b className="text-oat">Jogos:</b> no app de Windows, só depois que você deixar, o nome do jogo aberto. O app compara com uma lista de jogos e nunca manda sua lista de programas. Os jogos recentes ficam guardados para mostrar “Jogos em comum” aos amigos: desligue em Configurações e a lista é apagada. Se você ligar a Steam, guardamos o seu ID de lá.
          </li>
          <li>
            <b className="text-oat">Música:</b> no app de Windows, só depois que você deixar, o nome da música que está tocando. Se você ligar o Spotify, guardamos a autorização dele, criptografada. A música aparece na hora e não vira histórico.
          </li>
          <li>
            <b className="text-oat">Músicas que você ouviu nas calls:</b> só se você ligar a contagem, que vem desligada. Aparece na sua retrospectiva, para mais ninguém, e desligar apaga tudo.
          </li>
          <li>
            <b className="text-oat">Aniversário:</b> só dia e mês, se você quiser contar, e só nos servidores que você escolher.
          </li>
          <li>
            <b className="text-oat">Avisos:</b> se você ligar os avisos com o app fechado, o endereço de aviso do seu aparelho e o que você escolheu receber.
          </li>
          <li>
            <b className="text-oat">Seu aceite:</b> qual versão da tela de entrada você aceitou e quando, e se deixa sua voz e sua tela entrarem nos clipes.
          </li>
          <li>
            <b className="text-oat">Cuidado do servidor:</b> castigos, banimentos, pedidos de entrada e o registro do que os admins fizeram ou o filtro automático barrou. Só os admins daquele servidor veem.
          </li>
        </ul>

        <h2>O que não fica guardado</h2>
        <ul>
          <li>A voz e o vídeo das calls não são gravados no servidor. Eles passam pelo servidor de voz só para chegar em quem está na call.</li>
          <li>
            Os clipes guardam os últimos 40 segundos da call só no aparelho de cada pessoa. Viram arquivo no chat quando alguém na call aperta para
            clipar, ou sozinhos no clipe de risada.
          </li>
          <li>
            No clipe só entram a voz e a tela de quem deixou. A opção já vem ligada na tela de entrada, onde dá para desligar antes de aceitar, e depois
            em Configurações › Voz e vídeo › Clipes. Quem desliga fica de fora, e o clipe dos outros sai sem essa pessoa. Ainda assim, a sua voz pode
            aparecer ao fundo se alguém estiver usando caixa de som perto do microfone.
          </li>
          <li>
            O clipe de risada sai sozinho quando duas pessoas que deixaram riem juntas. Para perceber a risada, o app ouve o seu microfone no seu
            aparelho, e esse áudio não sai dele.
          </li>
          <li>Não usamos rastreador nem serviço que mede o que você faz, e seus dados não vão para inteligência artificial.</li>
        </ul>

        <h2>Quem vê o quê</h2>
        <ul>
          <li>Seu perfil, status, jogo e música aparecem para quem divide um servidor, uma conversa ou uma amizade com você.</li>
          <li>Mensagens de um canal aparecem para quem pode ver aquele canal. Conversas diretas, só para quem está nelas.</li>
          <li>Fotos de perfil, banners, emojis e figurinhas abrem para quem tiver o endereço da imagem, sem precisar entrar.</li>
          <li>No modo invisível você aparece offline, e ninguém vê por onde você está conectado.</li>
          <li>Quem cuida do servidor tem acesso técnico ao banco de dados, como em qualquer serviço. Isso só é usado para manter o app funcionando.</li>
        </ul>

        <h2>Serviços de fora</h2>
        <p>Alguns recursos usam outras empresas, que podem guardar dados fora do Brasil e seguem as regras delas:</p>
        <ul>
          <li>
            <b className="text-oat">Cloudflare:</b> protege o site e vê o endereço de internet (IP) de quem acessa.
          </li>
          <li>
            <b className="text-oat">Google:</b> o botão de entrar com o Google, e os vídeos do YouTube, que carregam direto de lá.
          </li>
          <li>
            <b className="text-oat">Resend:</b> recebe seu e-mail só para enviar o link de senha nova.
          </li>
          <li>
            <b className="text-oat">LiveKit:</b> leva a voz e o vídeo das calls. Pode rodar no nosso servidor ou no da empresa, conforme quem hospeda.
          </li>
          <li>
            <b className="text-oat">GIPHY:</b> a busca de GIF passa pelo nosso servidor sem dizer quem é você, mas a imagem do GIF carrega direto do GIPHY, que vê o seu IP.
          </li>
          <li>
            <b className="text-oat">Steam e Spotify:</b> só se você ligar, para mostrar seu jogo ou sua música.
          </li>
          <li>
            <b className="text-oat">Discord:</b> em canal ligado ao Discord, o que você escreve vai para lá com seu nome e sua foto, e na call ligada a sua voz também passa. Esses canais têm um selo “Discord” no topo.
          </li>
          <li>
            <b className="text-oat">Links no chat:</b> vídeos do Instagram, TikTok e Spotify só carregam depois que você aperta o play.
          </li>
          <li>
            <b className="text-oat">Mapas:</b> o mapa do minijogo carrega imagens da Esri, que vê o seu IP.
          </li>
          <li>
            <b className="text-oat">Avisos no aparelho:</b> passam, embaralhados, pelo serviço do seu navegador (Google, Mozilla, Microsoft ou Apple).
          </li>
          <li>
            <b className="text-oat">Legenda ao vivo:</b> vem desligada. Se você ligar, quem transcreve é o seu navegador, e alguns mandam o áudio para a empresa que faz o navegador.
          </li>
        </ul>

        <h2>Seus direitos</h2>
        <ul>
          <li>
            <b className="text-oat">Baixar seus dados:</b> em Configurações › Conta › Baixar meus dados, num arquivo só.
          </li>
          <li>
            <b className="text-oat">Corrigir:</b> quase tudo do perfil dá para mudar em Configurações a qualquer momento.
          </li>
          <li>
            <b className="text-oat">Voltar atrás:</b> jogo, música, Steam, Spotify, aniversário, avisos, legenda e a sua voz nos clipes podem ser desligados quando você
            quiser.
          </li>
          <li>
            <b className="text-oat">Apagar a conta:</b> em Configurações › Conta › Apagar conta. O perfil, as amizades, as sessões e a coleção saem do
            app na hora. As mensagens que você mandou continuam nas conversas, sem seu nome, para não deixar buraco na conversa dos outros. Se quiser
            que elas sumam também, ou que a gente confira se sobrou algum arquivo seu no servidor, é só escrever.
          </li>
          <li>
            Para qualquer outro pedido, ou para reclamar, use o e-mail abaixo. Você também pode procurar a ANPD, que cuida da proteção de dados no
            Brasil.
          </li>
        </ul>

        <h2>Por quanto tempo</h2>
        <ul>
          <li>A conta, o perfil e as mensagens ficam enquanto a conta existir, ou até você apagar.</li>
          <li>Mensagens temporárias somem no prazo escolhido, e recados de voz somem em 7 dias.</li>
          <li>O histórico de músicas da call some em 400 dias.</li>
          <li>O servidor guarda cópias de segurança por até 14 dias, então algo que você apagou ainda pode existir nelas por esse tempo.</li>
        </ul>

        <h2>Contato</h2>
        <p>
          Escreva para{" "}
          <a href={`mailto:${CONTACT_EMAIL}`} className="break-words font-semibold text-ember-2 hover:underline">
            {CONTACT_EMAIL}
          </a>
          . Não mande sua senha: ninguém vai pedir.
        </p>
        <p className="mt-3">Quando esta página mudar de um jeito importante, a tela de entrada aparece de novo para você ler e aceitar.</p>
      </article>
    </main>
  );
}
