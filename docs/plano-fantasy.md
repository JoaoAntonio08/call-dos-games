# Plano completo: Fantasy (futebol) no Call dos Games

> Para ler e aprovar. Nada foi implementado ainda. Testes de fonte de dados feitos em 09/12/2026.

## 1. Resumo
- **Nome:** **Fantasy**, com uma **coroa** de ícone, no estilo do app. Sem nome, logo, visual ou dados do Cartola.
- **Onde fica:** aba "Fantasy" no menu de cada servidor, logo abaixo de "Retrospectiva".
- **Liga = servidor.** Todo mundo do servidor pode montar time; o ranking é do servidor.
- **O dono do servidor configura:**
  - quais campeonatos o servidor joga;
  - o **nome da moeda** (texto livre);
  - o **texto de premiação** (texto livre);
  - regras simples, como capitão 1,5× ou 2×.
- **Jogador só pelo nome. Time só pelo nome**, com escudo genérico nas cores do time (as cores vêm da ESPN). Sem foto nem escudo oficial.
- **O app nunca mexe com dinheiro.**
- **Tudo grátis:** football-data.org para tabela e rodadas; ESPN para estatística dos jogadores, com teto de 100 chamadas por dia.

## 2. Campeonatos (PRECISA DA SUA APROVAÇÃO)
O football-data.org dá **12 competições grátis**, e conferi que a ESPN tem todas elas:

| Competição | football-data grátis | ESPN | Proposta |
|---|---|---|---|
| Brasileirão Série A | sim | sim (`bra.1`) | **entra (MVP)** |
| Champions League | sim | sim (`uefa.champions`) | **entra** |
| Premier League (Inglaterra) | sim | sim (`eng.1`) | **entra** |
| La Liga (Espanha) | sim | sim (`esp.1`) | **entra** |
| Serie A (Itália) | sim | sim (`ita.1`) | **entra** |
| Bundesliga (Alemanha) | sim | sim (`ger.1`) | **entra** |
| Ligue 1 (França) | sim | sim (`fra.1`) | **entra** |
| Primeira Liga (Portugal) | sim | sim (`por.1`) | **entra** |
| Eredivisie (Holanda) | sim | sim (`ned.1`) | opcional |
| Championship (2ª divisão inglesa) | sim | sim (`eng.2`) | opcional |
| Copa do Mundo | sim | sim | só em 2030 (a de 2026 já passou) |
| Eurocopa | sim | sim | só em 2028 |

**Fora do football-data grátis** (a ESPN tem; a rodada seria montada por nós a partir das datas dos jogos):
- Europa League;
- Série B;
- Libertadores;
- Copa do Brasil.

Ficam para depois. Copas em mata-mata são mais chatas de montar.

**Importante:** só são buscados os campeonatos que **pelo menos um servidor ligou**. Campeonato que ninguém joga não gasta nenhuma chamada.

## 3. Fontes de dados
### 3.1 football-data.org (oficial, grátis, chave grátis)
- **Usado para:**
  - lista de jogos da temporada;
  - **número da rodada** (`matchday`);
  - datas, adiamentos e placar final.
- **Limite:** 10 chamadas por minuto, sem teto diário no grátis. Usado poucas vezes por semana: 1 chamada traz a temporada inteira de um campeonato.
- **Chave:** você cria a conta (cadastro com e-mail). A chave fica só no servidor, nunca no app.

### 3.2 ESPN (o JSON que o site espn.com usa; grátis, sem chave, não oficial)
| Chamada | Traz | Quando usamos |
|---|---|---|
| `teams` | todos os times do campeonato, com nome e cores | 1× por temporada |
| `teams/ID/roster` | elenco inteiro de 1 time | 1× por time no começo da temporada; depois só na janela de transferências |
| `scoreboard?dates=AAAAMMDD` | **todos os jogos do dia** de um campeonato: status, placar, **gols, gols contra, pênaltis e cartões com o nome do jogador** | parciais ao vivo |
| `summary?event=ID` | **os dois times de um jogo juntos**: escalação, titular/reserva e estatística completa de cada jogador | **1× por jogo, no apito final** |

