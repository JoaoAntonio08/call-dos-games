"""Truco: paulista (com vira e manilha que muda) ou mineiro (manilhas fixas), 1x1 ou em duplas.

Regras:
- Baralho de 40 cartas (sem 8, 9, 10). Ordem: 4 5 6 7 Q J K A 2 3, e as manilhas acima de tudo.
- Paulista: vira uma carta; a manilha é a próxima da ordem. Entre manilhas: ouros < espadas < copas < paus (zap).
- Mineiro: manilhas fixas, zap (4 de paus) > copas (7 de copas) > espadilha (A de espadas) > pica-fumo (7 de ouros).
- Cada mão tem até 3 rodadas; leva quem ganhar duas. Empate ("cangou"): empatou a 1ª, decide a 2ª;
  ganhou a 1ª e empatou outra, vale a 1ª; tudo empatado, ninguém marca.
- Truco: a mão passa a valer mais (paulista 1 → 3 → 6 → 9 → 12; mineiro 2 → 4 → 6 → 10 → 12). Quem foi
  pedido aceita, corre (o outro time leva o valor de antes) ou aumenta. Quem aceitou é quem pode pedir de novo.
- Mão de onze (no mineiro, de dez): o time que está a um passo vê as cartas do parceiro e escolhe jogar
  (vale um truco, sem pedir mais) ou correr (o outro time marca o valor da mão). Os dois lá: mão de ferro.
- Da 2ª rodada em diante dá para jogar a carta coberta (virada para baixo, não vale nada).
- Ganha quem chegar a 12.

Quem manda é o servidor: cada um recebe só a própria mão (na mão de onze, também a do parceiro).
"""

from __future__ import annotations

import random
from typing import TYPE_CHECKING, Any

from .core import err, sid
from .minigames import Game, call_members, throttle

if TYPE_CHECKING:
    from .minigames import ActIn

RANKS = ("4", "5", "6", "7", "Q", "J", "K", "A", "2", "3")
SUITS = ("o", "e", "c", "p")  # ouros, espadas, copas, paus (ordem das manilhas no paulista)
MINEIRO = {("4", "p"): 103, ("7", "c"): 102, ("A", "e"): 101, ("7", "o"): 100}
LADDER = {"paulista": (1, 3, 6, 9, 12), "mineiro": (2, 4, 6, 10, 12)}
RAISE_NAMES = {1: "truco", 2: "seis", 3: "nove", 4: "doze"}
TARGET = 12
TURN_SECONDS = 30
ANSWER_SECONDS = 25
PAUSE_SECONDS = 3.5


def new_deck() -> list[dict[str, Any]]:
    cards = [{"r": r, "s": s} for r in RANKS for s in SUITS]
    for i, c in enumerate(cards):
        c["id"] = i
    random.shuffle(cards)
    return cards


def p(uid: int) -> str:
    return f"<@{sid(uid)}>"


