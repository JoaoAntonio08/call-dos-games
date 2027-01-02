/**
 * Novidades do Call dos Games, versão por versão, escritas para a turma (nada de detalhe de servidor).
 * A página /novidades e o aviso "O que mudou" dentro do app leem daqui.
 *
 * Para uma versão nova: ponha no TOPO da lista. `scene` escolhe o banner animado; `demo` põe uma
 * animaçãozinha no item; `media` aceita print ou GIF de verdade (arquivo em /public/novidades/).
 */

export type Scene = "cuidado" | "jogos" | "conquistas" | "servidor" | "radio" | "ponte" | "desktop";
export type Tag = "novo" | "melhorou" | "corrigido";
export type Demo = "impostor" | "forca" | "quina" | "mapa" | "musica" | "risada" | "recado" | "retro" | "placa" | "qualidade" | "eq";

export interface ChangeItem {
  /** não aparece mais na tela (ficou só nas entradas antigas) */
  emoji?: string;
  title: string;
  text: string;
  demo?: Demo;
  media?: { src: string; alt: string; kind: "image" | "video" };
}

export interface Release {
  version: string;
  /** AAAA-MM-DD */
  date: string;
  title: string;
  summary: string;
  scene: Scene;
  groups: { tag: Tag; items: ChangeItem[] }[];
}

export const TAG_LABEL: Record<Tag, string> = { novo: "Novidades", melhorou: "Melhorias", corrigido: "Correções" };

