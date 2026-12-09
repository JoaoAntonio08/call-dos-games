"""Escalação do Fantasy: formações, validação do time e pontos de um time na rodada (contas puras)."""

from __future__ import annotations

from dataclasses import dataclass, field

# formação -> quantos de cada posição (o goleiro é sempre 1; zagueiros e laterais como nos fantasy clássicos)
FORMACOES: dict[str, dict[str, int]] = {
    "3-4-3": {"GOL": 1, "ZAG": 3, "LAT": 0, "MEI": 4, "ATA": 3},
    "3-5-2": {"GOL": 1, "ZAG": 3, "LAT": 0, "MEI": 5, "ATA": 2},
    "4-3-3": {"GOL": 1, "ZAG": 2, "LAT": 2, "MEI": 3, "ATA": 3},
    "4-4-2": {"GOL": 1, "ZAG": 2, "LAT": 2, "MEI": 4, "ATA": 2},
    "4-5-1": {"GOL": 1, "ZAG": 2, "LAT": 2, "MEI": 5, "ATA": 1},
    "5-3-2": {"GOL": 1, "ZAG": 3, "LAT": 2, "MEI": 3, "ATA": 2},
    "5-4-1": {"GOL": 1, "ZAG": 3, "LAT": 2, "MEI": 4, "ATA": 1},
}
POSICOES_JOGO = ("GOL", "ZAG", "LAT", "MEI", "ATA")
TEC = "TEC"
SALDO_INICIAL = 100.0
CAPITAO = (1.5, 2.0)


class Invalid(ValueError):
    pass


@dataclass
class Pedido:
    formation: str
    starters: list[int]
    reserves: list[int]
    captain: int | None
    coach: int | None


def validate(p: Pedido, pos_of: dict[int, str]) -> None:
    """Confere a escalação. pos_of: posição de cada jogador do pedido (quem não está no mercado fica de fora)."""
    if p.formation not in FORMACOES:
        raise Invalid("Formação inválida.")
    everyone = list(p.starters) + list(p.reserves) + ([p.coach] if p.coach is not None else [])
    if len(set(everyone)) != len(everyone):
        raise Invalid("O mesmo jogador não pode aparecer duas vezes.")
    missing = [x for x in everyone if x not in pos_of]
    if missing:
        raise Invalid("Tem jogador que não está no mercado deste campeonato.")
    want = FORMACOES[p.formation]
    got = {k: 0 for k in POSICOES_JOGO}
    for x in p.starters:
        pos = pos_of[x]
        if pos not in got:
            raise Invalid("Técnico não joga de titular.")
        got[pos] += 1
    if got != want:
        raise Invalid(f"A formação {p.formation} pede " + ", ".join(f"{n} {k}" for k, n in want.items() if n) + ".")
    if p.coach is None or pos_of[p.coach] != TEC:
        raise Invalid("Escolha um técnico.")
    seen: set[str] = set()
    for x in p.reserves:
        pos = pos_of[x]
        if pos == TEC:
            raise Invalid("Técnico não fica no banco.")
        if pos in seen:
            raise Invalid("Só um reserva por posição.")
        seen.add(pos)
    if p.captain is None or p.captain not in p.starters:
        raise Invalid("O capitão tem que ser um titular.")


def cost(old: set[int], new: set[int], price: dict[int, float]) -> float:
    """Quanto o saldo muda: vende quem saiu e compra quem entrou, tudo pelo preço de agora."""
    sold = sum(price[x] for x in old - new)
    bought = sum(price[x] for x in new - old)
    return round(sold - bought, 2)


@dataclass
class Linha:
    player_id: int
    pos: str
    points: float | None  # None = não jogou
    captain: bool = False
    from_bench: bool = False  # reserva que entrou
    benched: bool = False  # titular que não jogou e foi substituído


@dataclass
class Resultado:
    total: float
    lines: list[Linha] = field(default_factory=list)


def lineup_points(starters: list[tuple[int, str]], reserves: list[tuple[int, str]], coach: int | None,
                  captain: int | None, played: dict[int, float], mult: float) -> Resultado:
    """Pontos do time na rodada. played: pontos de quem jogou (quem não está aí não jogou).

    O reserva entra no lugar do titular da mesma posição que não jogou (se o reserva jogou).
    O capitão multiplica; se ele não jogou, ninguém multiplica.
    """
    bench = {pos: pid for pid, pos in reserves}
    lines: list[Linha] = []
    total = 0.0
    for pid, pos in starters:
        if pid in played:
            pts = played[pid]
            is_cap = pid == captain
            if is_cap:
                pts *= mult
            lines.append(Linha(pid, pos, round(pts, 2), captain=is_cap))
            total += pts
            continue
        sub = bench.pop(pos, None)
        if sub is not None and sub in played:
            lines.append(Linha(pid, pos, None, captain=pid == captain, benched=True))
            lines.append(Linha(sub, pos, played[sub], from_bench=True))
            total += played[sub]
        else:
            if sub is not None:
                bench[pos] = sub  # não jogou também: continua no banco
            lines.append(Linha(pid, pos, None, captain=pid == captain))
    if coach is not None:
        pts = played.get(coach)
        lines.append(Linha(coach, TEC, pts))
        total += pts or 0.0
    for pos, pid in bench.items():
        lines.append(Linha(pid, pos, played.get(pid)))
    return Resultado(round(total, 2), lines)


def partial_points(starters: list[tuple[int, str]], reserves: list[tuple[int, str]], coach: int | None, captain: int | None,
                   final: dict[int, float], done: set[int], live: dict[int, float], mult: float) -> Resultado:
    """Parcial da rodada em andamento.

    done: jogadores cujo jogo já tem súmula (vale a regra de fim: pontos completos e reserva no lugar de quem não jogou).
    live: pontos ao vivo de quem está em jogo rolando (só gols e cartões); quem ainda não pontuou fica com 0.
    Quem ainda não entrou em campo (jogo não começou) não aparece em nenhum dos dois.
    """
    bench = {pos: pid for pid, pos in reserves}
    lines: list[Linha] = []
    total = 0.0

    def add(pid: int, pos: str, pts: float | None, **kw) -> None:
        nonlocal total
        lines.append(Linha(pid, pos, None if pts is None else round(pts, 2), **kw))
        total += pts or 0.0

    for pid, pos in starters:
        cap = pid == captain
        m = mult if cap else 1.0
        if pid in done:
            if pid in final:
                add(pid, pos, final[pid] * m, captain=cap)
                continue
            sub = bench.get(pos)
            if sub is not None and sub in done and sub in final:
                del bench[pos]
                add(pid, pos, None, captain=cap, benched=True)
                add(sub, pos, final[sub], from_bench=True)
            else:
                add(pid, pos, None, captain=cap)
        elif pid in live:
            add(pid, pos, live[pid] * m, captain=cap)
        else:
            add(pid, pos, None, captain=cap)
    if coach is not None:
        add(coach, "TEC", final.get(coach) if coach in done else live.get(coach))
    for pos, pid in bench.items():
        lines.append(Linha(pid, pos, final.get(pid) if pid in done else live.get(pid)))
    return Resultado(round(total, 2), lines)