class Truco(Game):
    kind = "truco"
    min_players = 2

    def setup(self, opts: dict[str, Any]) -> None:
        self.variant = "mineiro" if (opts.get("mode") or "") == "mineiro" else "paulista"
        self.points = [0, 0]
        self.dealer = -1
        self.seat(self.players)
        self.deal()

    # ------------------------------------------------------------ mesa
    def seat(self, people: list[int]) -> None:
        """Duplas se tiver 4 ou mais na call (quem sobra assiste); senão 1x1. Parceiros sentam frente a frente."""
        if len(people) < 2:
            raise err(400, "O truco precisa de pelo menos 2 pessoas na call.")
        n = 4 if len(people) >= 4 else 2
        rest = [u for u in people if u != self.host]
        random.shuffle(rest)
        chosen = ([self.host] if self.host in people else []) + rest
        chosen = chosen[:n]
        random.shuffle(chosen)
        self.order = chosen
        self.players = list(people)
        for u in people:
            self.score.setdefault(u, 0)

    def team(self, uid: int) -> int:
        return self.order.index(uid) % 2

    def members(self, team: int) -> list[int]:
        return [u for i, u in enumerate(self.order) if i % 2 == team]

    def deal(self) -> None:
        self.cancel_timer()
        n = len(self.order)
        self.dealer = (self.dealer + 1) % n
        deck = new_deck()
        self.hands: dict[int, list[dict[str, Any]]] = {u: [deck.pop() for _ in range(3)] for u in self.order}
        self.vira = deck.pop() if self.variant == "paulista" else None
        self.first = (self.dealer + 1) % n
        self.leader = self.first
        self.turn = self.first
        self.table: list[dict[str, Any]] = []
        self.last: dict[str, Any] | None = None
        self.rounds: list[int | None] = []
        ladder = LADDER[self.variant]
        self.step = 0  # posição na escada de valores
        self.value = ladder[0]
        self.raise_team: int | None = None  # None: qualquer time pode pedir truco
        self.ask: dict[str, Any] | None = None
        self.no_raise = False
        self.result: dict[str, Any] | None = None
        if not hasattr(self, "events"):
            self.events: list[str] = []
        self.winner_team: int | None = None
        near = TARGET - ladder[0]
        at = [t for t in (0, 1) if self.points[t] == near]
        if len(at) == 1:
            # mão de onze: o time decide vendo as cartas do parceiro
            self.phase = "onze"
            self.onze_team = at[0]
            self.schedule(TURN_SECONDS, self._onze_timeout)
            return
        self.onze_team = None
        if len(at) == 2:
            self.no_raise = True
            self._log("Mão de ferro: os dois times estão a um passo, ninguém pede truco.")
        self.phase = "play"
        self.arm()

    def arm(self) -> None:
        if self.phase == "play":
            self.schedule(ANSWER_SECONDS if self.ask else TURN_SECONDS, self._timeout)

    def _log(self, text: str) -> None:
        self.events = (self.events + [text])[-8:]

    # ------------------------------------------------------------ força das cartas
    def manilha(self) -> str | None:
        if not self.vira:
            return None
        return RANKS[(RANKS.index(self.vira["r"]) + 1) % len(RANKS)]

    def strength(self, c: dict[str, Any]) -> int:
        if self.variant == "mineiro":
            special = MINEIRO.get((c["r"], c["s"]))
            if special:
                return special
        elif c["r"] == self.manilha():
            return 100 + SUITS.index(c["s"])
        return RANKS.index(c["r"])

    # ------------------------------------------------------------ jogo
    def _play(self, uid: int, card: dict[str, Any], hidden: bool) -> None:
        self.hands[uid] = [c for c in self.hands[uid] if c["id"] != card["id"]]
        self.table.append({"by": uid, "card": card, "hidden": hidden})
        if len(self.table) < len(self.order):
            self.turn = (self.turn + 1) % len(self.order)
            return
        self._close_round()

    def _close_round(self) -> None:
        best = max(-1 if t["hidden"] else self.strength(t["card"]) for t in self.table)
        top = [t for t in self.table if not t["hidden"] and self.strength(t["card"]) == best]
        teams = {self.team(t["by"]) for t in top}
        win: int | None = teams.pop() if len(teams) == 1 else None
        if best < 0:
            win = None
        self.rounds.append(win)
        self.last = {"cards": self.table, "team": win}
        self.table = []
        if win is None:
            self._log(f"Rodada {len(self.rounds)} cangou (empate).")
        else:
            self._log(f"Rodada {len(self.rounds)}: {p(top[0]['by'])} fez.")
            self.leader = self.order.index(top[0]["by"])
        self.turn = self.leader
        outcome = self._hand_winner()
        if outcome != "pending":
            self._end_hand(outcome, self.value)

    def _hand_winner(self) -> int | None | str:
        r = self.rounds
        for t in (0, 1):
            if r.count(t) >= 2:
                return t
        if len(r) >= 2:
            if r[0] is None and r[1] is not None:
                return r[1]
            if r[0] is not None and r[1] is None:
                return r[0]
        if len(r) == 3:
            return r[2] if r[2] is not None else r[0]
        return "pending"

    def _end_hand(self, team: int | None, value: int, why: str = "") -> None:
        self.cancel_timer()
        self.ask = None
        if team is None:
            self._log("Tudo empatado: ninguém marca nesta mão.")
        else:
            self.points[team] = min(TARGET, self.points[team] + value)
            names = " e ".join(p(u) for u in self.members(team))
            self._log(f"{names} {'levaram' if len(self.members(team)) > 1 else 'levou'} {value} {'ponto' if value == 1 else 'pontos'}{why}.")
        self.result = {"team": team, "value": value}
        if team is not None and self.points[team] >= TARGET:
            self.phase = "end"
            self.winner_team = team
            for u in self.members(team):
                self.score[u] = self.score.get(u, 0) + 1
            self._log("Fim de jogo!")
            return
        self.phase = "pausa"
        self.schedule(PAUSE_SECONDS, self._next_hand)

    async def _next_hand(self) -> None:
        self.deal()
        if self.phase == "end":
            return

    async def _timeout(self) -> None:
        if self.phase != "play":
            return
        if self.ask:
            # quem foi pedido e não respondeu, correu
            self._log("Ninguém respondeu o truco: correram.")
            self._end_hand(self.ask["team"], self.value, " (o outro time correu)")
            await self._reward_end()
            return
        uid = self.order[self.turn]
        hand = self.hands.get(uid) or []
        if not hand:
            return
        low = min(hand, key=self.strength)
        self._log(f"{p(uid)} demorou: foi a carta mais fraca.")
        self._play(uid, low, False)
        await self._reward_end()
        self.arm()

    async def _onze_timeout(self) -> None:
        if self.phase == "onze":
            self._accept_onze()

    def _accept_onze(self) -> None:
        self.value = LADDER[self.variant][1]
        self.no_raise = True
        self.phase = "play"
        self._log(f"Mão de onze: {' e '.join(p(u) for u in self.members(self.onze_team or 0))} vão jogar valendo {self.value}.")
        self.arm()

    async def _reward_end(self) -> None:
        if self.phase == "end" and self.winner_team is not None:
            for u in self.members(self.winner_team):
                await self.give("win", u)

    # ------------------------------------------------------------ quem saiu da call
    def check(self) -> bool:
        if self.phase == "end":
            return False
        here = set(call_members(self.cid))
        gone = [u for u in self.order if u not in here]
        if not gone:
            return False
        self.cancel_timer()
        self.phase = "end"
        self.winner_team = None
        self.notice = "Alguém da mesa saiu da call: a partida parou. Comecem outra quando quiserem."
        return True

    # ------------------------------------------------------------ ações
    async def act(self, uid: int, body: "ActIn") -> dict[str, Any] | None:
        a = body.action
        if a == "nova":
            if self.phase != "end":
                raise err(400, "Terminem esta partida antes.")
            self.seat(call_members(self.cid))
            self.points = [0, 0]
            self.dealer = -1
            self.events = []
            self.deal()
            return None
        if uid not in self.order:
            raise err(403, "Você está assistindo esta partida.")
        if throttle(uid, 0.3):
            raise err(429, "Calma, uma jogada de cada vez.")
        me_team = self.team(uid)
        if self.phase == "onze":
            if me_team != self.onze_team:
                raise err(400, "Quem decide a mão de onze é o outro time.")
            if a == "onze_jogar":
                self._accept_onze()
                return None
            if a == "onze_correr":
                other = 1 - me_team
                self._end_hand(other, LADDER[self.variant][0], " (o time da mão de onze correu)")
                await self._reward_end()
                return None
            raise err(400, "Escolham se jogam ou correm.")
        if self.phase != "play":
            raise err(400, "Espere a próxima mão.")
        ladder = LADDER[self.variant]
        if a in ("aceitar", "correr", "aumentar"):
            ask = self.ask
            if not ask:
                raise err(400, "Ninguém pediu truco.")
            if me_team == ask["team"]:
                raise err(400, "Quem responde é o outro time.")
            if a == "correr":
                self._end_hand(ask["team"], self.value, " (o outro time correu)")
                await self._reward_end()
                return None
            self.step = ask["step"]
            self.value = ladder[self.step]
            self.raise_team = me_team
            self.ask = None
            if a == "aceitar":
                self._log(f"{p(uid)} aceitou: a mão vale {self.value}.")
                self.arm()
                return None
            if self.step + 1 >= len(ladder):
                raise err(400, "Já está no máximo.")
            self._ask(uid, me_team)
            return None
        if self.ask:
            raise err(400, "Esperem a resposta do truco.")
        if a == "truco":
            if self.order[self.turn] != uid:
                raise err(400, "Só dá para pedir truco na sua vez.")
            if self.no_raise:
                raise err(400, "Nesta mão não tem truco.")
            if self.raise_team is not None and self.raise_team != me_team:
                raise err(400, "Agora quem pode aumentar é o outro time.")
            if self.step + 1 >= len(ladder):
                raise err(400, "Já está no máximo.")
            self._ask(uid, me_team)
            return None
        if a in ("jogar", "esconder"):
            if self.order[self.turn] != uid:
                raise err(400, "Não é a sua vez.")
            card = next((c for c in self.hands.get(uid, []) if c["id"] == body.card), None)
            if card is None:
                raise err(400, "Essa carta não está na sua mão.")
            hidden = a == "esconder"
            if hidden and not self.rounds:
                raise err(400, "Na primeira rodada não dá para jogar coberta.")
            self._play(uid, card, hidden)
            await self._reward_end()
            self.arm()
            return None
        raise err(400, "Não dá para fazer isso agora.")

    def _ask(self, uid: int, team: int) -> None:
        nxt = self.step + 1
        self.ask = {"team": team, "step": nxt, "by": uid}
        word = RAISE_NAMES.get(nxt, "mais")
        self._log(f"{p(uid)} pediu {word.upper()}! (vale {LADDER[self.variant][nxt]})")
        self.arm()

    # ------------------------------------------------------------ o que cada um vê
    def view(self, uid: int) -> dict[str, Any]:
        seated = uid in self.order
        my_team = self.team(uid) if seated else None
        ladder = LADDER[self.variant]
        my_turn = seated and self.phase == "play" and not self.ask and self.order[self.turn] == uid
        partner = None
        if seated and self.phase == "onze" and my_team == self.onze_team and len(self.order) == 4:
            mate = self.order[(self.order.index(uid) + 2) % 4]
            partner = {"id": sid(mate), "hand": self.hands.get(mate, [])}
        can_raise = bool(
            seated
            and my_turn
            and not self.no_raise
            and (self.raise_team is None or self.raise_team == my_team)
            and self.step + 1 < len(ladder)
        )
        ask = None
        if self.ask:
            nxt = self.ask["step"]
            ask = {
                "team": self.ask["team"],
                "by": sid(self.ask["by"]),
                "word": RAISE_NAMES.get(nxt, ""),
                "to": ladder[nxt],
                "next_word": RAISE_NAMES.get(nxt + 1) if nxt + 1 < len(ladder) else None,
                "mine": my_team is not None and my_team != self.ask["team"],
            }

        def shown(t: dict[str, Any]) -> dict[str, Any]:
            return {"by": sid(t["by"]), "hidden": t["hidden"], "card": None if t["hidden"] else t["card"]}

        return {
            "variant": self.variant,
            "seats": [sid(u) for u in self.order],
            "points": self.points,
            "target": TARGET,
            "dealer": self.dealer,
            "turn": sid(self.order[self.turn]) if self.phase == "play" and not self.ask else None,
            "vira": self.vira,
            "manilha": self.manilha(),
            "value": self.value,
            "next_word": RAISE_NAMES.get(self.step + 1) if self.step + 1 < len(ladder) and not self.no_raise else None,
            "next_value": ladder[self.step + 1] if self.step + 1 < len(ladder) else None,
            "can_raise": can_raise,
            "ask": ask,
            "table": [shown(t) for t in self.table],
            "last": {"cards": [shown(t) for t in self.last["cards"]], "team": self.last["team"]} if self.last else None,
            "rounds": [-1 if r is None else r for r in self.rounds],
            "counts": {sid(u): len(self.hands.get(u, [])) for u in self.order},
            "hand": [{**c, "power": self.strength(c)} for c in self.hands.get(uid, [])] if seated else None,
            "partner": partner,
            "onze_team": self.onze_team if self.phase == "onze" else None,
            "can_hide": bool(self.rounds),
            "my_team": my_team,
            "winner_team": self.winner_team,
            "result": self.result,
            "events": self.events,
            "watching": not seated,
        }
