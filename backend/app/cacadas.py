"""Caçada das datas: em cada data do calendário tem um item escondido no app.

Quem acha ganha a placa daquela data (para sempre) e os servidores da pessoa ficam sabendo, com uma piada.
As datas são as mesmas de lib/eventos-app.ts (CALENDAR) e os itens, os de lib/cacadas.ts: HUNTS.
Dia da Mulher e Consciência Negra ficam de fora de propósito: ali não cabe piada.
"""

from __future__ import annotations

from datetime import date, timedelta
from typing import Iterable, NamedTuple


class Hunt(NamedTuple):
    date: str  # nome da data
    icon: str
    item: str
    title: str  # nome da placa
    how: str
    joke: str  # {n} = nome de quem achou
    deco: str = ""  # os grandes também dão uma moldura


HUNTS: dict[str, Hunt] = {
    "carnaval": Hunt("Carnaval", "🎭", "a máscara", "Folião Perdido", "Achou a máscara do Carnaval", "{n} achou a máscara. O resto da fantasia ninguém sabe."),
    "pascoa": Hunt("Páscoa", "🥚", "o ovo", "Caçador de Ovos", "Achou o ovo da Páscoa", "{n} caiu de boca no ovo."),
    "mentira": Hunt("Dia da Mentira", "🤡", "o nariz de palhaço", "Trouxa Oficial", "Caiu no 1º de abril", "{n} achou um prêmio de R$ 1 milhão. Mentira, é um nariz de palhaço."),
    "tiradentes": Hunt("Tiradentes", "🦷", "o dente", "Banguela", "Achou o dente de Tiradentes", "{n} achou um dente. Confiram se não é o dele."),
    "trabalho": Hunt("Dia do Trabalho", "📘", "a carteira de trabalho", "CLT Raiz", "Achou a carteira de trabalho", "{n} achou uma carteira de trabalho e saiu correndo."),
    "maes": Hunt("Dia das Mães", "🩴", "o chinelo", "Sobrevivente do Chinelo", "Achou o chinelo da mãe", "{n} achou o chinelo. Com a testa."),
    "namorados": Hunt("Namorados", "💘", "a flecha do cupido", "Flechado", "Achou a flecha do cupido", "{n} levou a flechada por trás e nem reclamou."),
    "junina": Hunt("Festa Junina", "🌽", "o milho", "Rei da Espiga", "Achou o milho do arraiá", "{n} agarrou a espiga e não quer largar."),
    "amigo": Hunt("Dia do Amigo", "🤝", "a pulseira da amizade", "Parça de Fé", "Achou a pulseira da amizade", "{n} achou a pulseira da amizade. Agora só falta o amigo."),
    "pais": Hunt("Dia dos Pais", "🍮", "o pavê", "Tio do Pavê", "Achou o pavê do Dia dos Pais", "{n} achou o pavê. Já sabemos: é pra comer."),
    "dia-gamer": Hunt("Dia do Gamer", "🎮", "o cartucho", "Sopra que Pega", "Achou o cartucho perdido", "{n} achou o cartucho e já meteu a boca para soprar."),
    "independencia": Hunt("Independência", "⚔️", "a espada", "Grito do Ipiranga", "Achou a espada da Independência", "{n} achou a espada e gritou. Os vizinhos reclamaram."),
    "criancas": Hunt("Dia das Crianças", "🍭", "o pirulito", "Criança Grande", "Achou o pirulito", "{n} achou o pirulito e não dividiu com ninguém."),
    "terror": Hunt("Noite do Medo", "🎃", "a abóbora", "Borrou as Calças", "Achou a abóbora na Noite do Medo", "{n} achou a abóbora. A cueca não resistiu."),
    "republica": Hunt("República", "🎩", "o chapéu do marechal", "Marechal do Sofá", "Achou o chapéu do marechal", "{n} achou o chapéu e já quer mandar em todo mundo."),
    "natal": Hunt("Natal", "🎅", "o saco do Papai Noel", "Mão no Saco", "Achou o saco do Papai Noel", "{n} meteu a mão no saco do Papai Noel."),
    "virada": Hunt("Virada", "🍾", "a rolha", "Estourou Cedo", "Achou a rolha da virada", "{n} estourou antes da meia-noite. Acontece."),
    "colmeia": Hunt("Operação Colmeia", "🍯", "o pote de mel", "Ferroada Certeira", "Achou o pote de mel da Operação Colmeia", "{n} achou o pote de mel. As abelhas já têm o endereço."),
    "eclipse": Hunt("Eclipse", "🕶️", "os óculos do eclipse", "Viu o Eclipse", "Achou os óculos do eclipse", "{n} achou os óculos do eclipse. Mas olhou antes de pôr."),
    "inverno": Hunt("Porta do Inverno", "🗝️", "a chave", "Achou a Passagem", "Achou a chave da Porta do Inverno", "{n} achou a chave, entrou no armário e não volta tão cedo."),
    "tita": Hunt("Alerta de Titã", "🐾", "a pegada", "Pisado pelo Titã", "Achou a pegada do titã", "{n} achou a pegada. Por baixo dela."),
    "reino": Hunt("Reino Perdido", "🪙", "a moeda antiga", "Quebrador de Vaso", "Achou a moeda do Reino Perdido", "{n} quebrou 47 vasos para achar uma moeda.", "reino"),
    "dragoes": Hunt("Voo dos Dragões", "🥚", "o ovo de dragão", "Domador de Sofá", "Achou o ovo de dragão", "{n} achou um ovo de dragão e perguntou se dá para fritar."),
    "galaxia": Hunt("Sinal da Galáxia", "💎", "o cristal", "Piloto Sem Carteira", "Achou o cristal da galáxia", "{n} achou o cristal, ligou a nave e bateu no portão.", "galaxia"),
    "teias": Hunt("Cidade nas Teias", "🕸️", "a teia", "Preso no Teto", "Achou a teia no canto do app", "{n} subiu pela parede e agora ninguém consegue descer."),
    "copa": Hunt("Copa em casa", "📯", "o apito", "Torcida Reunida", "Achou o apito da Copa", "{n} achou o apito e já marcou pênalti para o Brasil.", "copa"),
    "pantano": Hunt("Volta ao Pântano", "🧅", "a cebola", "Dono do Brejo", "Achou a cebola do pântano", "{n} achou a cebola. Tem camadas, e o cheiro também."),
    "blocos": Hunt("Mundo em Blocos", "⛏️", "a picareta", "Cavou Reto", "Achou a picareta do Mundo em Blocos", "{n} cavou reto para baixo. Era lava."),
    "sexta-treze": Hunt("Sexta-feira 13", "🐇", "o pé de coelho", "Pé de Azar", "Achou o pé de coelho na sexta-feira 13", "{n} achou o pé de coelho. O coelho também não teve sorte."),
    "esgoto": Hunt("Turma do Esgoto", "🍕", "a fatia de pizza", "Rei do Bueiro", "Achou a pizza no bueiro", "{n} achou uma fatia no bueiro. Já comeu."),
    "amarela": Hunt("Cidade Amarela", "🍩", "a rosquinha", "Só Mais Uma", "Achou a rosquinha da Cidade Amarela", "{n} achou a rosquinha. Jurou que era a última, na décima."),
    "gelo": Hunt("Reino de Gelo", "❄️", "o floco", "Coração Gelado", "Achou o floco do Reino de Gelo", "{n} achou o floco e lambeu. Ficou com a língua presa."),
    "premiacao": Hunt("Noite da premiação", "🔮", "a bola de cristal", "Bola de Cristal", "Achou a bola de cristal na noite da premiação", "{n} achou a bola de cristal e viu o próprio jogo perder."),
    "anel": Hunt("Rumo à Montanha", "💍", "o anel velho", "Não Largo Esse Anel", "Achou o anel no caminho da montanha", "{n} achou o anel e está falando sozinho desde então."),
    "sotao": Hunt("A Porta Trancada", "🔑", "a chave do sótão", "Ouviu Atrás da Porta", "Achou a chave do sótão", "{n} achou a chave do sótão. A patroa quer saber como."),
    "caco": Hunt("Mundos Quebrados", "🧩", "o caco", "Colou os Cacos", "Achou o caco dos Mundos Quebrados", "{n} colou os cacos com fita. O universo agradece."),
    "portas": Hunt("Noite das Três Portas", "🚪", "os três itens", "Mestre das Portas", "Achou o anel, a chave do sótão e o caco", "{n} abriu as três portas e deixou todas batendo.", "portas"),
}
PREFIX = "caca:"  # em user_secrets: "caca:pascoa-2027" (uma por ano); no selo do nome: "caca:pascoa"


