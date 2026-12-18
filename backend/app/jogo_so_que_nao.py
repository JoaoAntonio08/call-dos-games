"""Só Que Não: completar a frase do jeito mais absurdo.

A cada rodada sai uma frase com lacuna. Cada um completa: escrevendo do zero (modo livre), com uma carta da
mão (modo cartas) ou do jeito que preferir (misto). As respostas aparecem sem autor; cada um vota na
melhor, menos na própria. Só depois do voto aparece quem escreveu o quê. Cada voto vale um ponto.

Baralhos: o "sem filtro" do jogo (cartas_so_que_nao.py), o baralho da turma (cartas que a galera do
servidor escreveu, em deck_cards) ou os dois juntos.
"""

from __future__ import annotations

import random
from typing import TYPE_CHECKING, Any

from . import cartas_so_que_nao as cartas
from .core import err, pool, sid
from .minigames import Game, call_members, throttle

if TYPE_CHECKING:
    from .minigames import ActIn

MODES = ("livre", "cartas", "misto")
DECKS = ("sem_filtro", "turma", "tudo")
ROUNDS = (5, 8, 12)
HAND = {"cartas": 7, "misto": 5, "livre": 0}
ANSWER_SECS = {"livre": 60, "cartas": 40, "misto": 60}
VOTE_SECS = 30
MAX_PLAYERS = 12
MAX_TEXT = 80