**Não existe** chamada da ESPN com a estatística de vários jogos juntos. O mínimo é 1 por jogo, e esse 1 já traz os dois times.

**Risco:** não é oficial e pode mudar sem aviso. Por isso:
- a ESPN fica isolada num "adaptador", que pode ser trocado por uma API paga sem mexer no resto (a API-Football custa US$16/mês e tem desarme);
- tudo fica salvo no nosso banco;
- se a ESPN cair, o jogo continua e só os pontos atrasam.

## 4. Plano de economia de chamadas (ESPN, teto de 100 por dia)
1. **Uma busca para todos:** os dados são buscados 1 vez no servidor do Pedro e servem todos os servidores e todas as pessoas. Ninguém chama a ESPN direto do app.
2. **Só campeonatos ligados:** campeonato que nenhum servidor joga não é buscado.
3. **Nada fora de hora:** a tabela do football-data diz quando tem jogo. Sem jogo no dia, zero chamadas à ESPN.
4. **Placar geral para o ao vivo:** durante os jogos, 1 chamada `scoreboard` por campeonato traz todos os jogos do dia de uma vez (gols, cartões, pênaltis). A parcial ao vivo sai disso. Assistências, finalizações e defesas entram no fim.
5. **Resumo só no apito final:** quando o `scoreboard` mostra "fim de jogo", busca **1 `summary`** daquele jogo (os dois times) e fecha os pontos exatos. Nunca busca o resumo de novo.
6. **Elenco sem repetir:**
   - os elencos são buscados 1× no começo da temporada;
   - jogador novo que aparece num resumo é cadastrado sozinho, sem chamada extra;
   - os elencos só são atualizados de novo nas janelas de transferência, e só os times que mudaram.
7. **Intervalo esperto:**
   - placar a cada 5 minutos se houver poucos jogos ao mesmo tempo;
   - mais espaçado quando o dia está cheio;
   - parado no intervalo do jogo.
8. **Reserva para o fechamento:** as chamadas dos `summary` finais do dia são reservadas antes de qualquer parcial. O ao vivo só usa o que sobra.
9. **Teto rígido:** chegou a 100, para tudo. Os resumos que faltarem são buscados no dia seguinte (a rodada fecha um pouco depois). O contador zera à meia-noite.
10. **Cache e erro:**
    - resposta guardada, nada é buscado duas vezes;
    - se a ESPN der erro, espera mais antes de tentar de novo;
    - erro não conta como "feito".

**Conta de exemplo:**
- **Domingo de Brasileirão** com 5 jogos (das 16h às 21h): ~40–60 placares + 5 resumos = **~50–65 chamadas**.
- **Rodada inteira da Série A** (10 jogos): 10 resumos + ~80–120 placares, espalhados em 2–3 dias.
- **Sábado com Série A + Premier + La Liga ligados** (~25 jogos): 25 resumos (reservados) + o que sobrar para parciais, então parciais mais espaçadas.
- **Com muitas ligas ligadas no mesmo dia:** os resumos podem passar de 100. Aí a rodada fecha no dia seguinte. Se isso virar problema, aumentamos o teto (a ESPN não tem limite oficial) ou paramos de ligar tantas ligas.

## 5. Rodadas
- **Ligas** (Brasileirão, Premier etc.): cada rodada é a do football-data (`matchday`).
- **Ciclo:**
  1. **Mercado aberto:** compra, venda, capitão e reservas. A escalação dos outros fica **escondida**.
  2. **1º jogo da rodada começa:** o mercado **fecha**, ninguém mexe, e todo mundo vê a escalação de todo mundo.
  3. **Durante os jogos:** parciais (gols, cartões e pênaltis ao vivo; o resto no fim de cada jogo).
  4. **Último jogo termina e os resumos são buscados:** os pontos fecham, os preços mudam, o ranking atualiza e o mercado **abre**.
