# Privacidade: guia de quem cuida do app

Contato público: `kairos.interactiveoficial@gmail.com`. A página para a turma é `/privacidade` (`app/privacidade/page.tsx`).
Este guia é prático e não substitui orientação de um advogado.

## Mudou o que o app guarda?

1. Atualize a página `/privacidade` e a data dela.
2. Se é dado de pessoa, inclua em `backend/app/meus_dados.py` (Baixar meus dados).
3. Se vai para um serviço novo, inclua na tabela abaixo.

## Chegou um pedido por e-mail

1. Confirme que a pessoa é dona da conta: o e-mail tem de ser o mesmo do cadastro. Nunca peça a senha.
2. Mostre o caminho no app: **Configurações › Conta** tem Baixar meus dados e Apagar conta.
3. Se ela não consegue entrar ou quer algo a mais, resolva com quem hospeda e responda em até **15 dias**.
4. Anote a data do pedido, o que foi pedido e o que foi feito.

## Se dados vazarem

**Na hora**

1. Pare o vazamento: tire do ar o que for preciso e troque as chaves do `backend/.env` que podem ter sido vistas (leia o comentário de cada uma no `.env.example` antes).
2. Não apague registros. Copie os do servidor e anote a hora em que cada coisa foi descoberta.

**No mesmo dia**

3. Responda por escrito: o que vazou, de quantas pessoas, desde quando, por onde, e se havia senha, conversa ou dado de menor de idade.
4. Se senhas podem ter vazado, encerre as sessões e peça senha nova a todos.

**Em até 3 dias úteis**

5. Se houver risco relevante para as pessoas, avise a ANPD (<https://www.gov.br/anpd>) e as pessoas atingidas.
   Para agente de pequeno porte o prazo dobra, mas trabalhe com 3. Na dúvida sobre o risco, fale com um advogado no mesmo dia.
6. O aviso às pessoas diz, em português simples: o que aconteceu, quais dados, o que já foi feito, o que elas devem fazer e o contato.

**Depois**

7. Guarde o registro do caso por pelo menos **5 anos**, mesmo se não precisou avisar ninguém.

## Serviços de fora

Quem hospeda confere e preenche as duas últimas colunas (fora do GitHub, se tiver algo sensível).

| Serviço | O que recebe | Ligado? | País e termos conferidos em |
|---|---|---|---|
| Cloudflare | IP e acessos ao site e à API | | |
| Google (login) | Identificação da conta Google | | |
| YouTube | IP e uso do player | | |
| Resend | E-mail de quem pediu senha nova | | |
| LiveKit (Cloud ou próprio) | Voz e vídeo de passagem | | |
| GIPHY | Texto da busca, sem identificar; IP ao carregar o GIF | | |
| Steam | ID da Steam | | |
| Spotify | Autorização da conta | | |
| Discord | Mensagens, nome, foto e voz dos canais ligados | | |
| Esri | IP ao abrir o mapa | | |
| Serviços de aviso dos navegadores | Endereço do aparelho e aviso criptografado | | |
