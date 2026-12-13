"""Sem Piedade: jogo de cartas de descarte em que as cartas de compra se empilham sem dó.

Regras da casa (combinadas com o dono do servidor):
- Cores vermelho, amarelo, verde e azul, números de 0 a 9, pular, inverter, +2 e +4.
- +2 e +4 "de volta": somam na pilha e invertem o sentido, então a conta volta para quem mandou.
- +99 (curinga): no máximo 3 no baralho.
- Surpresa (curinga): escolhe a cor e sorteia um efeito.
- Pilha: com compra pendente, só dá para responder com outra carta de compra (soma) ou comprar tudo.
- 0: todas as mãos passam para o lado do sentido do jogo. 7: troca a mão com alguém. 6: descarta junto
  todas as outras cartas da mesma cor.
- Baralho finito: quando a pilha de compra acaba, o descarte (menos a carta de cima) é embaralhado e volta.
- Limite de cartas (25) é opcional: quem chega nele está fora. Sem limite, a graça é alguém com 200 cartas.

Quem manda é o servidor: cada um recebe só a própria mão; dos outros, só a quantidade.
Nos textos do registro, "<@id>" vira o nome da pessoa na tela.
"""

from __future__ import annotations

import random
from typing import TYPE_CHECKING, Any

from .core import err, sid
from .minigames import Game, call_members, throttle

if TYPE_CHECKING:
    from .minigames import ActIn

COLORS = ("vermelho", "amarelo", "verde", "azul")
DRAWS = {"d2": 2, "d4": 4, "r2": 2, "r4": 4, "d99": 99}
WILDS = {"d99", "surp"}
SURPRISES = ("roleta", "todos2", "troca", "repete")
SURPRISE_TEXT = {
    "roleta": "roleta de cor, o próximo compra até sair a cor escolhida.",
    "todos2": "todo mundo (menos quem jogou) compra 2.",
    "troca": "troca de mão com alguém sorteado.",
    "repete": "pula todo mundo, quem jogou joga de novo.",
}
TURN_SECONDS = 30
MAX_PLAYERS = 10
HAND = 7
ROULETTE_MAX = 40


def new_deck(nines: int = 3) -> list[dict[str, Any]]:
    cards: list[dict[str, Any]] = []
    for c in COLORS:
        cards.append({"color": c, "kind": "n", "n": 0})
        for n in range(1, 10):
            cards += [{"color": c, "kind": "n", "n": n}, {"color": c, "kind": "n", "n": n}]
        for k, qty in (("skip", 2), ("rev", 2), ("d2", 2), ("d4", 1), ("r2", 1), ("r4", 1)):
            cards += [{"color": c, "kind": k} for _ in range(qty)]
    cards += [{"color": "", "kind": "surp"} for _ in range(4)]
    cards += [{"color": "", "kind": "d99"} for _ in range(max(0, min(3, nines)))]
    for i, card in enumerate(cards):
        card["id"] = i
    random.shuffle(cards)
    return cards


def p(uid: int) -> str:
    return f"<@{sid(uid)}>"


