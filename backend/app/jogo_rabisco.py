"""Rabisco sem Fio: telefone sem fio com desenho.

Cada pessoa começa uma corrente com uma frase. A corrente passa de mão em mão: quem recebe uma frase
desenha, quem recebe um desenho escreve o que acha que é. Cada um mexe uma vez em cada corrente, então
são tantas etapas quanto pessoas. No fim, as correntes aparecem passo a passo para a call inteira e
cada um curte os melhores momentos (frase ou desenho) dos outros; quem juntar mais curtidas ganha.

Tempo de desenho escolhido por quem começa (60, 80 ou 120 s, ou o modo artístico, sem relógio: a etapa
passa quando todo mundo clica em Pronto ou quando quem começou encerra). Os desenhos vivem só na memória
da partida.
"""

from __future__ import annotations

import random
import secrets
from typing import TYPE_CHECKING, Any

from .core import err, sid
from .minigames import Game, call_members, throttle

if TYPE_CHECKING:
    from .minigames import ActIn

DRAW_TIMES = {"60": 60, "80": 80, "120": 120, "artistico": None}
WRITE_TIMES = {"30": 30, "45": 45, "60": 60}
GRACE = 1.5  # o app manda o rascunho sozinho: dá um respiro para o último chegar
MAX_PLAYERS = 12
MAX_TEXT = 80
MAX_STROKES = 500
MAX_POINTS = 16_000  # números (x e y contam separado) num desenho inteiro
INKS = {"#111214", "#f2f3f5", "#ffffff", "#5865f2", "#f0b232", "#23a55a", "#00a8fc", "#eb459e", "#f23f43", "#8b5a2b", "#a0a0a8"}

# começos sorteados para quem não quiser (ou não conseguir) inventar
IDEIAS = (
    "Um gato pilotando um avião de papel",
    "O Batman fazendo churrasco na laje",
    "Uma vaca andando de skate",
    "O Papai Noel preso no trânsito",
    "Um polvo tocando bateria",
    "Uma pizza fugindo do forno",
    "Um dinossauro na fila do banco",
    "O sol de óculos escuros tomando sorvete",
    "Uma girafa presa no elevador",
    "Um fantasma com medo de escuro",
    "Um tubarão vendendo picolé na praia",
    "A vovó ganhando uma luta de MMA",
    "Um cachorro dirigindo um ônibus",
    "Um astronauta perdido no supermercado",
    "Um abacaxi indo à academia",
    "Um sapo fazendo live",
    "O cupido errando a flecha",
    "Uma galinha atravessando a rua de patinete",
    "Um robô chorando vendo novela",
    "Um mago tentando consertar o Wi-Fi",
    "Um peixe no aquário assistindo TV",
    "Um zumbi atrasado para o trabalho",
    "Um ovo frito tomando sol",
    "O Wi-Fi caindo no meio da final",
)


def clean_strokes(raw: list[Any] | None) -> list[dict[str, Any]]:
    """Confere o desenho que chegou: cores da paleta, espessura sensata, pontos entre 0 e 1, tamanho limitado."""
    out: list[dict[str, Any]] = []
    total = 0
    for s in (raw or [])[:MAX_STROKES]:
        d = s if isinstance(s, dict) else s.model_dump()
        color = str(d.get("color") or "").lower()
        if color not in INKS:
            continue
        try:
            size = max(1.0, min(40.0, float(d.get("size") or 4)))
            pts = [max(0.0, min(1.0, round(float(p), 4))) for p in (d.get("pts") or [])]
        except (TypeError, ValueError):
            continue
        if len(pts) % 2:
            pts = pts[:-1]
        if len(pts) < 2:
            continue
        if total + len(pts) > MAX_POINTS:
            break
        total += len(pts)
        out.append({"color": color, "size": size, "pts": pts})
    return out


