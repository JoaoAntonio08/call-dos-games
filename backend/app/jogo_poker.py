"""Poker (Texas Hold'em) com fichas de brincadeira: ninguém aposta nada de verdade.

- 2 a 8 na mesa, cada um começa com 1000 fichas. Blinds 10/20, dobram a cada 10 mãos.
- Cada um recebe 2 cartas; na mesa saem 3 (flop), 1 (turn) e 1 (river), com apostas entre elas.
- Ações: desistir, passar, pagar, apostar/aumentar (no mínimo o último aumento) e all-in.
- All-in com potes paralelos: cada um só disputa o que conseguiu cobrir.
- Quem fica sem fichas sai da mesa e assiste; ganha quem ficar com todas.
- No duelo (2 pessoas) o botão é o small blind e fala primeiro antes do flop.

Quem manda é o servidor: cada um recebe só as próprias cartas; as dos outros só aparecem no showdown.
"""

from __future__ import annotations

import random
from collections import Counter
from itertools import combinations
from typing import TYPE_CHECKING, Any

from .core import err, sid
from .minigames import Game, call_members, throttle

if TYPE_CHECKING:
    from .minigames import ActIn

RANKS = "23456789TJQKA"
SUITS = "cdhs"  # paus, ouros, copas, espadas
MAX_SEATS = 8
STACK = 1000
BLINDS = (10, 20)
LEVEL_HANDS = 10
TURN_SECONDS = 30
SHOW_SECONDS = 6
NAMES = ("Carta alta", "Par", "Dois pares", "Trinca", "Sequência", "Flush", "Full house", "Quadra", "Straight flush", "Royal flush")


def new_deck() -> list[str]:
    deck = [r + s for r in RANKS for s in SUITS]
    random.shuffle(deck)
    return deck


def p(uid: int) -> str:
    return f"<@{sid(uid)}>"


# ------------------------------------------------------------------ avaliação das mãos
def rank5(cards: tuple[str, ...]) -> tuple[int, ...]:
    """Força de 5 cartas: (categoria, desempates...). Maior é melhor."""
    vals = sorted((RANKS.index(c[0]) for c in cards), reverse=True)
    flush = len({c[1] for c in cards}) == 1
    uniq = sorted(set(vals), reverse=True)
    straight_hi = -1
    if len(uniq) == 5:
        if uniq[0] - uniq[4] == 4:
            straight_hi = uniq[0]
        elif uniq == [12, 3, 2, 1, 0]:  # A-2-3-4-5
            straight_hi = 3
    counts = Counter(vals)
    groups = sorted(counts.items(), key=lambda kv: (kv[1], kv[0]), reverse=True)
    shape = [n for _, n in groups]
    order = tuple(v for v, _ in groups)
    if straight_hi >= 0 and flush:
        return (9 if straight_hi == 12 else 8, straight_hi)
    if shape[0] == 4:
        return (7, *order)
    if shape[:2] == [3, 2]:
        return (6, *order)
    if flush:
        return (5, *vals)
    if straight_hi >= 0:
        return (4, straight_hi)
    if shape[0] == 3:
        return (3, *order)
    if shape[:2] == [2, 2]:
        return (2, *order)
    if shape[0] == 2:
        return (1, *order)
    return (0, *vals)


def best_hand(cards: list[str]) -> tuple[tuple[int, ...], tuple[str, ...]]:
    best: tuple[tuple[int, ...], tuple[str, ...]] | None = None
    for combo in combinations(cards, 5):
        r = rank5(combo)
        if best is None or r > best[0]:
            best = (r, combo)
    assert best is not None
    return best