class SemPiedade(Game):
    kind = "sempiedade"
    min_players = 2

    def setup(self, opts: dict[str, Any]) -> None:
        if len(self.players) > MAX_PLAYERS:
            raise err(400, f"O Sem Piedade vai até {MAX_PLAYERS} pessoas.")
        # "limite" liga a eliminação nas 25 cartas; o padrão é sem limite
        self.limit = 25 if (opts.get("mode") or "") == "limite" else 0
        self.deal()

    # ------------------------------------------------------------ partida
    def deal(self) -> None:
        self.cancel_timer()
        self.draw_pile = new_deck()
        self.discard: list[dict[str, Any]] = []
        self.hands: dict[int, list[dict[str, Any]]] = {u: [] for u in self.players}
        self.order = list(self.players)
        random.shuffle(self.order)
        self.out: list[int] = []
        self.events: list[str] = []
        for _ in range(HAND):
            for u in self.order:
                self.take(u, 1)
        # a primeira carta da mesa é sempre um número
        skipped: list[dict[str, Any]] = []
        while (card := self.draw_pile.pop() if self.draw_pile else None) is not None:
            if card["kind"] == "n":
                self.discard.append(card)
                break
            skipped.append(card)
        self.draw_pile[:0] = skipped
        top = self.discard[-1] if self.discard else {"color": "vermelho", "kind": "n", "n": 0}
        self.color = top["color"]
        self.dir = 1
        self.turn = 0
        self.pending = 0
        self.drew: int | None = None  # carta comprada nesta vez (pode jogar só ela, ou passar)
        self.winner: int | None = None
        self.phase = "play"
        self.stage += 1
        self.arm()

    def arm(self) -> None:
        if self.phase == "play":
            self.schedule(TURN_SECONDS, self.timeout)

    async def timeout(self) -> None:
        await self._timeout()
        await self._rewards()

    async def act(self, uid: int, body: "ActIn") -> dict[str, Any] | None:
        out = await self._act(uid, body)
        await self._rewards()
        return out

    async def _rewards(self) -> None:
        """Vitória (vale para o mês e as conquistas) e o +99 jogado (secreta)."""
        who = getattr(self, "played99", None)
        self.played99 = None
        if who is not None:
            await self.give("mais99", who)
        if self.phase == "end" and self.winner is not None:
            await self.give("win", self.winner)

    async def _timeout(self) -> None:
        """Demorou: compra o que deve (ou 1) e a vez passa."""
        uid = self.current()
        if uid is None:
            return
        if self.pending:
            self._take_pending(uid)
        elif self.drew is None:
            self.take(uid, 1)
            self._log(f"{p(uid)} demorou e comprou 1.")
        self.drew = None
        self._advance(1)
        self._eliminate()
        self.arm()

    # ------------------------------------------------------------ baralho
    def _pop(self) -> dict[str, Any] | None:
        if not self.draw_pile:
            # baralho finito: o descarte volta embaralhado, menos a carta de cima
            if len(self.discard) <= 1:
                return None
            top = self.discard.pop()
            self.draw_pile = self.discard
            random.shuffle(self.draw_pile)
            self.discard = [top]
            self._log("O baralho acabou: o descarte foi embaralhado e voltou.")
        return self.draw_pile.pop()

    def take(self, uid: int, n: int) -> int:
        got = 0
        for _ in range(n):
            card = self._pop()
            if card is None:
                break
            self.hands.setdefault(uid, []).append(card)
            got += 1
        return got

    # ------------------------------------------------------------ vez
    def alive(self) -> list[int]:
        return [u for u in self.order if u not in self.out]

    def current(self) -> int | None:
        alive = self.alive()
        if not alive:
            return None
        self.turn %= len(alive)
        return alive[self.turn]

    def _advance(self, steps: int) -> None:
        alive = self.alive()
        if alive:
            self.turn = (self.turn + self.dir * steps) % len(alive)

    def _log(self, text: str) -> None:
        self.events.append(text)
        self.events = self.events[-6:]

    def playable(self, card: dict[str, Any]) -> bool:
        top = self.discard[-1] if self.discard else None
        if self.pending:
            return card["kind"] in DRAWS
        if card["kind"] in WILDS or card["color"] == self.color:
            return True
        if top is None:
            return False
        if card["kind"] == "n":
            return top["kind"] == "n" and top.get("n") == card.get("n")
        return card["kind"] == top["kind"]

    def _take_pending(self, uid: int) -> None:
        got = self.take(uid, self.pending)
        self._log(f"{p(uid)} comprou {got} da pilha.")
        self.pending = 0

    def _drop(self, uid: int) -> None:
        """Tira alguém da mesa: as cartas voltam para o fundo da pilha e a vez continua certa."""
        cur = self.current()
        self.draw_pile[:0] = self.hands.get(uid, [])
        self.hands[uid] = []
        self.out.append(uid)
        alive = self.alive()
        if not alive:
            return
        if cur in alive:
            self.turn = alive.index(cur)
        else:
            # era a vez de quem saiu: passa para o próximo no sentido do jogo
            self.turn = self.turn % len(alive) if self.dir == 1 else (self.turn - 1) % len(alive)
            self.drew = None

    def _eliminate(self) -> None:
        if self.limit:
            for u in self.alive():
                if len(self.hands.get(u, [])) >= self.limit:
                    self._log(f"{p(u)} chegou a {self.limit} cartas e está fora.")
                    self._drop(u)
        alive = self.alive()
        if len(alive) == 1 and self.phase == "play":
            self._win(alive[0])

    def _win(self, uid: int) -> None:
        self.winner = uid
        self.phase = "end"
        self.cancel_timer()
        self.score[uid] = self.score.get(uid, 0) + 1
        self._log(f"{p(uid)} venceu!")

    # ------------------------------------------------------------ quem saiu da call
    def check(self) -> bool:
        if self.phase != "play":
            return False
        here = set(call_members(self.cid))
        gone = [u for u in self.alive() if u not in here]
        if not gone:
            return False
        was = self.current()
        for u in gone:
            self._drop(u)
        alive = self.alive()
        if len(alive) <= 1:
            if alive:
                self._win(alive[0])
            else:
                self.phase = "end"
                self.cancel_timer()
            return True
        if was in gone:
            self.arm()
        self.notice = "Alguém saiu da call: as cartas voltaram para o baralho."
        return True

    # ------------------------------------------------------------ ações
    async def _act(self, uid: int, body: "ActIn") -> dict[str, Any] | None:
        a = body.action
        if a == "nova":
            if self.phase != "end":
                raise err(400, "Terminem esta partida antes.")
            # quem estava assistindo entra agora
            self.players = call_members(self.cid)[:MAX_PLAYERS]
            if len(self.players) < self.min_players:
                raise err(400, "Precisa de pelo menos 2 pessoas na call.")
            for u in self.players:
                self.score.setdefault(u, 0)
            self.deal()
            return None
        if self.phase != "play":
            raise err(400, "A partida acabou. Comecem outra.")
        if uid not in self.order or uid in self.out:
            raise err(403, "Você está assistindo: entra na próxima partida.")
        if uid != self.current():
            raise err(400, "Não é a sua vez.")
        if throttle(uid, 0.3):
            raise err(429, "Calma.")
        if a == "comprar":
            self._draw(uid)
            return None
        if a == "passar":
            if self.drew is None:
                raise err(400, "Compre antes de passar.")
            self.drew = None
            self._advance(1)
            self.arm()
            return None
        if a == "jogar":
            self._play(uid, body)
            return None
        raise err(400, "Ação desconhecida.")

    def _draw(self, uid: int) -> None:
        if self.pending:
            self._take_pending(uid)
            self._advance(1)
            self._eliminate()
            self.arm()
            return
        if self.drew is not None:
            raise err(400, "Você já comprou: jogue a carta ou passe.")
        if not self.take(uid, 1):
            self._advance(1)  # não sobrou carta em lugar nenhum: só passa
            self.arm()
            return
        card = self.hands[uid][-1]
        self._eliminate()
        if self.phase != "play" or uid in self.out:
            return
        if self.playable(card):
            self.drew = card["id"]
        else:
            self._advance(1)
        self.arm()

    def _play(self, uid: int, body: "ActIn") -> None:
        hand = self.hands.get(uid, [])
        card = next((c for c in hand if c["id"] == body.card), None)
        if card is None:
            raise err(400, "Essa carta não está na sua mão.")
        if self.drew is not None and card["id"] != self.drew:
            raise err(400, "Depois de comprar, só dá para jogar a carta que veio (ou passar).")
        if not self.playable(card):
            raise err(400, "Tem pilha: responda com uma carta de compra ou compre." if self.pending else "Essa carta não serve agora.")
        color = card["color"]
        if card["kind"] in WILDS:
            color = body.color or ""
            if color not in COLORS:
                raise err(400, "Escolha uma cor.")
        target = None
        if card["kind"] == "n" and card.get("n") == 7:
            target = next((u for u in self.alive() if sid(u) == (body.target or "") and u != uid), None)
            if target is None:
                raise err(400, "Escolha com quem trocar a mão.")
        hand.remove(card)
        if card["kind"] == "d99":
            self.played99 = uid  # só conta a jogada que valeu (sem cor escolhida ela volta com erro)
        self.discard.append(card)
        self.color = color
        self.drew = None
        steps = 1
        k = card["kind"]
        if k == "n" and card.get("n") == 6:
            same = [c for c in hand if c["color"] == card["color"]]
            for c in same:
                hand.remove(c)
                self.discard.insert(len(self.discard) - 1, c)
            if same:
                self._log(f"{p(uid)} jogou um 6 e descartou mais {len(same)} {card['color']}.")
        elif k == "n" and card.get("n") == 0:
            alive = self.alive()
            hands = [self.hands[u] for u in alive]
            for i, u in enumerate(alive):
                self.hands[u] = hands[(i - self.dir) % len(alive)]
            self._log(f"{p(uid)} jogou um 0: todas as mãos giraram.")
        elif k == "n" and card.get("n") == 7 and target is not None:
            self.hands[uid], self.hands[target] = self.hands[target], self.hands[uid]
            self._log(f"{p(uid)} jogou um 7 e trocou de mão com {p(target)}.")
        elif k == "skip":
            steps = 2
            alive = self.alive()
            skipped = alive[(self.turn + self.dir) % len(alive)]
            self._log(f"{p(uid)} pulou a vez de {p(skipped)}.")
        elif k == "rev":
            self.dir *= -1
            if len(self.alive()) == 2:
                steps = 2
            self._log(f"{p(uid)} inverteu o sentido.")
        elif k in DRAWS:
            self.pending += DRAWS[k]
            if k in ("r2", "r4"):
                self.dir *= -1
                self._log(f"{p(uid)} devolveu: a pilha está em +{self.pending}.")
            else:
                self._log(f"{p(uid)} jogou +{DRAWS[k]}: a pilha está em +{self.pending}.")
        elif k == "surp":
            steps = self._surprise(uid)
        # mão vazia vence (vale também para quem recebeu mão vazia numa troca)
        for u in self.alive():
            if not self.hands.get(u):
                self._win(u)
                return
        self._advance(steps)
        self._eliminate()
        self.arm()

    def _surprise(self, uid: int) -> int:
        what = random.choice(SURPRISES)
        self._log(f"{p(uid)} jogou Surpresa: {SURPRISE_TEXT[what]}")
        alive = self.alive()
        if what == "todos2":
            for u in alive:
                if u != uid:
                    self.take(u, 2)
        elif what == "troca":
            others = [u for u in alive if u != uid]
            if others:
                o = random.choice(others)
                self.hands[uid], self.hands[o] = self.hands[o], self.hands[uid]
                self._log(f"Trocou com {p(o)}.")
        elif what == "repete":
            return 0
        elif what == "roleta":
            self._advance(1)
            nxt = self.current()
            n = 0
            while nxt is not None and n < ROULETTE_MAX:
                card = self._pop()
                if card is None:
                    break
                self.hands[nxt].append(card)
                n += 1
                if card["color"] == self.color:
                    break
            if nxt is not None:
                self._log(f"{p(nxt)} comprou {n} na roleta e perdeu a vez.")
            return 1  # já andou um: anda mais um, quem comprou na roleta perde a vez
        return 1

    # ------------------------------------------------------------ o que cada um vê
    def view(self, uid: int) -> dict[str, Any]:
        cur = self.current()
        playing = uid in self.order and uid not in self.out
        mine = self.hands.get(uid, []) if playing else None
        my_turn = cur == uid and self.phase == "play"
        return {
            "order": [sid(u) for u in self.order],
            "out": [sid(u) for u in self.out],
            "counts": {sid(u): len(self.hands.get(u, [])) for u in self.order},
            "turn": sid(cur) if cur is not None and self.phase == "play" else None,
            "dir": self.dir,
            "color": self.color,
            "top": self.discard[-1] if self.discard else None,
            "pending": self.pending,
            "pile": len(self.draw_pile),
            "limit": self.limit,
            "winner": sid(self.winner) if self.winner else None,
            "events": self.events,
            "drew": self.drew if my_turn else None,
            "hand": None if mine is None else [{**c, "ok": my_turn and self.playable(c) and (self.drew is None or c["id"] == self.drew)} for c in mine],
            "watching": not playing,
        }