- **Jogo adiado para fora da rodada:** os jogadores dele fazem 0 nessa rodada, e o reserva entra se for o caso.
- **Champions:**
  - fase de liga com 8 rodadas (36 times, 18 jogos em 2 noites);
  - depois, cada jogo do mata-mata é uma rodada;
  - menos times no fim, então o mercado fica menor.
- **Cada campeonato é separado:** um time, um saldo e um ranking por campeonato.

## 6. Regras do jogo
- **Moeda:**
  - o nome é **texto escolhido pelo dono** do servidor (padrão: "moedas");
  - todo mundo começa com 100;
  - não vale nada fora do app.
- **Escalação:**
  - formações 3-4-3, 3-5-2, 4-3-3, 4-4-2, 4-5-1, 5-3-2 e 5-4-1;
  - 11 titulares e técnico.
- **Capitão:** pontos multiplicados (1,5× ou 2×, o dono escolhe).
- **Reservas:**
  - 1 por posição (goleiro, zagueiro, lateral, meia, atacante);
  - entra sozinho se o titular da mesma posição não jogar.
- **Pontuação** (ajustável, inspirada no Cartola):

  | Lance | Pontos | Fonte |
  |---|---|---|
  | Gol | +8 | ao vivo |
  | Assistência | +5 | fim do jogo |
  | Finalização no gol | +1,2 | fim do jogo |
  | Finalização para fora | +0,8 | fim do jogo |
  | Bola na trave | +3 | fim do jogo (narração) |
  | Pênalti sofrido | +1 | fim do jogo (narração) |
  | Pênalti cometido | −1 | fim do jogo (narração) |
  | Pênalti perdido | −4 | fim do jogo (narração) |
  | Defesa de pênalti (goleiro) | +7 | fim do jogo (narração) |
  | Falta sofrida | +0,5 | fim do jogo |
  | Defesa (goleiro) | +1,3 | fim do jogo |
  | Sem sofrer gol (goleiro, zagueiro e lateral que jogaram ~60 min ou mais) | +5 | fim do jogo |
  | Gol sofrido (goleiro) | −1 | ao vivo |
  | Falta cometida | −0,3 | fim do jogo |
  | Impedimento | −0,1 | fim do jogo |
  | Cartão amarelo | −1 | ao vivo |
  | Cartão vermelho | −3 | ao vivo |
  | Gol contra | −3 | ao vivo |
  | Técnico: vitória / empate | +3 / +1 | ao vivo |

- **Preço dinâmico:**
  - depois de cada rodada, `variação = k × (pontos − mínimo para valorizar)`, com teto de alta e de baixa;
  - preço mínimo de 1;
  - quem não jogou não muda.
  - Preço inicial: pela média da temporada anterior (se houver dados) ou um padrão por posição.
- **"Mínimo para valorizar"** aparece em cada jogador, como no Cartola.

## 7. Telas
1. **Meu time:** campinho com a formação, banco de reservas, capitão, saldo, patrimônio e contagem regressiva do mercado.
2. **Mercado:**
   - filtro por posição, time, preço e "só quem joga";
   - ordenar por média, preço e variação;
   - em cada jogador: média, média em casa e fora, últimos 5 jogos e mínimo para valorizar.
3. **Ficha do jogador:** jogos, médias por estatística (gols, assistências, finalizações, defesas, faltas, cartões), casa/fora e gráfico de preço.
4. **Liga do servidor:**
   - ranking da rodada, do mês e do campeonato;
   - texto de premiação do dono;
   - escalações dos outros (só com o mercado fechado);
   - parciais.
5. **Configuração (dono):** campeonatos ligados, nome da moeda, texto de premiação, multiplicador do capitão e liga aberta ou fechada.
6. **Depois:** taça e placa no perfil para o campeão da liga; aviso "mercado fecha em 1 h".

