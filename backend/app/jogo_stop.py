"""Stop (Adedonha): sorteia uma letra, todo mundo preenche as categorias, o primeiro a terminar grita STOP.

Depois vem a conferência: cada um pode derrubar a resposta dos outros; cai quem tiver votos de metade ou
mais das outras pessoas. Pontos por categoria: resposta única e válida 10, repetida 5, vazia ou derrubada 0.
Resposta que não começa com a letra já entra derrubada.
"""

from __future__ import annotations

import random
from typing import TYPE_CHECKING, Any

from . import palavras
from .core import err, sid
from .minigames import Game, call_members, norm, throttle

if TYPE_CHECKING:
    from .minigames import ActIn

PRESETS: dict[str, tuple[str, ...]] = {
    "classico": ("Nome", "Animal", "Cor", "Fruta ou comida", "Cidade, estado ou país", "Objeto", "Marca", "Profissão"),
    "turma": ("Nome", "Anime ou desenho", "Jogo", "Filme ou série", "Comida", "Famoso", "Marca", "Xingamento leve"),
}
LETTERS = "ABCDEFGILMNOPRSTUV"  # sem as letras que quase não dão resposta
PLAY_SECONDS = 120
STOP_GRACE = 5  # depois do STOP, os outros têm uns segundos para terminar a palavra
VOTE_SECONDS = 45
RESULT_SECONDS = 10
MAX_ANSWER = 40