class Rabisco(Game):
    kind = "rabisco"
    min_players = 3

    def setup(self, opts: dict[str, Any]) -> None:
        draw = str(opts.get("mode") or "80")
        write = str(opts.get("theme") or "45")
        if draw not in DRAW_TIMES or write not in WRITE_TIMES:
            raise err(400, "Tempo inválido.")
        if len(self.players) > MAX_PLAYERS:
            raise err(400, f"O Rabisco sem Fio vai até {MAX_PLAYERS} pessoas.")
        self.draw_secs = DRAW_TIMES[draw]
        self.write_secs = WRITE_TIMES[write]
        self.restart()

    def restart(self) -> None:
        self.match = secrets.token_hex(4)  # a tela guarda o rascunho por partida
        self.order: list[int] = list(self.players)
        random.shuffle(self.order)
        self.n = len(self.order)
        self.score = {u: 0 for u in self.order}
        self.gone: set[int] = set()
        # (corrente, etapa) -> {"by", "text"} ou {"by", "strokes"}
        self.entries: dict[tuple[int, int], dict[str, Any]] = {}
        self.drafts: dict[int, Any] = {}
        self.ready: set[int] = set()
        self.ideas = {u: random.choice(IDEIAS) for u in self.order}
        self.likes: dict[tuple[int, int], set[int]] = {}
        self.chain = 0  # revelação: corrente na tela
        self.shown = 0  # quantas etapas dela já apareceram
        self.browse: dict[int, int] = {}  # no fim, cada um folheia as correntes por conta própria
        self.step = -1
        self.next_step()

    # ------------------------------------------------------------ etapas
    def is_draw(self, step: int) -> bool:
        return step % 2 == 1

    def chain_of(self, uid: int, step: int | None = None) -> int:
        """Em qual corrente esta pessoa mexe na etapa (cada um anda uma casa por etapa)."""
        k = self.step if step is None else step
        return (self.order.index(uid) - k) % self.n

    def handler(self, chain: int, step: int) -> int:
        return self.order[(chain + step) % self.n]

    def next_step(self) -> None:
        self.step += 1
        self.drafts = {}
        self.ready = set()
        if self.step >= self.n:
            self.start_reveal()
            return
        self.phase = "draw" if self.is_draw(self.step) else "write"
        secs = self.draw_secs if self.phase == "draw" else self.write_secs
        if secs is None:
            self.cancel_timer()  # modo artístico: sem relógio
        else:
            self.schedule(secs + GRACE, self.close_step)
        self.ends_at = None if secs is None else self.ends_at and self.ends_at - int(GRACE * 1000)
        self.auto_ready()

    def auto_ready(self) -> None:
        """Quem saiu da call conta como pronto (a etapa dele sai vazia)."""
        self.ready |= {u for u in self.order if u in self.gone}

    async def close_step(self) -> None:
        for u in self.order:
            c = self.chain_of(u)
            draft = self.drafts.get(u)
            if self.phase == "draw":
                self.entries[(c, self.step)] = {"by": u, "strokes": draft or []}
            else:
                text = (draft or "").strip()
                if not text:
                    text = self.ideas[u] if self.step == 0 else "(ficou em branco)"
                self.entries[(c, self.step)] = {"by": u, "text": text}
        self.next_step()

    def start_reveal(self) -> None:
        self.cancel_timer()
        self.phase = "reveal"
        self.chain = 0
        self.shown = 1

    async def finish_game(self) -> None:
        self.phase = "end"
        self.cancel_timer()
        best = max(self.score.values(), default=0)
        if best > 0:
            for u, n in self.score.items():
                if n == best:
                    await self.give("win", u)

    def check(self) -> bool:
        here = set(call_members(self.cid))
        back = self.gone & here  # caiu e voltou (internet piscou): segue jogando
        gone = {u for u in self.order if u not in here} - self.gone
        if not gone and not back:
            return False
        self.gone = (self.gone - back) | gone
        self.ready -= back
        if self.phase in ("write", "draw"):
            self.auto_ready()
        return True

    async def maybe_advance(self) -> None:
        if self.phase in ("write", "draw") and all(u in self.ready for u in self.order):
            self.cancel_timer()
            await self.close_step()

    # ------------------------------------------------------------ ações
    async def act(self, uid: int, body: "ActIn") -> dict[str, Any] | None:
        a = body.action
        host_here = self.host in call_members(self.cid)
        is_host = uid == self.host or not host_here
        if a == "nova":
            if self.phase != "end":
                raise err(400, "Terminem esta partida antes.")
            players = call_members(self.cid)
            if len(players) < self.min_players:
                raise err(400, f"Precisa de pelo menos {self.min_players} pessoas na call.")
            self.players = players[:MAX_PLAYERS]
            self.restart()
            return None
        if a == "ver":  # no fim: cada um folheia as correntes
            if self.phase != "end" or body.card is None or not 0 <= body.card < self.n:
                raise err(400, "Corrente não encontrada.")
            self.browse[uid] = body.card
            return None
        if a == "curtir":
            # curtida vale ponto: fecha quando o resultado sai (a vitória já foi dada)
            if self.phase == "end":
                raise err(400, "As curtidas fecharam com o resultado.")
            if self.phase != "reveal" or body.card is None:
                raise err(400, "Ainda não dá para curtir.")
            key = divmod(body.card, 100)  # card = corrente * 100 + etapa
            entry = self.entries.get(key)
            if not entry or key[0] > self.chain or (key[0] == self.chain and key[1] >= self.shown):
                raise err(400, "Isso ainda não apareceu.")
            if entry["by"] == uid:
                raise err(400, "Não dá para curtir o próprio rabisco.")
            fans = self.likes.setdefault(key, set())
            if uid in fans:
                fans.discard(uid)
                self.score[entry["by"]] = self.score.get(entry["by"], 0) - 1
            else:
                fans.add(uid)
                self.score[entry["by"]] = self.score.get(entry["by"], 0) + 1
            return None
        if a == "proximo":
            if not is_host:
                raise err(403, "Quem começou o jogo é quem avança.")
            if self.phase in ("write", "draw"):
                # modo artístico (ou alguém travou): quem começou encerra a etapa com o que tiver
                await self.close_step()
            elif self.phase == "reveal":
                if self.shown < self.n:
                    self.shown += 1
                elif self.chain + 1 < self.n:
                    self.chain += 1
                    self.shown = 1
                else:
                    await self.finish_game()
            return None

        if uid not in self.order or uid in self.gone:
            raise err(403, "Você está assistindo: entra na próxima partida.")
        if self.phase not in ("write", "draw"):
            raise err(400, "Agora não é hora de rabiscar.")
        if throttle(uid, 0.25):
            raise err(429, "Calma.")
        if a in ("rascunho", "pronto"):
            if self.phase == "draw":
                if body.strokes is not None:
                    self.drafts[uid] = clean_strokes(body.strokes)
            elif body.text is not None:
                self.drafts[uid] = body.text.strip()[:MAX_TEXT]
            if a == "pronto":
                if self.phase == "write" and not (self.drafts.get(uid) or "").strip() and self.step > 0:
                    raise err(400, "Escreva o que você acha que é.")
                self.ready.add(uid)
                await self.maybe_advance()
                return None
            return {"quiet": True}
        if a == "editar":
            self.ready.discard(uid)
            return None
        raise err(400, "Ação desconhecida.")

    # ------------------------------------------------------------ o que cada um vê
    def _entry(self, chain: int, step: int, uid: int) -> dict[str, Any]:
        e = self.entries[(chain, step)]
        fans = self.likes.get((chain, step), set())
        out: dict[str, Any] = {"by": sid(e["by"]), "step": step, "id": chain * 100 + step, "likes": len(fans), "liked": uid in fans}
        if "strokes" in e:
            out["strokes"] = e["strokes"]
        else:
            out["text"] = e["text"]
        return out

    def view(self, uid: int) -> dict[str, Any]:
        base: dict[str, Any] = {
            "match": self.match,
            "step": self.step,
            "steps": self.n,
            "artistic": self.draw_secs is None,
            "order": [sid(u) for u in self.order],
            "ready": [sid(u) for u in self.order if u in self.ready],
            "gone": [sid(u) for u in self.gone],
            "watching": uid not in self.order,
        }
        if self.phase in ("write", "draw"):
            task: dict[str, Any] | None = None
            if uid in self.order and uid not in self.gone:
                c = self.chain_of(uid)
                task = {"chain": c, "ready": uid in self.ready}
                if self.step == 0:
                    task["idea"] = self.ideas[uid]
                else:
                    prev = self.entries.get((c, self.step - 1), {})
                    if "strokes" in prev:
                        task["strokes"] = prev["strokes"]
                    else:
                        task["prompt"] = prev.get("text", "")
                draft = self.drafts.get(uid)
                if self.phase == "write":
                    task["draft"] = draft or ""
                else:
                    task["has_draft"] = bool(draft)
            base["task"] = task
            return base
        if self.phase == "reveal":
            base["chain"] = self.chain
            base["owner"] = sid(self.order[self.chain])
            base["shown"] = [self._entry(self.chain, k, uid) for k in range(self.shown)]
            return base
        c = self.browse.get(uid, 0)
        base["chain"] = c
        base["owner"] = sid(self.order[c])
        base["shown"] = [self._entry(c, k, uid) for k in range(self.n) if (c, k) in self.entries]
        return base