class SoQueNao(Game):
    kind = "soquenao"
    min_players = 3

    def setup(self, opts: dict[str, Any]) -> None:
        mode = str(opts.get("mode") or "misto")
        deck = str(opts.get("theme") or "sem_filtro")
        rounds = int(opts.get("rounds") or 8)
        if mode not in MODES or deck not in DECKS or rounds not in ROUNDS:
            raise err(400, "Opção inválida.")
        if len(self.players) > MAX_PLAYERS:
            raise err(400, f"O Só Que Não vai até {MAX_PLAYERS} pessoas.")
        if deck != "sem_filtro" and not self.server_id:
            raise err(400, "O baralho da turma só existe em call de servidor.")
        self.mode, self.deck, self.rounds = mode, deck, rounds
        # (texto, autor da carta da turma ou None)
        self.prompt_pool: list[tuple[str, int | None]] = []
        self.answer_pool: list[tuple[str, int | None]] = []
        self.all_prompts: list[tuple[str, int | None]] = []
        self.all_answers: list[tuple[str, int | None]] = []
        self.phase = "loading"

    async def preload(self) -> None:
        """Junta as cartas escolhidas (o baralho da turma vem do banco) e começa."""
        prompts: list[tuple[str, int | None]] = []
        answers: list[tuple[str, int | None]] = []
        if self.deck in ("sem_filtro", "tudo"):
            prompts += [(t, None) for t in cartas.FRASES]
            answers += [(t, None) for t in cartas.RESPOSTAS]
        if self.deck in ("turma", "tudo"):
            rows = await pool().fetch("SELECT kind, text, author_id FROM deck_cards WHERE server_id = $1", self.server_id)
            prompts += [(r["text"], r["author_id"]) for r in rows if r["kind"] == "frase"]
            answers += [(r["text"], r["author_id"]) for r in rows if r["kind"] == "resposta"]
        need_answers = HAND[self.mode] * len(self.players) + 10 if self.mode != "livre" else 0
        if len(prompts) < self.rounds or len(answers) < need_answers:
            raise err(
                400,
                f"O baralho da turma ainda tem poucas cartas para isso: precisa de {self.rounds} frases"
                + (f" e {need_answers} respostas" if need_answers else "")
                + ". Escrevam mais em Configurações do servidor > Baralho da turma, ou juntem com o sem filtro.",
            )
        self.all_prompts, self.all_answers = prompts, answers
        self.restart()

    def restart(self) -> None:
        # cada partida (inclusive a revanche) começa com o baralho inteiro, embaralhado de novo
        self.prompt_pool = list(self.all_prompts)
        self.answer_pool = list(self.all_answers)
        random.shuffle(self.prompt_pool)
        random.shuffle(self.answer_pool)
        self.order = list(self.players)
        self.score = {u: 0 for u in self.order}
        self.gone: set[int] = set()
        self.hands: dict[int, list[tuple[str, int | None]]] = {u: [] for u in self.order}
        self.used_prompts: list[tuple[str, int | None]] = []
        self.round = 0
        self.notice = ""
        self.start_round()

    # ------------------------------------------------------------ cartas
    def draw_answer(self) -> tuple[str, int | None]:
        if not self.answer_pool:
            # acabou o monte: embaralha de novo o que não está na mão de ninguém
            held = {c for h in self.hands.values() for c in h}
            src = self.all_answers
            self.answer_pool = [c for c in src if c not in held] or src or [("(carta em branco)", None)]
            random.shuffle(self.answer_pool)
        return self.answer_pool.pop()

    def fill_hands(self) -> None:
        size = HAND[self.mode]
        for u in self.order:
            hand = self.hands.setdefault(u, [])
            while len(hand) < size:
                hand.append(self.draw_answer())

    # ------------------------------------------------------------ rodadas
    def start_round(self) -> None:
        self.round += 1
        if not self.prompt_pool:
            self.prompt_pool = self.used_prompts[:]
            random.shuffle(self.prompt_pool)
            self.used_prompts = []
        self.prompt = self.prompt_pool.pop()
        self.used_prompts.append(self.prompt)
        self.answers: dict[int, dict[str, Any]] = {}  # uid -> {"text", "card": índice da mão ou None}
        self.entries: list[dict[str, Any]] = []  # na votação: [{"by", "text"}] embaralhado
        self.votes: dict[int, int] = {}
        self.gained: dict[int, int] = {}
        self.fill_hands()
        self.phase = "answer"
        self.schedule(ANSWER_SECS[self.mode], self.close_answers)

    def active(self) -> list[int]:
        return [u for u in self.order if u not in self.gone]

    async def close_answers(self) -> None:
        self.cancel_timer()
        entries = []
        for u, a in self.answers.items():
            if a.get("card") is not None:
                hand = self.hands[u]
                i = a["card"]
                if 0 <= i < len(hand):
                    hand.pop(i)  # a carta usada sai da mão; na próxima rodada vem outra
            entries.append({"by": u, "text": a["text"]})
        random.shuffle(entries)
        self.entries = entries
        if len(entries) < 2:
            self.notice = "Pouca gente respondeu: rodada sem votação."
            await self.finish_round()
            return
        self.phase = "vote"
        self.schedule(VOTE_SECS, self.finish_round)
        await self.maybe_close_votes()

    def voters(self) -> list[int]:
        """Quem ainda pode votar: está jogando e tem pelo menos uma resposta que não é a sua."""
        return [u for u in self.active() if any(e["by"] != u for e in self.entries)]

    async def maybe_close_answers(self) -> None:
        if self.phase == "answer" and all(u in self.answers for u in self.active()):
            await self.close_answers()

    async def maybe_close_votes(self) -> None:
        if self.phase == "vote" and all(u in self.votes for u in self.voters()):
            await self.finish_round()

    async def finish_round(self) -> None:
        self.cancel_timer()
        self.gained = {}
        for voter, i in self.votes.items():
            if 0 <= i < len(self.entries):
                by = self.entries[i]["by"]
                if by != voter:
                    self.gained[by] = self.gained.get(by, 0) + 1
        for u, n in self.gained.items():
            self.score[u] = self.score.get(u, 0) + n
        self.phase = "result"
        if self.round >= self.rounds:
            await self.finish_game()

    async def finish_game(self) -> None:
        self.phase = "end"
        self.cancel_timer()
        best = max(self.score.values(), default=0)
        if best > 0:
            for u, n in self.score.items():
                if n == best:
                    await self.give("win", u)

    def check(self) -> bool:
        if not hasattr(self, "order"):
            return False  # ainda juntando as cartas
        here = set(call_members(self.cid))
        back = self.gone & here  # caiu e voltou: segue jogando
        gone = {u for u in self.order if u not in here} - self.gone
        if not gone and not back:
            return False
        self.gone = (self.gone - back) | gone
        return True

    # ------------------------------------------------------------ ações
    async def act(self, uid: int, body: "ActIn") -> dict[str, Any] | None:
        if self.phase == "loading":
            raise err(400, "Embaralhando as cartas…")
        a = body.action
        is_host = uid == self.host or self.host not in call_members(self.cid)
        if a == "proxima":
            if not is_host:
                raise err(403, "Quem começou o jogo é quem passa a rodada.")
            if self.phase == "answer":
                await self.close_answers()
            elif self.phase == "vote":
                await self.finish_round()
            elif self.phase == "result":
                self.notice = ""
                self.start_round()
            return None
        if a == "nova":
            if self.phase != "end":
                raise err(400, "Terminem esta partida antes.")
            players = call_members(self.cid)
            if len(players) < self.min_players:
                raise err(400, f"Precisa de pelo menos {self.min_players} pessoas na call.")
            self.players = players[:MAX_PLAYERS]
            self.restart()
            return None

        if uid not in self.order or uid in self.gone:
            raise err(403, "Você está assistindo: entra na próxima partida.")
        if throttle(uid, 0.25):
            raise err(429, "Calma.")
        if a == "responder":
            if self.phase != "answer":
                raise err(400, "Agora não é hora de responder.")
            hand = self.hands.get(uid, [])
            if body.card is not None:
                if self.mode == "livre":
                    raise err(400, "Nesta partida é só escrevendo.")
                if not 0 <= body.card < len(hand):
                    raise err(400, "Carta não encontrada.")
                self.answers[uid] = {"text": hand[body.card][0], "card": body.card}
            else:
                if self.mode == "cartas":
                    raise err(400, "Nesta partida é só com as cartas da mão.")
                text = " ".join((body.text or "").split())[:MAX_TEXT]
                if not text:
                    raise err(400, "Escreva sua resposta.")
                self.answers[uid] = {"text": text, "card": None}
            await self.maybe_close_answers()
            return None
        if a == "desfazer":
            if self.phase != "answer":
                raise err(400, "A resposta já foi.")
            self.answers.pop(uid, None)
            return None
        if a == "votar":
            if self.phase != "vote" or body.card is None or not 0 <= body.card < len(self.entries):
                raise err(400, "Voto inválido.")
            if self.entries[body.card]["by"] == uid:
                raise err(400, "Não vale votar na própria resposta.")
            self.votes[uid] = body.card
            await self.maybe_close_votes()
            return None
        raise err(400, "Ação desconhecida.")

    # ------------------------------------------------------------ o que cada um vê
    def view(self, uid: int) -> dict[str, Any]:
        if self.phase == "loading":
            return {"mode": self.mode, "rounds": self.rounds}
        text, author = self.prompt
        out: dict[str, Any] = {
            "mode": self.mode,
            "round": self.round,
            "rounds": self.rounds,
            "prompt": {"text": text, "turma": author is not None, "by": sid(author) if author else None},
            "order": [sid(u) for u in self.order],
            "gone": [sid(u) for u in self.gone],
            "watching": uid not in self.order,
        }
        if self.phase == "answer":
            out["answered"] = [sid(u) for u in self.order if u in self.answers]
            mine = self.answers.get(uid)
            out["mine"] = mine["text"] if mine else None
            out["mine_card"] = mine.get("card") if mine else None
            out["hand"] = [t for t, _ in self.hands.get(uid, [])] if uid in self.order else []
        elif self.phase == "vote":
            out["entries"] = [{"text": e["text"], "mine": e["by"] == uid} for e in self.entries]
            out["voted"] = [sid(u) for u in self.order if u in self.votes]
            out["my_vote"] = self.votes.get(uid)
        else:
            counts: dict[int, int] = {}
            for i in self.votes.values():
                counts[i] = counts.get(i, 0) + 1
            out["entries"] = [
                {"text": e["text"], "by": sid(e["by"]), "votes": counts.get(i, 0), "mine": e["by"] == uid}
                for i, e in enumerate(self.entries)
            ]
            out["gained"] = {sid(u): n for u, n in self.gained.items()}
        return out