# acontece uma vez só: depois que acaba, some do app (quem ganhou a placa ou o selo fica com ele). Mesmas datas de
# lib/eventos-app.ts (ONCE). Mudou a estreia? Uma linha aqui e uma lá.
ONCE: dict[str, tuple[int, tuple[tuple[str, str], ...]]] = {
    "colmeia": (2027, (("01-14", "01-17"),)),
    "eclipse": (2027, (("02-06", "02-06"),)),
    "inverno": (2027, (("02-11", "02-14"),)),
    "tita": (2027, (("03-25", "03-26"),)),
    "reino": (2027, (("04-29", "05-02"),)),
    "dragoes": (2027, (("05-20", "05-23"),)),
    "galaxia": (2027, (("05-27", "05-30"),)),
    "teias": (2027, (("06-17", "06-20"),)),
    "copa": (2027, (("06-24", "06-24"), ("06-29", "06-29"), ("07-04", "07-04"), ("07-25", "07-25"))),
    "pantano": (2027, (("06-30", "07-03"),)),
    "blocos": (2027, (("07-22", "07-25"),)),
    "esgoto": (2027, (("08-14", "08-16"),)),
    "amarela": (2027, (("09-02", "09-05"),)),
    "gelo": (2027, (("11-24", "11-27"),)),
    "anel": (2027, (("12-11", "12-12"), ("12-17", "12-17"))),
    "sotao": (2027, (("12-13", "12-14"), ("12-17", "12-17"))),
    "caco": (2027, (("12-15", "12-16"), ("12-17", "12-17"))),
    "portas": (2027, (("12-17", "12-17"),)),
}
# não tem item próprio: vem sozinha para quem achou os três
DOORS = ("anel", "sotao", "caco")