export const RELEASES: Release[] = [
  {
    version: "3.3.0",
    date: "2026-12-31",
    title: "Casa cheia",
    summary: "Mascote do servidor, Palpitão com fichas de brincadeira, retrospectiva em cards, esteira de minijogos e um ano inteiro de eventos. E para quem ainda tem a turma no Discord, a mudança ficou fácil.",
    scene: "servidor",
    groups: [
      {
        tag: "novo",
        items: [
          { title: "Mascote do servidor", text: "Transforme uma foto no bicho da turma. Ele recebe quem chega, dança na call e dorme quando todo mundo sai." },
          { title: "Palpitão", text: "Faça uma pergunta e a turma põe fichas na resposta. Quem acerta divide o bolo. Ficha não vale dinheiro." },
          { title: "Retrospectiva em cards", text: "A da turma começa pelas músicas que não saíram da call. A sua só você vê, e vira imagem se quiser mostrar.", demo: "retro" },
          { title: "As que você mais ouviu", text: "Ligue em Notificações para o app contar as músicas que você ouve nas calls. Vem desligado, e desligar apaga tudo." },
          { title: "Esteira de minijogos", text: "Os doze jogos passam numa esteira na call. Prefere a lista? Ela continua lá." },
          { title: "Eventos de 2027", text: "Cenas próprias para as datas do ano, de abelhas a dragões. Cada um pode desligar as que não quiser, e o que ganhar é seu para sempre." },
          { title: "Mudança do Discord", text: "Ao criar um servidor, escolha “Já tenho um no Discord”: os canais vêm junto, a primeira noite fica marcada e o convite sai pronto para colar." },
          { title: "Selo de Fundador", text: "Quem fica na call na Noite da Mudança ganha um selo daquele servidor. Acontece uma vez só." },
          { title: "Banner em pontos ou letras", text: "Dois estilos novos, desenhados a partir da sua própria imagem." },
          { title: "Três conquistas em destaque", text: "Escolha até três para mostrar no perfil, por escrito ou só a insígnia." },
          { title: "Modo lento", text: "Quem administra pode definir uma espera entre mensagens em cada canal." },
          { title: "Player de áudio", text: "Áudio no chat agora toca ali mesmo, com velocidade e volume." },
        ],
      },
      {
        tag: "melhorou",
        items: [
          { title: "Clipes com quem quer", text: "O clipe de risada já vem ligado, e no clipe só entram a voz e a tela de quem aceitou. Quem não quer fica de fora sem travar os outros. Mude na call, em Mais." },
          { title: "Live mais leve", text: "Assistir à tela de alguém pesa bem menos no computador." },
          { title: "Conquistas e Equipar", text: "A coleção ganhou filtro e busca, e você vê o perfil mudando enquanto escolhe os enfeites." },
          { title: "Aviso do celular", text: "Foto de quem mandou e botões para abrir ou silenciar." },
          { title: "Tela de membros", text: "Uma linha por pessoa, com as ações num menu só." },
          { title: "Privacidade", text: "Jogo e música no app de Windows só aparecem depois que você deixar. Ao entrar, uma tela mostra o que o app guarda e pede o seu aceite." },
        ],
      },
      {
        tag: "corrigido",
        items: [{ title: "Tag do servidor", text: "Salvar a tag e outros textos com acento não dá mais erro." }],
      },
    ],
  },
  {
    version: "3.2.0",
    date: "2026-12-27",
    title: "Perto da turma",
    summary: "Mensagem que chega com o app fechado, silêncio com hora para acabar, mensagens salvas e encaminhadas, conversa fixada, GIF favorito e jogos em comum. E as datas ganharam caçada, gorro, trote e selo.",
    scene: "servidor",
    groups: [
      {
        tag: "novo",
        items: [
          { title: "Mensagem com o app fechado", text: "Conversa privada e menção chegam no aparelho mesmo com o Call dos Games fechado, no navegador ou no app instalado por ele. Várias seguidas viram um aviso só, e dá para esconder o texto." },
          { title: "Silenciar por um tempo", text: "Silencie um canal, um servidor ou uma conversa por 1 hora, 8 horas, até amanhã ou sempre." },
          { title: "Vídeo e música no chat", text: "Links do YouTube, Instagram, TikTok e Spotify tocam dentro da conversa, só depois do clique. Quer mandar só o link? Escreva entre < e >." },
          { title: "Mensagens salvas", text: "Guarde uma mensagem para ver depois. A lista fica em Salvas, na tela inicial, e só você vê." },
          { title: "Encaminhar", text: "Mande uma mensagem para outro canal ou conversa, com um comentário se quiser. O que é dito em canal só para alguns cargos não sai de lá." },
          { title: "Conversa fixada", text: "Deixe as conversas mais importantes sempre no topo da lista." },
          { title: "Anotação no perfil", text: "Escreva um lembrete no perfil de alguém. Só você lê." },
          { title: "GIFs favoritos", text: "Toque na estrela de um GIF, no chat ou na busca, para achar rápido depois." },
          { title: "Jogos em comum", text: "O perfil de um amigo mostra os jogos que vocês dois já abriram. Não quer? Desligue em Notificações e a sua lista é apagada." },
          { title: "Amigo jogando", text: "Um aviso quando um amigo começa um jogo no PC. Dá para desligar, dos dois lados." },
          { title: "Caçada das datas", text: "Em cada data especial tem um item escondido no app. Quem acha ganha uma placa, e a turma fica sabendo." },
          { title: "Brincadeiras de data", text: "Gorro na foto de quem está na call no Natal e nomes trocados no 1º de abril, só na sua tela e com botão de desfazer." },
          { title: "Selo de participação", text: "Fique 10 minutos na call com alguém durante uma data especial e ganhe o selo dela, guardado no seu perfil." },
          { title: "Aparelhos conectados", text: "Veja onde a sua conta está aberta e desconecte o que não for seu." },
          { title: "Tela Canais", text: "Quem administra arruma canais e categorias num lugar só, arrastando." },
        ],
      },
      {
        tag: "melhorou",
        items: [
          { title: "Mais leve", text: "Perfis e enfeites gastam bem menos do computador." },
          { title: "Listas, datas e cores", text: "Os seletores do app agora têm a nossa cara, no PC e no celular." },
          { title: "Datas especiais", text: "O calendário se repete todo ano, e as cores do evento aparecem no app inteiro." },
        ],
      },
      {
        tag: "corrigido",
        items: [
          { title: "Avisos no celular", text: "Os avisos voltaram a aparecer no celular com o app aberto." },
          { title: "Cartão do perfil", text: "A opção de cartão inteiro agora cobre o cartão inteiro." },
          { title: "Selo da conquista secreta", text: "Com o selo ao lado do nome, a placa da mesma conquista não fica mais fixa no perfil: ela abre ao passar o mouse ou tocar no selo." },
          { title: "Faixa do evento no celular", text: "O nome da data não quebra mais em três linhas." },
        ],
      },
    ],
  },
  {
    version: "3.1.0",
    date: "2026-12-27",
    title: "Cada servidor com a sua cara",
    summary: "Servidores com categorias, guia de boas-vindas e atalhos do seu jeito. Perfil com tema musical, temas da loja que mudam o app inteiro, conquistas secretas de verdade e eventos temáticos, com aniversário da turma e tudo.",
    scene: "servidor",
    groups: [
      {
        tag: "novo",
        items: [
          { title: "Categorias de canais", text: "Separe os canais em seções, como Boas-vindas, Conversa e Calls. Quem administra arrasta para arrumar; cada um recolhe as categorias só para si." },
          { title: "Guia do servidor", text: "Perguntas que dão cargos (cor favorita, que avisos quer receber, de onde você é) e um Conferir canais para esconder o que não te interessa. Quem chega vê o guia em passos. Tem um modelo pronto para começar." },
          { title: "Atalhos do topo do seu jeito", text: "Não usa o Fantasy? Esconda. Quem administra escolhe a ordem e o que aparece no topo da lateral." },
          { title: "Avisos de call e de minijogo", text: "Quando a turma abre uma call ou começa um minijogo, aparece um aviso com o botão de entrar. Com a opção ligada, o aviso chega até com o app fechado, no PC e no celular." },
          { title: "Perfil com tema musical", text: "O cartão do perfil pode ficar inteiro na cor, com a imagem no fundo ou transparente. E dá para pôr uma música que toca quando alguém abre o seu perfil (quem não quiser ouvir desliga)." },
          { title: "Temas que mudam o app inteiro", text: "Os temas da loja agora trocam as cores do app, a imagem de fundo, os cantos, a fonte e os balões das mensagens. Não gostou? Volte ao tema anterior com um clique." },
          { title: "Conquistas secretas", text: "Novas secretas que dão trabalho de achar, um momento especial quando você encontra e um selo holográfico para usar ao lado do nome." },
          { title: "Eventos temáticos", text: "Em datas especiais o app muda de cara: Natal com neve, Virada com contagem, Carnaval, noite de terror e outros. Cada pessoa pode desligar em Aparência, ou deixar só as cores." },
          { title: "Eventos do servidor e aniversários", text: "O dono monta eventos do servidor com cores e efeitos. Conte o seu aniversário no guia (só dia e mês, e só se quiser) e, no dia, a turma vê o seu nome dourado e o Call dos Games dá parabéns." },
        ],
      },
      {
        tag: "corrigido",
        items: [
          { title: "Perfil travando", text: "Mexer nas cores do perfil não trava mais o app." },
          { title: "Música caindo", text: "Pular duas músicas seguidas não para mais o rádio, e ele dura bem mais antes de dar uma pausa." },
          { title: "Capa dos jogos da Steam", text: "Jogos novos voltaram a mostrar capa ou ícone." },
          { title: "Ausentes", text: "Nova opção em Voz e vídeo para nunca ser movido para o canal de ausentes." },
          { title: "Privacidade e segurança", text: "Revisão geral: canais privados, moderação, sessões e mensagens agendadas ficaram mais protegidos." },
        ],
      },
    ],
  },
  {
    version: "3.0.3",
    date: "2026-12-18",
    title: "Desenha e ri",
    summary: "Dois minijogos novos para rir na call: o Rabisco sem Fio, telefone sem fio desenhado, e o Só Que Não, de completar a frase, com um baralho que a turma escreve. E as telas de erro ganharam a cara do Call dos Games.",
    scene: "jogos",
    groups: [
      {
        tag: "novo",
        items: [
          { title: "Rabisco sem Fio", text: "Cada um escreve uma frase, o próximo desenha, o outro adivinha o desenho, e assim vai. No fim, as correntes aparecem passo a passo e os melhores rabiscos ganham curtidas. Dá para escolher o tempo de desenho, ou o modo artístico, sem relógio." },
          { title: "Só Que Não", text: "Uma frase com lacuna, todo mundo completa e a turma vota na mais engraçada, sem saber de quem é. Jogue com cartas prontas, escrevendo livre ou misturando os dois.", demo: "risada" },
          { title: "Baralho da turma", text: "Cada servidor pode escrever as próprias cartas do Só Que Não, em Configurações do servidor. Quem escreveu ou a equipe apaga, e qualquer um pode denunciar uma carta para os admins." },
          { title: "Telas de erro", text: "Link quebrado ou tela que travou agora mostram uma página com a cara do app e o caminho de volta. E tem um segredo escondido para quem entende de internet." },
        ],
      },
    ],
  },
  {
    version: "3.0.2",
    date: "2026-12-13",
    title: "Servidor de gente grande",
    summary: "Os servidores ganharam menu organizado, moderação, convites com regras, perfil e as vantagens que no Discord são pagas, aqui de graça. E a aba Conquistas virou uma sala de troféus, com reserva de luxo e técnico no Fantasy.",
    scene: "servidor",
    groups: [
      {
        tag: "novo",
        items: [
          { title: "Moderação de verdade", text: "Nível de verificação, AutoMod contra palavrões, links e spam, castigo por um tempo, lista de banidos e um registro de tudo o que a equipe fez." },
          { title: "Convites e acesso", text: "Convites que já dão cargo, pausa geral de convites, regras para aceitar antes de entrar e a opção de aprovar quem pede para entrar." },
          { title: "Perfil do servidor", text: "Cor da capa, traços, jogos da turma e um cartão de prévia. Mensagens de boas-vindas com botão de dar oi, aviso de quem saiu, canal AFK e notificação padrão." },
          { title: "Tag do servidor", text: "Até 4 letras com ícone e cor. Quem é da turma escolhe usar ao lado do nome, em todo o app." },
          { title: "Cargos com estilo", text: "Nome em degradê ou holográfico e um ícone ao lado. De graça." },
          { title: "Link personalizado", text: "Um convite fácil de lembrar, tipo /convite/nome-da-turma, que nunca expira. E o convite pode ter imagem de fundo." },
          { title: "Partidas vencidas", text: "Toda vitória em minijogo conta, em qualquer call. Com 5, 25, 50 e 100 vitórias você libera uma placa, um fundo de nome, uma placa holográfica e a moldura Louros." },
          { title: "Secretas novas", text: "Sete conquistas escondidas no Truco, Poker, Sem Piedade, Stop, Telepatia e Fantasy. Como liberar? Descubra jogando." },
          { title: "Reserva de luxo", text: "Marque um reserva como luxo. Se ele fizer mais pontos que o pior titular da posição, entra no lugar dele, mesmo que o titular tenha jogado. Se o pior era o capitão, o luxo herda a braçadeira." },
        ],
      },
      {
        tag: "melhorou",
        items: [
          { title: "Configurações do servidor", text: "Menu em grupos, como no Discord, e uma tela inicial com os primeiros passos." },
          { title: "Mais figurinhas", text: "Cada servidor agora guarda até 300 figurinhas." },
          { title: "Aba Conquistas", text: "Mostra quanto você já tem, a próxima conquista mais perto, filtros por tema e as secretas numa galeria." },
          { title: "Técnico no Fantasy", text: "Agora faz 10% dos pontos dos jogadores do clube dele que entraram em campo. Clube que vai mal também tira ponto." },
        ],
      },
      {
        tag: "corrigido",
        items: [{ title: "Sem Piedade", text: "As vitórias agora contam no ranking do mês do servidor." }],
      },
    ],
  },
  {
    version: "3.0.1",
    date: "2026-12-12",
    title: "Mesa cheia",
    summary: "Truco, Poker, Sem Piedade e Stop chegaram, os minijogos ganharam prateleiras e cada servidor tem o seu perfil. Ainda tem \"ouvindo agora\", enquetes, legenda na call e a rodada do Fantasy ao vivo.",
    scene: "jogos",
    groups: [
      {
        tag: "novo",
        items: [
          { title: "Truco e Poker", text: "Truco paulista e mineiro, e Poker numa mesa de verdade, com feltro, lugares e fichas. Funciona no celular também." },
          { title: "Sem Piedade e Stop", text: "Sem Piedade é o jogo de cartas de acumular: +2, +4, +99 e mãos com 200 cartas. No Stop, quem começa escolhe os campos." },
          { title: "Quem chega assiste", text: "Entrou no meio da partida? Você assiste a mesa ao vivo e entra na próxima." },
          { title: "Perfil por servidor", text: "Apelido, foto, banner, bio e fundo de nome diferentes em cada servidor, com selos conquistados ali e uma linha do tempo." },
          { title: "Ouvindo agora", text: "A música que você está ouvindo aparece na lista de membros e no perfil. Vem do app do PC ou da sua conta do Spotify (essa funciona até no celular)." },
          { title: "Enquetes e mensagens agendadas", text: "Use /votar para uma enquete rápida, agende mensagens para mais tarde e grave recados de voz curtos no chat." },
          { title: "Mural de fixadas e busca", text: "As mensagens fixadas ganharam um mural, e dá para buscar no canal por pessoa, data, link ou imagem." },
          { title: "Rodada ao vivo no Fantasy", text: "A aba Rodada mostra todos os jogos com placar, gols e cartões enquanto a bola rola." },
          { title: "Legenda na call", text: "Vem desligada. Liga pelo botão Mais da call, e cada um escolhe em Configurações se a própria fala vira legenda. Nada é transcrito durante um sussurro." },
          { title: "Só escutando", text: "Um fone no seu card avisa que você está só ouvindo." },
          { title: "Status automático", text: "Ausente depois de um tempo parado e não perturbe jogando em tela cheia (no app de Windows). Escolha em Configurações." },
          { title: "Painel do servidor", text: "Os admins veem a atividade do servidor: horas de call, canais mais usados e quem mais aparece." },
        ],
      },
      {
        tag: "melhorou",
        items: [
          { title: "Minijogos em prateleiras", text: "Palavras, Blefe e cartas, Música e mundo. Um filtro pelo tamanho da call apaga os jogos que pedem mais gente." },
          { title: "Lista de membros", text: "No estilo do Discord: agrupada por cargo, mais limpa e com gaveta no celular." },
          { title: "Fantasy", text: "A reserva é de graça e o preço dos jogadores segue a temporada de verdade." },
          { title: "App de PC 2.2.0", text: "Mostra a música que toca no PC e liga o não perturbe em tela cheia. Ele se atualiza sozinho." },
        ],
      },
      {
        tag: "corrigido",
        items: [
          { title: "Invisível de verdade", text: "Quem está invisível não mostra mais música nem jogo." },
          { title: "Recado de voz", text: "O áudio nunca sai sozinho, e trocar de canal cancela a gravação." },
          { title: "Login no celular", text: "O botão do Google não passa mais da borda da tela." },
          { title: "Sorteio de times", text: "Só vale se ninguém da call ficar de fora." },
        ],
      },
    ],
  },
  {
    version: "3.0.0",
    date: "2026-12-11",
    title: "Fantasy da turma",
    summary: "Chegou o Fantasy: monte seu time do Brasileirão, dispute com o servidor e acompanhe a parcial ao vivo. Na call, dá para sortear times, marcar \"Já volto\" e jogar Telepatia.",
    scene: "jogos",
    groups: [
      {
        tag: "novo",
        items: [
          { title: "Fantasy", text: "Escale 11 jogadores e um técnico do Brasileirão, escolha o capitão e dispute com a turma. Cada servidor é uma liga: o dono liga o Fantasy no menu do servidor (a coroa, abaixo da Retrospectiva) e escolhe o nome da moeda e o prêmio." },
          { title: "Parcial ao vivo", text: "Com a rodada rolando, o ranking e o seu time mostram os pontos de agora, com gols, cartões e desarmes. Jogo adiado não conta, e time sem jogo na rodada nem aparece no mercado." },
          { title: "Bônus de setor", text: "Todos os atacantes marcaram? +3 para cada um. Dois meias deram assistência? +1,5 para cada meia. Os desarmes do time são repartidos entre defesa, meio e ataque." },
          { title: "Resumo da rodada no chat", text: "Quando a rodada fecha, o Fantasy posta no canal do servidor o mito, o lanterna, o capitão que zerou e quem mais subiu. Antes do mercado fechar, quem ainda não mexeu no time recebe um lembrete." },
          { title: "Campeão no Hall da Fama", text: "No fim da temporada, o campeão é anunciado no chat com o prêmio da liga e vai para o Hall da Fama. A Retrospectiva do mês ganha uma parte do Fantasy." },
          { title: "Troféus de zoeira", text: "Campeão, Mito da rodada, Pé-frio, Mão de vaca e Visionário aparecem no seu perfil." },
          { title: "Gol na call", text: "Se um jogador escalado marca enquanto você está na call, aparece \"⚽ Gol do Fulano\" com os pontos de cada um que tem ele no time." },
          { title: "Confronto direto e escudo", text: "Toda rodada a turma é sorteada em duelos, com tabela de vitórias. E dá para desenhar o escudo do seu time: cores e sigla." },
          { title: "Times aleatórios", text: "Na call, sorteie a turma em 2 a 4 times. Todo mundo vê em que time caiu." },
          { title: "Já volto", text: "Vai pegar água? Marque \"Já volto\" e um reloginho aparece no seu card. Some sozinho quando você volta a falar." },
          { title: "Telepatia", text: "Minijogo de times: o telepata de cada time dá dicas de uma palavra para achar as cartas certas entre 25, sem tocar na bomba." },
        ],
      },
      {
        tag: "corrigido",
        items: [
          { title: "Fantasy mais firme", text: "Uma falha no meio do fechamento da rodada não deixa mais pontos pela metade: a rodada só fecha quando tudo foi contado. Se a fonte dos jogos cai, só o jogo afetado espera e o resto segue." },
          { title: "Resumo que não se perde", text: "Se o aviso da rodada falhar ao sair, ele tenta de novo depois, sem postar duas vezes." },
          { title: "Gol na parcial", text: "Gol que já está no placar entra na parcial mesmo antes da súmula atualizar, sem contar duas vezes." },
          { title: "Sorteio de times", text: "O sorteio só vale com quem está na call, sem ninguém repetido e com times equilibrados." },
          { title: "Número na Telepatia", text: "Números estranhos (como ² ou ٣) na dica não dão mais erro: o jogo só aceita de 0 a 9." },
        ],
      },
    ],
  },
  {
    version: "2.9.2",
    date: "2026-12-06",
    title: "Call caprichada",
    summary: "Um monte de detalhes na call: efeitos de voz, sussurro, teste de microfone, aviso quando você fala mutado e a música que abaixa quando alguém fala. O app do PC reconhece qualquer jogo da Steam e da Epic.",
    scene: "cuidado",
    groups: [
      {
        tag: "novo",
        items: [
          { title: "Efeitos de voz", text: "Robô, grave, fino, rádio ou caverna: escolha no botão Dispositivos da call. Todo mundo ouve com o efeito, e dá para voltar ao normal na hora." },
          { title: "Sussurro", text: "Segure o 🤫 no card de alguém e só essa pessoa ouve você. Ela recebe um aviso de que é só para ela. Soltou, todo mundo volta a ouvir." },
          { title: "Teste de microfone", text: "Em Configurações › Voz e vídeo e no painel da call: fale e ouça como sua voz chega, com o medidor mostrando o volume." },
          { title: "Fundo com imagem própria", text: "Em Configurações › Aparência, escolha uma imagem para o fundo dos servidores ou das conversas. Ela fica só no seu aparelho." },
          { title: "Minijogos na sala rápida", text: "A sala rápida (sem conta) também tem os minijogos da turma." },
          { title: "Jogos da Steam e da Epic", text: "O app do PC agora reconhece qualquer jogo instalado pela Steam ou pela Epic no \"jogando agora\", não só os da lista." },
        ],
      },
      {
        tag: "melhorou",
        items: [
          { title: "Você está mutado", text: "Se você falar com o microfone desligado, aparece um aviso. Dá para desligar em Configurações › Voz e vídeo." },
          { title: "Música abaixa quando falam", text: "A música da call abaixa sozinha enquanto alguém fala e volta depois. Dá para desligar no player (\"Abaixa ao falar\")." },
          { title: "Conexão ruim", text: "Quando a internet de alguém está ruim ou caiu, aparece um aviso no card da pessoa." },
          { title: "Volume de cada um na sala rápida", text: "O volume que você deixa para cada amigo fica salvo para a próxima vez." },
          { title: "Convite pelo celular", text: "No celular, convidar abre o compartilhar do sistema (WhatsApp, Telegram...) em vez de só copiar." },
          { title: "Rádio só com música", text: "As recomendações da rádio deixam de fora react, aula, cover e compilado, e preferem o canal oficial do artista." },
          { title: "Insígnias e placas", text: "Visual novo: ícones no lugar dos emojis e placas escuras com borda de metal." },
        ],
      },
      {
        tag: "corrigido",
        items: [
          { title: "Botão de baixar no app", text: "No app do PC, baixar abre direto e a pasta Downloads aparece com o arquivo no fim." },
          { title: "Spoiler no Adivinhe a música", text: "O nome da música não aparece mais no painel de mídia do Windows (Win + volume)." },
          { title: "Passar o controle", text: "Se outro programa já usa Ctrl+Shift+F12, o app escolhe outro atalho de retomar e avisa qual." },
          { title: "Moldura do perfil", text: "A moldura animada da foto não fica mais por cima da lista de comandos do chat." },
          { title: "Textos no celular", text: "Cabeçalho da sala, botão de convite e campos que cortavam no celular." },
        ],
      },
    ],
  },
  {
    version: "2.9.1",
    date: "2026-12-04",
    title: "Controle no Linux",
    summary: "Passar o controle agora funciona com quem transmite pelo app de Linux, e o microfone, a saída de som e a câmera que você escolheu voltam a valer toda vez que abre o app.",
    scene: "jogos",
    groups: [
      {
        tag: "novo",
        items: [
          {
            title: "Passar o controle no Linux",
            text: "Quem transmite pelo app de Linux 2.1.1 também pode liberar o controle: teclado, mouse e controle de Xbox virtual, com a confirmação numa janela do sistema. Funciona com jogos do Proton/Wine. Se o sistema pedir, o app mostra o comando para liberar o acesso uma vez só.",
          },
          {
            title: "Volume no Adivinhe a música",
            text: "Um controle embaixo do trecho abaixa ou aumenta só a música do jogo. Fica salvo para as próximas rodadas.",
          },
        ],
      },
      {
        tag: "corrigido",
        items: [
          { title: "Aparelhos escolhidos", text: "O microfone, a saída de som e a câmera escolhidos não voltam mais para o padrão do Windows ao reabrir o app. Se não pegar logo, escolha de novo uma vez em Configurações › Voz e vídeo." },
          { title: "Sem sair da call sem querer", text: "Clique duplo num canal de voz quando você já está em outra call agora pergunta antes de trocar. Para pôr música, não precisa trocar de call: /tocar em qualquer chat toca na sua." },
          { title: "Aviso do controle", text: "Quando não dá para pedir o controle, o aviso diz o motivo: quem transmite está no navegador ou precisa atualizar o app." },
          { title: "Cancelar pedido", text: "Quem cancela o próprio pedido não atrapalha mais o pedido de outra pessoa." },
          { title: "Litoral no Onde foi isso?", text: "Fotos de costa e litoral voltaram a entrar no jogo." },
        ],
      },
    ],
  },
  {
    version: "2.9.0",
    date: "2026-12-03",
    title: "Passa o controle",
    summary: "Quem assiste a uma transmissão pode pedir o controle e jogar no PC de quem transmite, com travas para ninguém mexer onde não deve. E o Onde foi isso? parou de mostrar flor.",
    scene: "jogos",
    groups: [
      {
        tag: "novo",
        items: [
          {
            title: "Passar o controle",
            text: "Assistindo a tela de alguém, clique em “Pedir o controle”. Quem transmite libera e confirma numa janela do Windows; aí você joga pelo teclado, mouse (com modo Mira para jogo de tiro) ou controle. Precisa de quem transmite no app de Windows 2.1.0.",
          },
          {
            title: "Travas do controle",
            text: "Só o jogo aberto, só com ele na frente, mouse preso na janela, sem Alt+Tab, Alt+F4 ou tecla Windows. Jogos com anti-cheat ficam de fora. Ctrl+Shift+F12 retoma na hora e tudo acaba sozinho em 30 minutos.",
          },
        ],
      },
      {
        tag: "corrigido",
        items: [
          { title: "Fotos reconhecíveis", text: "O Onde foi isso? deixa de fora flor, bicho, prato e outras fotos de perto, e prefere rua, vista e prédio, sem confundir Florença ou Florida com flor." },
          { title: "Uma abertura só no celular", text: "O celular já abre o app com o ícone, então a animação de entrada não toca mais em seguida. Dá para ver em Aparência › Rever a animação." },
          { title: "Liberação do controle", text: "Se o pedido for cancelado, a pessoa sair ou a transmissão acabar enquanto a confirmação está aberta, o controle não é liberado." },
        ],
      },
    ],
  },
  {
    version: "2.8.5",
    date: "2026-12-01",
    title: "Mostra a tela?",
    summary: "Dá para pedir para alguém transmitir a tela, a Aparência virou o tema inteiro (densidade, destaque e fundo do chat), e o Onde foi isso? voltou a ter fotos.",
    scene: "servidor",
    groups: [
      {
        tag: "novo",
        items: [
          { title: "Pedir pra transmitir", text: "No perfil ou no clique direito em alguém: a pessoa recebe o pedido e, se topar, vocês dois vão para a mesma call e a janela de compartilhar tela já abre para ela." },
          { title: "Densidade", text: "Em Aparência: compacto, padrão ou espaçoso, para mensagens, canais e membros." },
          { title: "Cor de destaque", text: "A cor dos botões e links, do seu jeito. Padrão volta a de sempre." },
          { title: "Fundo do chat", text: "Um fundo para os servidores e outro para as conversas privadas, na cor do vidro." },
        ],
      },
      {
        tag: "melhorou",
        items: [
          { title: "Tema é a Aparência", text: "O tema da Loja agora é o visual inteiro que você monta em Aparência. Publicar é um clique, e aplicar traz tudo junto." },
          { title: "Publicar coleção", text: "Escolha as figurinhas uma a uma na própria Loja, ou pegue uma pasta inteira. Não precisa mais organizar antes." },
          { title: "Fundo do nome", text: "Na lista de membros, o fundo vai até o fim da linha e só esfuma do lado do avatar." },
        ],
      },
      {
        tag: "corrigido",
        items: [
          { title: "Onde foi isso?", text: "As fotos voltaram: o banco de imagens recusava o servidor porque ele não se apresentava direito. Sem fotos, o jogo agora avisa em vez de mostrar Foto 0 de 5." },
          { title: "Mapa por cima de tudo", text: "O mapa do jogo não passa mais por cima da janela de compartilhar tela e de outras janelas." },
          { title: "Login do Google no Linux", text: "Fechar a janela do Google sem terminar não trava mais o login com e-mail e senha." },
          { title: "Call no Linux", text: "O app de Linux leva junto o que faltava para a call conectar. Em sistemas onde ainda não dá, ele avisa e abre a call no navegador." },
        ],
      },
    ],
  },
  {
    version: "2.8.0",
    date: "2026-11-29",
    title: "Loja da turma",
    summary: "Coleções de figurinhas e temas que a turma publica, atalhos de teclado do seu jeito, e o app de Linux agora abre e faz call.",
    scene: "servidor",
    groups: [
      {
        tag: "novo",
        items: [
          { title: "Loja", text: "Em Configurações › Loja tem coleções de figurinhas e temas publicados pela turma. Uma pasta das suas figurinhas vira coleção, e quem adiciona ganha a pasta inteira." },
          { title: "Temas", text: "Um tema guarda o estilo e a cor da Aparência. Aplicou e não gostou, volta em Aparência." },
          { title: "Atalhos de teclado", text: "Mutar, tirar o som, sair da call, trocar de canal, modo foco e clipar. Em Configurações › Atalhos dá para trocar a combinação de cada um." },
          { title: "Sala demo", text: "Na página inicial, quem ainda não tem conta vê o app por dentro, com chat e call de mentirinha. Nada é salvo." },
          { title: "Primeiros passos", text: "Quem acabou de criar a conta vê um cartão no canto com o que fazer primeiro, e cada passo se marca sozinho." },
        ],
      },
      {
        tag: "melhorou",
        items: [
          { title: "Página inicial", text: "A foto da call ganhou movimento, apareceu a seção com PC, celular e site, e os números mostram quanta gente tem de verdade." },
        ],
      },
      {
        tag: "corrigido",
        items: [
          { title: "App de Linux abre", text: "A versão anterior fechava sozinha ao abrir. Agora abre, entra no login do Google e tem o que precisa para áudio e vídeo." },
          { title: "Invisível de verdade", text: "Quem estava invisível ainda aparecia como online para algumas pessoas na hora de abrir o app. Não aparece mais." },
        ],
      },
    ],
  },
  {
    version: "2.7.0",
    date: "2026-11-29",
    title: "Seus dados, seu jeito",
    summary: "Dá para baixar seus dados e apagar a conta, o app lembra do microfone e do fone que você escolheu, e a lista de membros mostra quem está pelo site ou pelo celular.",
    scene: "cuidado",
    groups: [
      {
        tag: "novo",
        items: [
          { title: "Site ou celular no status", text: "Quem está pelo celular aparece com um celular no lugar da bolinha, e quem está pelo site, com um globo." },
          { title: "Baixar o app", text: "Em Configurações tem a aba Baixar o app, com o instalador do Windows, o APK do Android e o link do site. Dá para copiar o link e mandar no WhatsApp." },
          { title: "App para Linux", text: "O app de PC agora também sai para Linux, em AppImage e .deb." },
          { title: "Seus dados", text: "Em Configurações › Conta você baixa um arquivo com seu perfil, servidores, amizades e mensagens, ou apaga a conta. A página de privacidade explica o que fica guardado." },
          { title: "Convites que ainda valem", text: "Na hora de convidar, aparecem os convites antigos que ainda funcionam, para copiar de novo ou cancelar." },
          { title: "Figurinhas do GIPHY", text: "A aba de figurinhas mostra as figurinhas animadas em alta no GIPHY, e a busca procura lá também." },
        ],
      },
      {
        tag: "melhorou",
        items: [
          { title: "Molduras e aros novos", text: "As molduras da foto ficaram mais grossas e caprichadas, e os aros giram colados na foto." },
          { title: "Fundo do nome do tamanho do nome", text: "O fundo do nome na lista de membros fica só em volta do nome, e o nome neon não vira mais um retângulo." },
          { title: "Confirmações do próprio app", text: "Apagar, sair ou tirar alguém pergunta numa janela do app, em vez do aviso do navegador lá em cima." },
          { title: "Novidades aqui dentro", text: "As versões anteriores abrem no próprio aviso de novidades, sem abrir o navegador." },
        ],
      },
      {
        tag: "corrigido",
        items: [
          { title: "Microfone e fone escolhidos", text: "O app não volta mais para o padrão do Windows. Se o fone sai e volta, a call volta para ele sozinha." },
          { title: "Borracha igual para todo mundo", text: "Num quadro muito cheio, a borracha cortava diferente em cada pessoa. Agora o resultado é o mesmo em todo mundo." },
        ],
      },
    ],
  },
  {
    version: "2.6.0",
    date: "2026-11-28",
    title: "Conquistas de respeito",
    summary: "Conquistas com raridade, molduras e efeitos, figurinhas com som, emojis seus, chamar a turma pra jogar e uma call que não cai por causa de uma tela.",
    scene: "conquistas",
    groups: [
      {
        tag: "novo",
        items: [
          {
            emoji: "🏆",
            title: "Conquistas repaginadas",
            text: "Cada enfeite tem raridade (comum, raro, épico, lendário), e agora dá para ganhar molduras na foto, efeitos no cartão de perfil e fundo no nome. Ao liberar, aparece uma carta mostrando tudo o que veio junto.",
            demo: "placa",
          },
          { emoji: "🚀", title: "Pioneiro opcional", text: "O selo de Pioneiro da turma virou enfeite: você escolhe se ele aparece." },
          { emoji: "🔊", title: "Figurinhas com som", text: "Ponha um som de até 10 segundos na sua figurinha. Quem clicar nela ouve." },
          { emoji: "😎", title: "Seus emojis", text: "Suba até 60 emojis seus e use no chat de qualquer servidor ou DM." },
          { emoji: "🎮", title: "Chamar pra jogar", text: "Viu alguém Jogando algo? Clique no perfil ou no menu e chame. A pessoa responde Bora! e já entra na sua call." },
        ],
      },
      {
        tag: "melhorou",
        items: [
          { emoji: "🎵", title: "Adivinhe a música mais variado", text: "Cada estilo busca de vários jeitos e as músicas de partidas recentes ficam de fora. O já tocadas aqui usa só o que vocês ouviram de verdade.", demo: "musica" },
        ],
      },
      {
        tag: "corrigido",
        items: [
          { emoji: "📞", title: "Call não cai mais por erro de tela", text: "Se uma parte do app tropeçar, só ela mostra um aviso para recarregar. A call continua." },
          { emoji: "🧽", title: "Borracha mais leve", text: "Apagar com a borracha num quadro cheio não pesa mais nem estoura o limite de traços." },
        ],
      },
    ],
  },
  {
    version: "2.5.5",
    date: "2026-11-27",
    title: "Mapa no lugar",
    summary: "O mapa do Onde foi isso? aparece de verdade, as fotos vêm por um caminho mais confiável e o quadro aguenta qualquer coisa que chegue nele.",
    scene: "jogos",
    groups: [
      {
        tag: "corrigido",
        items: [
          { emoji: "🗺️", title: "Mapa do Onde foi isso?", text: "Trocamos o mapa por um que não pede cadastro: chega de quadrados escritos API KEY REQUIRED." },
          { emoji: "📷", title: "Fotos do jogo", text: "As fotos do Wikimedia passam pelo mesmo endereço de sempre." },
          { emoji: "🧽", title: "Quadro mais firme", text: "Traço ou borracha estranhos que cheguem de outra pessoa não travam mais o quadro de ninguém." },
        ],
      },
    ],
  },
  {
    version: "2.5.4",
    date: "2026-11-26",
    title: "Jogos de volta",
    summary: "O Onde foi isso? e o Adivinhe a música voltaram a funcionar, e a borracha do quadro agora apaga só onde você passa.",
    scene: "jogos",
    groups: [
      {
        tag: "melhorou",
        items: [
          {
            emoji: "🧽",
            title: "Borracha de verdade no quadro",
            text: "A borracha apaga só o pedaço que ela cobre, em vez de sumir com o traço inteiro.",
          },
        ],
      },
      {
        tag: "corrigido",
        items: [
          { emoji: "🗺️", title: "Onde foi isso?", text: "As fotos voltaram a carregar e o mapa aparece de novo." },
          { emoji: "🎵", title: "Adivinhe a música", text: "O trecho voltou a tocar. Se o navegador segurar o som, aparece um botão Tocar o trecho." },
        ],
      },
    ],
  },
  {
    version: "2.5.3",
    date: "2026-11-26",
    title: "Privacidade em primeiro lugar",
    summary: "A retrospectiva deixa de fora tudo que nem todo mundo vê, e o clipe de risada só usa o que foi gravado depois que todo mundo aceitou.",
    scene: "cuidado",
    groups: [
      {
        tag: "corrigido",
        items: [
          {
            emoji: "📅",
            title: "Retrospectiva sem mensagens privadas",
            text: "Mensagens só para você, mensagens temporárias e canais fechados não contam mais no total, no ranking de quem mais falou nem no emoji do mês.",
          },
          {
            emoji: "😂",
            title: "Clipe de risada só com o que veio depois do OK",
            text: "Quando alguém entra, sai ou muda de ideia sobre o clipe, o que estava guardado é jogado fora. O clipe de risada só usa o que foi gravado com a mesma turma e todo mundo de acordo.",
            demo: "risada",
          },
        ],
      },
    ],
  },
  {
    version: "2.5.2",
    date: "2026-11-25",
    title: "Ajustes finos",
    summary: "Mudou a permissão de uma call? A retrospectiva respeita na hora. Os recados passam por uma conferência mais rigorosa e o Onde foi isso? aguenta melhor muita gente começando ao mesmo tempo.",
    scene: "cuidado",
    groups: [
      {
        tag: "corrigido",
        items: [
          {
            emoji: "🔒",
            title: "Permissões valem na hora",
            text: "Quando uma call vira restrita, ela sai da retrospectiva do servidor no mesmo instante, até no meio de um minigame.",
          },
          { emoji: "📼", title: "Recados conferidos de verdade", text: "O servidor toca o áudio do recado por dentro para medir o tempo, e recusa arquivo estragado ou que não veio do app." },
          { emoji: "🗺️", title: "Onde foi isso?", text: "Muitas partidas começando juntas não passam mais do limite do servidor." },
        ],
      },
    ],
  },
  {
    version: "2.5.1",
    date: "2026-11-25",
    title: "Mais cuidado com a call",
    summary: "O clipe de risada agora só acontece com o OK de todo mundo, a retrospectiva deixa as calls fechadas de fora e os jogos e recados ficaram mais firmes. E chegou esta página de novidades!",
    scene: "cuidado",
    groups: [
      {
        tag: "novo",
        items: [
          {
            emoji: "✨",
            title: "Página de novidades",
            text: "Tudo que muda no Call dos Games, com banner e animação, e um aviso de O que mudou quando sai versão nova. Para rever depois: Configurações › Novidades.",
          },
        ],
      },
      {
        tag: "melhorou",
        items: [
          {
            emoji: "😂",
            title: "Clipe de risada só com o OK de todo mundo",
            text: "Agora vem desligado. Ligue em Configurações › Voz e vídeo. O clipe só acontece quando todo mundo na call aceitou: se alguém não quiser, ninguém clipa. Quando está valendo, aparece 😂 Clipe de risada ligado no topo da call, e todo mundo é avisado quando um momento vira clipe.",
            demo: "risada",
          },
          {
            emoji: "📅",
            title: "Retrospectiva sem as calls fechadas",
            text: "O tempo em calls que só alguns cargos enxergam não entra mais nos rankings do servidor, e o Adivinhe a música não usa músicas que tocaram nelas.",
          },
        ],
      },
      {
        tag: "corrigido",
        items: [
          { emoji: "📼", title: "Recados", text: "O tempo do recado é conferido no próprio áudio, o limite de recados por call não estoura e áudio apagado sai de verdade do servidor." },
          { emoji: "🎮", title: "Minigames", text: "Jogadas ao mesmo tempo não contam ponto em dobro, e trocar ou encerrar um jogo para tudo que ele estava preparando." },
        ],
      },
    ],
  },
  {
    version: "2.5.0",
    date: "2026-11-24",
    title: "Minigames na call",
    summary: "Cinco jogos para jogar com a turma sem sair da call, clipe automático quando todo mundo ri, recado para quem chega depois e a retrospectiva do mês.",
    scene: "jogos",
    groups: [
      {
        tag: "novo",
        items: [
          {
            emoji: "🕵️",
            title: "Impostor",
            text: "Sorteia um tema e uma palavra, e um de vocês é o impostor. Joguem do jeito clássico (o impostor fica sem palavra) ou no modo traiçoeiro, em que ele recebe uma palavra parecida. Cada um dá uma dica e a turma vota em quem expulsar.",
            demo: "impostor",
          },
          {
            emoji: "🟩",
            title: "Quina",
            text: "Adivinhe a palavra de 5 letras com a turma. Acabou uma, já vem outra: não tem fim.",
            demo: "quina",
          },
          {
            emoji: "🌍",
            title: "Onde foi isso?",
            text: "Aparece uma foto de algum lugar do mundo e você marca no mapa onde acha que ela foi tirada. Quanto mais perto, mais ponto. No modo difícil ainda tem que chutar o ano.",
            demo: "mapa",
          },
          {
            emoji: "🎵",
            title: "Adivinhe a música",
            text: "Toca um trecho e quem acertar primeiro leva mais pontos. As músicas saem do que já tocou nas calls de vocês.",
            demo: "musica",
          },
          {
            emoji: "🔤",
            title: "Forca",
            text: "A forca de sempre, só que todo mundo chuta junto. Errar a palavra inteira custa caro.",
            demo: "forca",
          },
          {
            emoji: "😂",
            title: "Clipe de risada",
            text: "Quando a call inteira cai na gargalhada, o app guarda o momento sozinho. A risada é reconhecida no seu próprio aparelho, sem mandar seu áudio para lugar nenhum. Dá para desligar em Configurações › Voz e vídeo.",
            demo: "risada",
          },
          {
            emoji: "📼",
            title: "Recado na call vazia",
            text: "Entrou e não tinha ninguém? Grave um áudio de até 30 segundos. Quem entrar depois ouve. O recado some sozinho em 7 dias.",
            demo: "recado",
          },
          {
            emoji: "📅",
            title: "Retrospectiva do mês",
            text: "Uma página nova em cada servidor: quem mais ficou em call, quem mais falou, as músicas mais tocadas, o emoji do mês e a mensagem que mais bombou.",
            demo: "retro",
          },
          {
            emoji: "📺",
            title: "Visto na call",
            text: "Os vídeos do YouTube que vocês assistem juntos aparecem sozinhos na Lista do grupo.",
          },
          {
            emoji: "🤫",
            title: "Conquistas secretas",
            text: "Cinco placas novas. Ninguém sabe como liberar até alguém conseguir.",
          },
        ],
      },
    ],
  },
  {
    version: "2.4.1",
    date: "2026-11-22",
    title: "Ajustes nas conquistas",
    summary: "Conquistas liberam na hora certa, a lousa respeita quem desenhou e a fila de música não empaca.",
    scene: "conquistas",
    groups: [
      {
        tag: "corrigido",
        items: [
          { emoji: "⏱️", title: "Conquistas na hora certa", text: "A etapa só libera quando você chega às horas cheias. Antes, 4h57 em call já contava como 5 h." },
          { emoji: "✏️", title: "Lousa", text: "Cada traço fica com quem desenhou de verdade, então a regra de quem pode apagar vale sempre." },
          { emoji: "🎶", title: "Música automática", text: "Se a próxima da fila falha por causa da rede, ela tenta de novo em vez de ficar parada." },
        ],
      },
    ],
  },
  {
    version: "2.4.0",
    date: "2026-11-22",
    title: "Conquistas",
    summary: "Seu tempo em call e na tela vira enfeite de perfil, e o visual ficou mais limpo.",
    scene: "conquistas",
    groups: [
      {
        tag: "novo",
        items: [
          {
            emoji: "🏆",
            title: "Conquistas com enfeites",
            text: "Tempo em call, transmitindo e assistindo tela liberam enfeites para o seu perfil: aro que pulsa, nome em degradê, nome RGB, banner com brilho e placas holográficas que se inclinam quando você passa o mouse.",
            demo: "placa",
          },
          { emoji: "📊", title: "Quanto falta", text: "Em Configurações › Conquistas dá para ver o progresso de cada trilha." },
        ],
      },
      {
        tag: "melhorou",
        items: [
          { emoji: "🎨", title: "Aparência mais simples", text: "Tema Vidro ou Sólido, cor do vidro e abertura, tudo num lugar só. O vidro agora fica só no que flutua: janelas, menus e avisos." },
        ],
      },
    ],
  },
  {
    version: "2.3.2",
    date: "2026-11-22",
    title: "Música sem travar",
    summary: "A fila continua quando quem deu play sai da call.",
    scene: "radio",
    groups: [
      {
        tag: "corrigido",
        items: [
          { emoji: "▶️", title: "A fila não para", text: "Quem deu o último play saiu? A música continua para quem ficou. E pôr música com tudo parado já começa a tocar para todo mundo." },
          { emoji: "⚙️", title: "Perfil mais arrumado", text: "Trocar o @usuário fica só no Perfil, e a barra de salvar só aparece quando você muda algo." },
        ],
      },
    ],
  },
  {
    version: "2.3.0",
    date: "2026-11-21",
    title: "Call em casa e até 4K",
    summary: "A call agora roda no servidor da turma, com qualidade que se ajusta sozinha. Além disso, o Discord ficou mais completo e chegou o visual de vidro.",
    scene: "servidor",
    groups: [
      {
        tag: "novo",
        items: [
          {
            emoji: "🖥️",
            title: "Call no servidor da turma",
            text: "Sem franquia que acaba no meio do mês. Com o servidor folgado, a tela vai em 4K. Quando ele aperta, a qualidade cai sozinha, sem cortar a transmissão.",
            demo: "qualidade",
          },
          { emoji: "🧽", title: "Borracha na lousa", text: "A borracha e o Limpar o meu apagam só os seus traços." },
          { emoji: "🪟", title: "Visual de vidro", text: "Painéis translúcidos na cor do servidor ou na sua, com animação de entrada." },
        ],
      },
      {
        tag: "melhorou",
        items: [
          { emoji: "💬", title: "Discord mais completo", text: "Cartões de bots, prévias de link, figurinhas animadas e emojis próprios chegam do jeito que aparecem no Discord." },
          { emoji: "🔁", title: "Tentar de novo", text: "Quando a call não conecta, aparece um aviso claro com o botão para tentar de novo." },
        ],
      },
    ],
  },
  {
    version: "2.2.0",
    date: "2026-11-20",
    title: "Rádio da call",
    summary: "A música não acaba quando a fila acaba, e quem está no Discord entra na conversa de voz.",
    scene: "radio",
    groups: [
      {
        tag: "novo",
        items: [
          {
            emoji: "📻",
            title: "Rádio da call",
            text: "A fila acabou? Entra outra do mesmo artista ou do mesmo estilo, sem repetir e sem cover. Use /radio para ligar ou desligar.",
            demo: "eq",
          },
          { emoji: "🎧", title: "Calls do Discord aqui dentro", text: "Ligue uma call daqui a um canal de voz do Discord e todo mundo se ouve, dos dois lados." },
          { emoji: "🔔", title: "Avisos do seu jeito", text: "Som, pop-up, os dois ou nada, separado para DM, menção e servidor. São seis sons para escolher." },
        ],
      },
      {
        tag: "corrigido",
        items: [{ emoji: "📞", title: "Ligação no privado", text: "Ligar numa conversa individual voltou a tocar do outro lado." }],
      },
    ],
  },
  {
    version: "2.1.0",
    date: "2026-11-19",
    title: "Ponte com o Discord",
    summary: "Quem ainda está no Discord não fica de fora, e a turma ganhou a sua noite fixa.",
    scene: "ponte",
    groups: [
      {
        tag: "novo",
        items: [
          { emoji: "🌉", title: "Ponte com o Discord", text: "Um canal daqui fica espelhado com um de lá, nos dois sentidos, com nome, foto, imagens e GIFs." },
          { emoji: "🎉", title: "Noite da turma", text: "Marque a noite fixa: todo mundo responde Vou, Talvez ou Não vou. Na hora chega um aviso de Começou! com o botão para entrar na call." },
          { emoji: "🔇", title: "Tela sem eco", text: "Compartilhar a tela com som não leva mais as vozes da call junto (veio na 2.1.1)." },
        ],
      },
    ],
  },
  {
    version: "2.0.0",
    date: "2026-11-19",
    title: "App de Windows novo",
    summary: "O app de Windows foi refeito do zero: de 121 MB para 2 MB.",
    scene: "desktop",
    groups: [
      {
        tag: "novo",
        items: [
          { emoji: "🪶", title: "Levinho", text: "O instalador tem uns 2 MB, abre mais rápido e gasta menos memória. Tudo continua lá: bandeja, abrir com o Windows, Alt+Shift+C para clipar." },
          { emoji: "🔐", title: "Atualiza sozinho", text: "Desde a 2.0.1, o app só instala atualizações assinadas pelo Call dos Games." },
        ],
      },
    ],
  },
];