## 8. O que dá e o que não dá para fazer igual ao Cartola
**Dá para fazer:**
- escalação com formações, técnico, capitão e reservas automáticas;
- mercado que abre e fecha, preço dinâmico, valorização, patrimônio e "mínimo para valorizar";
- ligas (por servidor), ranking por rodada, mês e campeonato, e liga mata-mata entre os membros (opcional, depois);
- escalação dos outros só depois que o mercado fecha;
- parciais durante os jogos (gols, cartões e pênaltis ao vivo; o resto no apito final);
- médias, média em casa e fora, histórico e "mais escalados" do servidor;
- scouts: gol, assistência, finalização no gol e para fora, falta sofrida e cometida, impedimento, cartões, gol contra, defesa, gol sofrido, jogo sem sofrer gol e resultado do técnico;
- suspensão por cartões, aproximada (contamos os amarelos e vermelhos).

**Também dá, pela narração lance a lance que vem no resumo do jogo** (testado em 23 jogos do Brasileirão 2026; o resumo já é buscado, então sem chamada extra):
- **pênalti sofrido (PS):** "Penalty Flamengo. Jorge Carrascal draws a foul in the penalty area.";
- **pênalti cometido (PC):** "Penalty conceded by Marco Moreno (Bahia) after a foul in the penalty area.";
- **bola na trave (FT):** "Neymar (Santos) hits the right post…" e "…hits the bar…" (13 vezes nos 23 jogos);
- **pênalti perdido (PP) e defendido (DP):** pênalti marcado sem "Penalty - Scored" logo depois = perdido. Se a narração disser que foi defendido, o goleiro ganha a defesa de pênalti. Nos 23 jogos testados não houve pênalti perdido, então essa parte vai ser testada com um jogo em que isso aconteceu;
- **gol contra (GC):** vem direto ("Own Goal", por jogador).

**Não dá (com fontes grátis):**
- **desarme (DS) por jogador**: a ESPN só dá o total do time, nem a narração cita. Só com API paga.
- **status "provável / dúvida / contundido"** e escalação provável: nenhuma fonte grátis confiável.
- **todos os scouts ao vivo**: só gols, cartões e pênaltis ao vivo; o resto no fim de cada jogo.
- **fotos dos jogadores e escudos oficiais**: por direito de imagem e marca. Usamos escudo genérico com as cores do time.
- **premiação em dinheiro dentro do app**: por escolha e por segurança legal. Só o texto do dono.

## 9. Fases (cada uma é um PR, sem release até você liberar)
1. **Dados:**
   - tabelas (campeonato, time, jogador, jogo, rodada, estatística por jogo);
   - adaptadores do football-data e da ESPN;
   - agendador com o orçamento de chamadas;
   - testes com respostas salvas, sem chamar a internet nos testes.
2. **Pontuação e preço:** cálculo dos pontos, valorização e médias (com testes).
3. **Meu time e mercado:** escalar, capitão, reservas, fechar e abrir o mercado.
4. **Liga do servidor:** configuração do dono (campeonatos, moeda, premiação), ranking e escalações escondidas até fechar.
5. **Telas no app:** aba Fantasy com coroa, abaixo de Retrospectiva.
6. **Parciais ao vivo** pelo placar geral.
7. **Depois:** mais ligas, campeonatos fora do football-data (Série B, Europa League, Libertadores, Copa do Brasil), taças no perfil e avisos.

O MVP (fases 1 a 5) é só **Brasileirão Série A**, para estar pronto no começo do Brasileirão 2027. As outras ligas aprovadas entram ligando-as, porque o código é o mesmo.

## 10. Antes de começar
- [ ] Você aprova a lista de campeonatos (seção 2).
- [ ] Você cria a chave grátis do football-data.org (https://www.football-data.org/client/register) e coloca em `backend/.env` como `FOOTBALL_DATA_TOKEN=...`. O Pedro coloca a mesma linha no servidor dele.
- [ ] O Pedro roda o `atualizar.sh` a cada fase com backend.
- [ ] Conferir quando a ESPN e o football-data publicam a tabela e os elencos de 2027.