def easter(year: int) -> date:
    """Domingo de Páscoa (calendário gregoriano)."""
    a, b, c = year % 19, year // 100, year % 100
    h = (19 * a + b - b // 4 - (b - (b + 8) // 25 + 1) // 3 + 15) % 30
    k = (32 + 2 * (b % 4) + 2 * (c // 4) - h - c % 4) % 7
    m = (a + 11 * h + 22 * k) // 451
    n = h + k - 7 * m + 114
    return date(year, n // 31, n % 31 + 1)


def _sunday(year: int, month: int, nth: int) -> date:
    first = date(year, month, 1)
    return first + timedelta(days=(6 - first.weekday()) % 7 + (nth - 1) * 7)


def fridays13(year: int) -> list[date]:
    return [d for m in range(1, 13) if (d := date(year, m, 13)).weekday() == 4]


def awards_night(year: int) -> date:
    """2ª quinta de dezembro, como costuma ser. Quando anunciarem outra data, muda aqui e em lib/eventos-app.ts."""
    first = date(year, 12, 1)
    return first + timedelta(days=(3 - first.weekday()) % 7 + 7)


def days_of(year: int) -> dict[str, tuple[date, date]]:
    """Primeiro e último dia de cada caçada que volta todo ano (a da virada termina no ano seguinte)."""
    e = easter(year)

    def d(month: int, day: int, last: int | None = None) -> tuple[date, date]:
        return date(year, month, day), date(year, month, last or day)

    maes, pais = _sunday(year, 5, 2), _sunday(year, 8, 2)
    return {
        "carnaval": (e - timedelta(days=50), e - timedelta(days=46)),
        "pascoa": (e - timedelta(days=2), e),
        "mentira": d(4, 1),
        "tiradentes": d(4, 21),
        "trabalho": d(5, 1),
        "maes": (maes, maes),
        "namorados": d(6, 10, 12),
        "junina": d(6, 22, 29),
        "amigo": d(7, 20),
        "pais": (pais, pais),
        "dia-gamer": d(8, 29),
        "independencia": d(9, 7),
        "criancas": d(10, 12),
        "terror": d(10, 29, 31),
        "republica": d(11, 15),
        "natal": d(12, 20, 26),
        "premiacao": (awards_night(year), awards_night(year)),
        "virada": (date(year, 12, 27), date(year + 1, 1, 1)),
    }


def live_on(today: date) -> dict[str, int]:
    """Caçadas valendo hoje -> ano em que começaram."""
    out = {h: y for y in (today.year - 1, today.year) for h, (a, b) in days_of(y).items() if a <= today <= b}
    if today in fridays13(today.year):
        out["sexta-treze"] = today.year
    md = f"{today:%m-%d}"
    out |= {h: y for h, (y, spans) in ONCE.items() if y == today.year and any(a <= md <= b for a, b in spans)}
    return out


def is_over(hunt: str, today: date) -> bool:
    """Só acontecia uma vez e já passou."""
    if hunt not in ONCE:
        return False
    year, spans = ONCE[hunt]
    return f"{today:%Y-%m-%d}" > f"{year}-{spans[-1][1]}"


def reward_of(hunt: str) -> str:
    return "plate:caca_" + hunt.replace("-", "_")


def rewards_of(hunt: str) -> list[str]:
    deco = HUNTS[hunt].deco
    return [reward_of(hunt), *([f"deco:{deco}"] if deco else [])]


_DECO_NAMES = {"reino": "Pedra acesa", "galaxia": "Salto", "copa": "Arquibancada", "portas": "Três portas"}
REWARDS = {reward_of(h): (f"Placa {x.title}", "lendario") for h, x in HUNTS.items()} | {
    f"deco:{d}": (f"Moldura {n}", "lendario") for d, n in _DECO_NAMES.items()
}


def found_in(codes: Iterable[str]) -> list[str]:
    """Caçadas que a pessoa já achou em algum ano, na ordem do calendário."""
    got = {c[len(PREFIX):].rsplit("-", 1)[0] for c in codes if c.startswith(PREFIX)}
    return [h for h in HUNTS if h in got]


def joke_text(hunt: str, name: str) -> str:
    """O anúncio. O nome é de quem achou: não pode marcar ninguém nem mexer na formatação."""
    safe = name.replace("@", "@\u200b").replace("*", "").replace("`", "").strip() or "Alguém"
    x = HUNTS[hunt]
    return f"{x.icon} {x.joke.replace('{n}', f'**{safe}**')}"
