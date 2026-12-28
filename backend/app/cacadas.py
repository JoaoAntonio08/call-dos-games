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
}
PREFIX = "caca:"  # em user_secrets: "caca:pascoa-2027" (uma por ano); no selo do nome: "caca:pascoa"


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


def days_of(year: int) -> dict[str, tuple[date, date]]:
    """Primeiro e último dia de cada caçada (a da virada termina no ano seguinte)."""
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
        "virada": (date(year, 12, 27), date(year + 1, 1, 1)),
    }


def live_on(today: date) -> dict[str, int]:
    """Caçadas valendo hoje -> ano em que começaram."""
    return {h: y for y in (today.year - 1, today.year) for h, (a, b) in days_of(y).items() if a <= today <= b}


def reward_of(hunt: str) -> str:
    return "plate:caca_" + hunt.replace("-", "_")


REWARDS = {reward_of(h): (f"Placa {x.title}", "lendario") for h, x in HUNTS.items()}


def found_in(codes: Iterable[str]) -> list[str]:
    """Caçadas que a pessoa já achou em algum ano, na ordem do calendário."""
    got = {c[len(PREFIX):].rsplit("-", 1)[0] for c in codes if c.startswith(PREFIX)}
    return [h for h in HUNTS if h in got]


def joke_text(hunt: str, name: str) -> str:
    """O anúncio. O nome é de quem achou: não pode marcar ninguém nem mexer na formatação."""
    safe = name.replace("@", "@\u200b").replace("*", "").replace("`", "").strip() or "Alguém"
    x = HUNTS[hunt]
    return f"{x.icon} {x.joke.replace('{n}', f'**{safe}**')}"