export const LATEST = RELEASES[0];

const MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
export function dateLabel(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} de ${MONTHS[m - 1]} de ${y}`;
}

export const slugOf = (version: string) => `v${version.replace(/\./g, "-")}`;

/*
 * Downloads: os arquivos ficam anexados em toda release do GitHub, e o link "latest/download"
 * sempre aponta para a release mais nova. A pessoa baixa direto, sem passar pela página do GitHub.
 * Ao trocar a versão de um app, mude aqui E anexe o arquivo com este nome na release.
 */
export const SITE_URL = "https://call.zapeu.net";
const LATEST_DOWNLOAD = "https://github.com/JoaoAntonio08/call-dos-games/releases/latest/download/";

export interface Download {
  id: "windows" | "android" | "linux" | "linux-deb";
  label: string;
  version: string;
  file: string;
  note: string;
  url: string;
}

export const DOWNLOADS: Download[] = [
  { id: "windows", label: "Windows", version: "2.2.0", file: "Call-dos-Games-Windows-2.2.0.exe", note: "Instalador. Depois de instalado, o app se atualiza sozinho." },
  { id: "android", label: "Android", version: "1.3.0", file: "Call-dos-Games-Android-1.3.0.apk", note: "No celular, permita instalar apps desta fonte quando ele pedir." },
  { id: "linux", label: "Linux (AppImage)", version: "2.2.0", file: "Call-dos-Games-Linux-2.2.0.AppImage", note: "Funciona na maioria das distros: dê permissão de execução e abra. Ainda não se atualiza sozinho." },
  { id: "linux-deb", label: "Linux (.deb)", version: "2.2.0", file: "Call-dos-Games-Linux-2.2.0.deb", note: "Para Ubuntu, Debian e derivados. Ainda não se atualiza sozinho." },
].map((d) => ({ ...d, url: LATEST_DOWNLOAD + d.file })) as Download[];