class Poker(Game):
    kind = "poker"
    min_players = 2

    def setup(self, opts: dict[str, Any]) -> None:
        self.events: list[str] = []
        self.start_table(self.players)

    def start_table(self, people: list[int]) -> None:
        if len(people) < 2:
            raise err(400, "O poker precisa de pelo menos 2 pessoas na call.")
        seats = list(people)
        random.shuffle(seats)
        self.order = seats[:MAX_SEATS]
        self.players = list(people)
        for u in people:
            self.score.setdefault(u, 0)
        self.chips = {u: STACK for u in self.order}
        self.button = -1
        self.hand_no = 0
        self.winner: int | None = None
        self.deal()

    # ------------------------------------------------------------ mão
    def blinds(self) -> tuple[int, int]:
        level = self.hand_no // LEVEL_HANDS
        return BLINDS[0] * 2**level, BLINDS[1] * 2**level

    def seated(self) -> list[int]:
        """Quem ainda tem fichas, na ordem da mesa."""
        return [u for u in self.order if self.chips.get(u, 0) > 0]

    def deal(self) -> None:
        self.cancel_timer()
        alive = self.seated()
        if len(alive) < 2:
            self._finish(alive[0] if alive else None)
            return
        self.hand_no += 1
        n = len(self.order)
        # o botão anda para o próximo que ainda tem fichas
        b = self.button
        for _ in range(n):
            b = (b + 1) % n
            if self.chips.get(self.order[b], 0) > 0:
                break
        self.button = b
        self.deck = new_deck()
        self.in_hand = [u for u in self.ring_from(b + 1) if self.chips.get(u, 0) > 0]
        self.holes = {u: [self.deck.pop(), self.deck.pop()] for u in self.in_hand}
        self.board: list[str] = []
        self.folded: set[int] = set()
        self.bet = {u: 0 for u in self.in_hand}  # nesta rodada de apostas
        self.put = {u: 0 for u in self.in_hand}  # na mão inteira (para os potes paralelos)
        self.street = "preflop"
        self.shown: dict[int, dict[str, Any]] = {}
        self.payouts: list[dict[str, Any]] = []
        sb, bb = self.blinds()
        btn = self.order[b]
        if len(self.in_hand) == 2:
            sb_u, bb_u = btn, next(u for u in self.in_hand if u != btn)
        else:
            sb_u, bb_u = self.in_hand[0], self.in_hand[1]
        self.sb_u, self.bb_u = sb_u, bb_u
        self._post(sb_u, sb)
        self._post(bb_u, bb)
        self.current = bb
        self.min_raise = bb
        self.acted: set[int] = set()
        self.phase = "play"
        self.stage += 1
        self.to_act = self._next_after(bb_u)
        self._log(f"Mão {self.hand_no}: blinds {sb}/{bb}.")
        self._settle_if_needed()

    def ring_from(self, start: int) -> list[int]:
        n = len(self.order)
        return [self.order[(start + i) % n] for i in range(n)]

    def _post(self, uid: int, amount: int) -> None:
        amount = min(amount, self.chips[uid])
        self.chips[uid] -= amount
        self.bet[uid] += amount
        self.put[uid] += amount

    def live(self) -> list[int]:
        """Ainda disputando o pote."""
        return [u for u in self.in_hand if u not in self.folded]

    def can_act(self, uid: int) -> bool:
        return uid not in self.folded and self.chips.get(uid, 0) > 0

    def needs(self, uid: int) -> bool:
        """Ainda precisa falar nesta rodada: não falou, ou alguém aumentou depois."""
        return self.can_act(uid) and (uid not in self.acted or self.bet[uid] < self.current)

    def _next_after(self, uid: int | None) -> int | None:
        if uid is None:
            return None
        i = self.in_hand.index(uid)
        n = len(self.in_hand)
        for k in range(1, n + 1):
            u = self.in_hand[(i + k) % n]
            if self.needs(u):
                return u
        return None

    def _round_done(self) -> bool:
        return not any(self.needs(u) for u in self.in_hand)

    def _settle_if_needed(self) -> None:
        """Depois de cada jogada: passa a vez, abre a próxima carta ou vai para o showdown."""
        live = self.live()
        if len(live) == 1:
            self._award_uncontested(live[0])
            return
        if self.to_act is not None and not self._round_done():
            self.schedule(TURN_SECONDS, self._timeout)
            return
        # rodada fechada: se só um (ou ninguém) ainda pode apostar, abre a mesa toda
        while True:
            for u in self.in_hand:
                self.bet[u] = 0
            self.current = 0
            self.min_raise = self.blinds()[1]
            self.acted = set()
            if self.street == "river":
                self._showdown()
                return
            self._next_street()
            actors = [u for u in self.in_hand if self.can_act(u)]
            if len(actors) >= 2:
                self.to_act = self._first_after_button()
                self.schedule(TURN_SECONDS, self._timeout)
                return

    def _first_after_button(self) -> int | None:
        n = len(self.order)
        for k in range(1, n + 1):
            u = self.order[(self.button + k) % n]
            if u in self.in_hand and self.can_act(u):
                return u
        return None

    def _next_street(self) -> None:
        self.deck.pop()  # queima uma
        if self.street == "preflop":
            self.board += [self.deck.pop() for _ in range(3)]
            self.street = "flop"
        elif self.street == "flop":
            self.board.append(self.deck.pop())
            self.street = "turn"
        else:
            self.board.append(self.deck.pop())
            self.street = "river"

    def pot(self) -> int:
        return sum(self.put.values())

    # ------------------------------------------------------------ fim da mão
    def _award_uncontested(self, uid: int) -> None:
        total = self.pot()
        self.chips[uid] += total
        self.payouts = [{"to": uid, "amount": total, "hand": None}]
        self._log(f"{p(uid)} levou {total} fichas (todo mundo desistiu).")
        self._after_hand()

    def _showdown(self) -> None:
        live = self.live()
        ranks: dict[int, tuple[int, ...]] = {}
        for u in live:
            r, five = best_hand(self.holes[u] + self.board)
            ranks[u] = r
            self.shown[u] = {"cards": self.holes[u], "name": NAMES[r[0]], "best": list(five)}
        # potes em camadas: cada nível de aposta forma um pote com quem chegou até ele
        levels = sorted({self.put[u] for u in self.in_hand if self.put[u] > 0})
        prev = 0
        won: Counter[int] = Counter()
        order_from_button = self.ring_from(self.button + 1)
        for lvl in levels:
            layer = sum(min(self.put[u], lvl) - min(self.put[u], prev) for u in self.in_hand)
            eligible = [u for u in live if self.put[u] >= lvl]
            prev = lvl
            if layer <= 0:
                continue
            if not eligible:
                # só quem desistiu chegou até aqui: o pote vai para quem ainda disputa
                eligible = live
            top = max(ranks[u] for u in eligible)
            winners = [u for u in order_from_button if u in eligible and ranks[u] == top]
            share, odd = divmod(layer, len(winners))
            for i, u in enumerate(winners):
                won[u] += share + (1 if i < odd else 0)
        for u, amount in won.items():
            if self.chips[u] == 0:
                # foi de all-in e levou: conquista secreta (entregue em _reward_end, que pode esperar o banco)
                self.allin_won = [*getattr(self, "allin_won", []), u]
            self.chips[u] += amount
            self.payouts.append({"to": u, "amount": amount, "hand": NAMES[ranks[u][0]]})
            self._log(f"{p(u)} levou {amount} fichas com {NAMES[ranks[u][0]].lower()}.")
        self._after_hand()

    def _after_hand(self) -> None:
        self.cancel_timer()
        self.to_act = None
        busted = [u for u in self.in_hand if self.chips.get(u, 0) == 0]
        for u in busted:
            self._log(f"{p(u)} ficou sem fichas.")
        alive = self.seated()
        if len(alive) <= 1:
            self._finish(alive[0] if alive else None)
            return
        self.phase = "show"
        self.schedule(SHOW_SECONDS, self._next_hand)

    async def _next_hand(self) -> None:
        self.deal()

    def _finish(self, uid: int | None) -> None:
        self.cancel_timer()
        self.phase = "end"
        self.to_act = None
        self.winner = uid
        if uid is not None:
            self.score[uid] = self.score.get(uid, 0) + 1
            self._log(f"{p(uid)} ficou com todas as fichas!")

    async def _timeout(self) -> None:
        uid = self.to_act
        if self.phase != "play" or uid is None:
            return
        if self.bet[uid] >= self.current:
            self._log(f"{p(uid)} demorou e passou.")
            self._do(uid, "passar", 0)
        else:
            self._log(f"{p(uid)} demorou e desistiu.")
            self._do(uid, "desistir", 0)
        await self._reward_end()

    async def _reward_end(self) -> None:
        for u in getattr(self, "allin_won", []):
            await self.give("allin", u)
        self.allin_won = []
        if self.phase == "end" and self.winner is not None:
            await self.give("win", self.winner)

    def _log(self, text: str) -> None:
        self.events = (self.events + [text])[-8:]

    # ------------------------------------------------------------ quem saiu da call
    def check(self) -> bool:
        if self.phase == "end":
            return False
        here = set(call_members(self.cid))
        gone = [u for u in self.order if u not in here and self.chips.get(u, 0) > 0]
        if not gone:
            return False
        for u in gone:
            # quem saiu desiste da mão e deixa as fichas na mesa (some da disputa)
            if self.phase == "play" and u in self.in_hand and u not in self.folded:
                self.folded.add(u)
                self.acted.add(u)
            self.chips[u] = 0
            self._log(f"{p(u)} saiu da call e deixou a mesa.")
        if self.phase == "play":
            if self.to_act in gone:
                self.to_act = self._next_after(self.to_act)
            self._settle_if_needed()
        elif len(self.seated()) <= 1:
            alive = self.seated()
            self._finish(alive[0] if alive else None)
        return True

    # ------------------------------------------------------------ ações
    async def act(self, uid: int, body: "ActIn") -> dict[str, Any] | None:
        a = body.action
        if a == "nova":
            if self.phase != "end":
                raise err(400, "Terminem esta partida antes.")
            self.events = []
            self.start_table(call_members(self.cid))
            return None
        if self.phase != "play":
            raise err(400, "Espere a próxima mão.")
        if uid not in self.in_hand or uid in self.folded:
            raise err(403, "Você não está nesta mão.")
        if self.to_act != uid:
            raise err(400, "Não é a sua vez.")
        if throttle(uid, 0.3):
            raise err(429, "Calma, uma jogada de cada vez.")
        self._do(uid, a, int(body.amount or 0))
        await self._reward_end()
        return None

    def _do(self, uid: int, a: str, amount: int) -> None:
        owe = self.current - self.bet[uid]
        stack = self.chips[uid]
        if a == "desistir":
            self.folded.add(uid)
        elif a == "passar":
            if owe > 0:
                raise err(400, "Tem aposta na mesa: pague, aumente ou desista.")
        elif a == "pagar":
            if owe <= 0:
                raise err(400, "Não tem nada para pagar: passe ou aposte.")
            self._post(uid, owe)
            if self.chips[uid] == 0:
                self._log(f"{p(uid)} foi de all-in pagando.")
        elif a in ("apostar", "allin"):
            # amount = até quanto a aposta dele vai nesta rodada (total, não o acréscimo)
            target = self.bet[uid] + stack if a == "allin" else amount
            if target > self.bet[uid] + stack:
                raise err(400, "Você não tem fichas para isso.")
            raise_by = target - self.current
            all_in = target == self.bet[uid] + stack
            if raise_by <= 0 and not all_in:
                raise err(400, "A aposta precisa passar da atual.")
            if 0 < raise_by < self.min_raise and not all_in:
                raise err(400, f"O aumento mínimo é {self.min_raise}.")
            self._post(uid, target - self.bet[uid])
            if target > self.current:
                full = raise_by >= self.min_raise
                if full:
                    self.min_raise = raise_by
                    # aumento completo reabre a rodada para todo mundo
                    self.acted = set()
                self.current = target
            word = "all-in" if self.chips[uid] == 0 else ("aumentou para" if owe > 0 or self.street == "preflop" else "apostou")
            self._log(f"{p(uid)} {word} {target if word != 'all-in' else ''}".rstrip() + ".")
        else:
            raise err(400, "Jogada desconhecida.")
        self.acted.add(uid)
        self.to_act = self._next_after(uid)
        self._settle_if_needed()

    # ------------------------------------------------------------ o que cada um vê
    def view(self, uid: int) -> dict[str, Any]:
        playing = self.phase == "play"
        me_in = uid in getattr(self, "in_hand", []) and uid not in self.folded
        owe = max(0, self.current - self.bet.get(uid, 0)) if me_in else 0
        stack = self.chips.get(uid, 0)
        sb, bb = self.blinds()
        seats = []
        for i, u in enumerate(self.order):
            show = self.shown.get(u)
            seats.append(
                {
                    "id": sid(u),
                    "chips": self.chips.get(u, 0),
                    "bet": self.bet.get(u, 0),
                    "in": u in self.in_hand,
                    "folded": u in self.folded,
                    "allin": u in self.in_hand and self.chips.get(u, 0) == 0 and u not in self.folded,
                    "button": i == self.button,
                    "sb": u == getattr(self, "sb_u", None),
                    "bb": u == getattr(self, "bb_u", None),
                    "cards": show["cards"] if show else None,
                    "hand_name": show["name"] if show else None,
                }
            )
        my_turn = playing and self.to_act == uid
        return {
            "seats": seats,
            "board": self.board,
            "pot": self.pot(),
            "street": self.street,
            "blinds": [sb, bb],
            "hand_no": self.hand_no,
            "to_act": sid(self.to_act) if playing and self.to_act else None,
            "current": self.current,
            "hole": self.holes.get(uid) if uid in self.holes else None,
            "my_hand": NAMES[best_hand(self.holes[uid] + self.board)[0][0]] if uid in self.holes and len(self.board) >= 3 else None,
            "owe": min(owe, stack),
            "min_to": min(self.current + self.min_raise, self.bet.get(uid, 0) + stack) if my_turn else None,
            "max_to": self.bet.get(uid, 0) + stack if my_turn else None,
            "my_bet": self.bet.get(uid, 0),
            "payouts": [{"to": sid(x["to"]), "amount": x["amount"], "hand": x["hand"]} for x in self.payouts],
            "best": {sid(u): s["best"] for u, s in self.shown.items()},
            "winner": sid(self.winner) if self.winner else None,
            "events": self.events,
            "watching": uid not in self.order or self.chips.get(uid, 0) == 0 and self.phase != "show",
        }