class Stop(Game):
    kind = "stop"
    min_players = 2

    def setup(self, opts: dict[str, Any]) -> None:
        custom = opts.get("cats")
        if custom:
            cats: list[str] = []
            for c in custom:
                name = " ".join(str(c or "").split())[:24]
                if name and norm(name) not in {norm(x) for x in cats}:
                    cats.append(name)
            if not 3 <= len(cats) <= 10:
                raise err(400, "Escolha de 3 a 10 campos.")
            self.cats = cats
        else:
            preset = str(opts.get("theme") or "classico")
            if preset not in PRESETS:
                raise err(400, "Categorias desconhecidas.")
            self.cats = list(PRESETS[preset])
        self.rounds = int(opts.get("rounds") or 5)
        self.round = 0
        self.used: list[str] = []
        self.next_round()

    def next_round(self) -> None:
        self.round += 1
        left = [c for c in LETTERS if c not in self.used] or list(LETTERS)
        self.letter = random.choice(left)
        self.used.append(self.letter)
        self.answers: dict[int, list[str]] = {}
        self.votes: dict[tuple[int, int], set[int]] = {}  # (autor, categoria) -> quem derrubou
        self.stopper: int | None = None
        self.gained: dict[int, int] = {}
        self.phase = "play"
        self.schedule(PLAY_SECONDS, self.close_answers)

    # ------------------------------------------------------------ fases
    async def close_answers(self) -> None:
        self.phase = "vote"
        # derruba de cara quem não começou com a letra
        for author, row in self.answers.items():
            for i, ans in enumerate(row):
                if ans and not palavras.plain(ans[:1]).upper().startswith(self.letter):
                    self.votes.setdefault((author, i), set()).add(0)
        self.schedule(VOTE_SECONDS, self.score_round)

    def valid(self, author: int, i: int) -> bool:
        ans = (self.answers.get(author) or [""] * len(self.cats))[i]
        if not ans:
            return False
        v = self.votes.get((author, i), set())
        if 0 in v:
            return False
        others = [u for u in self.players if u != author and u in self.answers]
        need = max(1, (len(others) + 1) // 2)
        return len(v) < need

    async def score_round(self) -> None:
        self.gained = {u: 0 for u in self.players}
        for i in range(len(self.cats)):
            good = {u: norm(self.answers[u][i]) for u in self.answers if self.valid(u, i)}
            for u, key in good.items():
                same = sum(1 for k in good.values() if k == key)
                pts = 10 if same == 1 else 5
                self.gained[u] = self.gained.get(u, 0) + pts
        for u, n in self.gained.items():
            self.score[u] = self.score.get(u, 0) + n
        if self.round >= self.rounds:
            self.phase = "end"
            self.cancel_timer()
            best = max(self.score.values(), default=0)
            for u, n in self.score.items():
                if n == best and best > 0:
                    await self.give("win", u)
        else:
            self.phase = "result"
            self.schedule(RESULT_SECONDS, self._next)

    async def _next(self) -> None:
        self.next_round()

    def check(self) -> bool:
        # quem saiu deixa de contar na conferência; as respostas dele ficam
        here = set(call_members(self.cid))
        gone = [u for u in self.players if u not in here and u not in self.answers]
        for u in gone:
            self.players.remove(u)
        return bool(gone)

    # ------------------------------------------------------------ ações
    async def act(self, uid: int, body: "ActIn") -> dict[str, Any] | None:
        a = body.action
        if a == "nova":
            if self.phase != "end":
                raise err(400, "Terminem esta partida antes.")
            self.players = call_members(self.cid)
            self.score = {u: 0 for u in self.players}
            self.round = 0
            self.used = []
            self.next_round()
            return None
        if a == "proxima":
            if uid != self.host and self.host in call_members(self.cid):
                raise err(403, "Quem começou o jogo é quem avança.")
            if self.phase == "vote":
                await self.score_round()
            elif self.phase == "result":
                self.next_round()
            return None
        if uid not in self.players:
            if self.phase == "play" and self.round == 1 and not self.stopper:
                self.join(uid)  # chegou no começo da primeira rodada: ainda dá para entrar
            else:
                raise err(403, "Você está assistindo: entra na próxima partida.")
        if throttle(uid, 0.25):
            raise err(429, "Calma.")
        if a in ("respostas", "stop") and body.answers is not None:
            # o STOP já leva as respostas finais (duas chamadas coladas cairiam no limite de ações)
            if self.phase != "play":
                raise err(400, "As respostas já fecharam.")
            got = body.answers
            self.answers[uid] = [str(x or "").strip()[:MAX_ANSWER] for x in (got + [""] * len(self.cats))[: len(self.cats)]]
        if a == "respostas":
            return None
        if a == "stop":
            if self.phase != "play" or self.stopper:
                return None
            row = self.answers.get(uid) or []
            if sum(1 for x in row if x) < len(self.cats):
                raise err(400, "Preencha todas as categorias antes de gritar STOP.")
            self.stopper = uid
            self.score[uid] = self.score.get(uid, 0)
            self.schedule(STOP_GRACE, self.close_answers)
            return None
        if a == "derrubar":
            if self.phase != "vote":
                raise err(400, "Ainda não é hora de conferir.")
            author = next((u for u in self.answers if sid(u) == (body.target or "")), None)
            i = body.card
            if author is None or i is None or not (0 <= i < len(self.cats)):
                raise err(400, "Resposta não encontrada.")
            if author == uid:
                raise err(400, "Não dá para derrubar a própria resposta.")
            v = self.votes.setdefault((author, i), set())
            if uid in v:
                v.discard(uid)
            else:
                v.add(uid)
            return None
        raise err(400, "Ação desconhecida.")

    # ------------------------------------------------------------ o que cada um vê
    def view(self, uid: int) -> dict[str, Any]:
        show = self.phase in ("vote", "result", "end")
        table = None
        if show:
            table = [
                {
                    "player": sid(u),
                    "answers": row,
                    "down": [sorted(sid(x) for x in self.votes.get((u, i), set()) if x) for i in range(len(self.cats))],
                    "auto": [0 in self.votes.get((u, i), set()) for i in range(len(self.cats))],
                    "valid": [self.valid(u, i) for i in range(len(self.cats))],
                }
                for u, row in self.answers.items()
            ]
        return {
            "cats": self.cats,
            "letter": self.letter,
            "round": self.round,
            "rounds": self.rounds,
            "stopper": sid(self.stopper) if self.stopper else None,
            "mine": self.answers.get(uid),
            "filled": {sid(u): sum(1 for x in row if x) for u, row in self.answers.items()},
            "table": table,
            "gained": {sid(u): n for u, n in self.gained.items()} if self.phase in ("result", "end") else None,
            "watching": uid not in self.players,
        }
