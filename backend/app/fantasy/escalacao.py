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
    luxury: int | None = None  # reserva de luxo (um dos reservas)


def _br(v: float) -> str:
    return f"{v:.2f}".replace(".", ",")


NOME_POS = {"GOL": "goleiro", "ZAG": "zagueiro", "LAT": "lateral", "MEI": "meia", "ATA": "atacante"}


def paid(p: Pedido) -> set[int]:
    """Quem o saldo paga: titulares e técnico. Reserva não custa (como no Cartola)."""
    return set(p.starters) | ({p.coach} if p.coach is not None else set())


def bench_limit(p: Pedido, pos_of: dict[int, str], price: dict[int, float]) -> dict[str, float]:
    """Teto de preço do reserva de cada posição: o titular mais barato dela."""
    out: dict[str, float] = {}
    for x in p.starters:
        pos = pos_of.get(x)
        if pos and x in price:
            out[pos] = min(out.get(pos, price[x]), price[x])
    return out


def validate(p: Pedido, pos_of: dict[int, str], price: dict[int, float] | None = None) -> None:
    """Confere a escalação. pos_of: posição de cada jogador do pedido (quem não está no mercado fica de fora).
    price: com ele, confere também que cada reserva custa no máximo o titular mais barato da posição."""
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
    if p.luxury is not None and p.luxury not in p.reserves:
        raise Invalid("O reserva de luxo tem que ser um dos reservas.")
    if p.captain is None or p.captain not in p.starters:
        raise Invalid("O capitão tem que ser um titular.")
    if price is not None:
        limit = bench_limit(p, pos_of, price)
        for x in p.reserves:
            pos = pos_of[x]
            if pos in limit and price.get(x, 0.0) > limit[pos] + 1e-9:
                raise Invalid(
                    f"O reserva {NOME_POS.get(pos, pos)} custa {_br(price[x])}: tem que custar no máximo "
                    f"{_br(limit[pos])}, o preço do titular mais barato da posição."
                )


def cost(old: set[int], new: set[int], price: dict[int, float]) -> float:
    """Quanto o saldo muda: vende quem saiu e compra quem entrou, tudo pelo preço de agora."""
    sold = sum(price[x] for x in old - new)
    bought = sum(price[x] for x in new - old)
    return round(sold - bought, 2)


# bônus de setor (da escalação de cada um; não mexem no preço e o capitão não multiplica)
BONUS_ATAQUE = 3.0   # para cada atacante, quando todos os atacantes escalados marcam (no mínimo 2)
BONUS_GARCOM = 1.5   # para cada meia, quando 2 ou mais meias dão assistência
MIN_ATACANTES = 2
MIN_GARCONS = 2


@dataclass
class Linha:
    player_id: int
    pos: str
    points: float | None  # None = não jogou
    captain: bool = False
    from_bench: bool = False  # reserva que entrou
    benched: bool = False  # titular que saiu: não jogou, ou perdeu a vaga para o reserva de luxo (aí guarda os pontos que fez)
    luxury: bool = False  # reserva de luxo que entrou
    bonus: float = 0.0  # bônus de setor (fora o capitão)


@dataclass
class Resultado:
    total: float
    lines: list[Linha] = field(default_factory=list)
    bonuses: list[str] = field(default_factory=list)  # "ataque", "garcom"


def apply_bonus(lines: list[Linha], slots: list[tuple[str, int | None]], goals: dict[int, int], assists: dict[int, int]) -> tuple[float, list[str]]:
    """Bônus de setor. slots: cada vaga de titular e quem jogou nela (o titular ou o reserva que entrou; None = ninguém)."""
    by_id = {ln.player_id: ln for ln in lines if not ln.benched and ln.points is not None}
    out = 0.0
    names: list[str] = []
    ata = [pid for pos, pid in slots if pos == "ATA"]
    if len(ata) >= MIN_ATACANTES and all(pid is not None and goals.get(pid, 0) > 0 for pid in ata):
        for pid in ata:
            by_id[pid].bonus += BONUS_ATAQUE
            out += BONUS_ATAQUE
        names.append("ataque")
    meis = [pid for pos, pid in slots if pos == "MEI" and pid is not None and pid in by_id]
    if sum(1 for pid in meis if assists.get(pid, 0) > 0) >= MIN_GARCONS:
        for pid in meis:
            by_id[pid].bonus += BONUS_GARCOM
            out += BONUS_GARCOM
        names.append("garcom")
    return out, names


def _finish(lines: list[Linha], slots, total: float, goals, assists) -> Resultado:
    extra, names = apply_bonus(lines, slots, goals or {}, assists or {})
    return Resultado(round(total + extra, 2), lines, names)


def apply_luxury(lines: list[Linha], slots: list[tuple[str, int | None]], bench: dict[str, int], luxury: int | None,
                 pts: dict[int, float], mult: float) -> float:
    """Reserva de luxo: se ele jogou, ainda está no banco (nenhum titular da posição precisou dele) e fez mais que o
    pior titular da posição, entra no lugar desse titular, mesmo que o titular tenha jogado. Se o pior era o capitão,
    o luxo herda a braçadeira (e o multiplicador). Devolve quanto o total muda."""
    if luxury is None or luxury not in pts:
        return 0.0
    pos = next((p for p, pid in bench.items() if pid == luxury), None)
    if pos is None:
        return 0.0
    out = [ln for ln in lines if ln.pos == pos and not ln.benched and not ln.from_bench and ln.points is not None]
    if not out:
        return 0.0

    def raw(ln: Linha) -> float:
        return ln.points / mult if ln.captain and mult else ln.points

    worst = min(out, key=raw)
    if pts[luxury] <= raw(worst):
        return 0.0
    cap = worst.captain
    new = round(pts[luxury] * (mult if cap else 1.0), 2)
    diff = new - worst.points
    worst.benched, worst.captain = True, False
    lines.insert(lines.index(worst) + 1, Linha(luxury, pos, new, captain=cap, from_bench=True, luxury=True))
    slots[slots.index((pos, worst.player_id))] = (pos, luxury)
    del bench[pos]
    return diff


def lineup_points(starters: list[tuple[int, str]], reserves: list[tuple[int, str]], coach: int | None,
                  captain: int | None, played: dict[int, float], mult: float,
                  goals: dict[int, int] | None = None, assists: dict[int, int] | None = None,
                  luxury: int | None = None) -> Resultado:
    """Pontos do time na rodada. played: pontos de quem jogou (quem não está aí não jogou).

    O reserva entra no lugar do titular da mesma posição que não jogou (se o reserva jogou); quem entrou,
    nem que seja aos 90 do segundo tempo, jogou e fica. O reserva de luxo, além disso, toma a vaga do pior
    titular da posição se fizer mais pontos (ver apply_luxury).
    O capitão multiplica; se ele não jogou, ninguém multiplica. goals/assists: para os bônus de setor.
    """
    bench = {pos: pid for pid, pos in reserves}
    lines: list[Linha] = []
    slots: list[tuple[str, int | None]] = []
    total = 0.0
    for pid, pos in starters:
        if pid in played:
            pts = played[pid]
            is_cap = pid == captain
            if is_cap:
                pts *= mult
            lines.append(Linha(pid, pos, round(pts, 2), captain=is_cap))
            slots.append((pos, pid))
            total += pts
            continue
        sub = bench.pop(pos, None)
        if sub is not None and sub in played:
            lines.append(Linha(pid, pos, None, captain=pid == captain, benched=True))
            lines.append(Linha(sub, pos, played[sub], from_bench=True))
            slots.append((pos, sub))
            total += played[sub]
        else:
            if sub is not None:
                bench[pos] = sub  # não jogou também: continua no banco
            lines.append(Linha(pid, pos, None, captain=pid == captain))
            slots.append((pos, None))
    total += apply_luxury(lines, slots, bench, luxury, played, mult)
    if coach is not None:
        pts = played.get(coach)
        lines.append(Linha(coach, TEC, pts))
        total += pts or 0.0
    res = _finish(lines, slots, total, goals, assists)
    for pos, pid in bench.items():
        res.lines.append(Linha(pid, pos, played.get(pid)))
    return res


def partial_points(starters: list[tuple[int, str]], reserves: list[tuple[int, str]], coach: int | None, captain: int | None,
                   final: dict[int, float], done: set[int], live: dict[int, float], mult: float,
                   goals: dict[int, int] | None = None, assists: dict[int, int] | None = None,
                   luxury: int | None = None) -> Resultado:
    """Parcial da rodada em andamento.

    done: jogadores cujo jogo já tem súmula final (vale a regra de fim: pontos completos e reserva no lugar de quem não jogou).
    live: pontos ao vivo de quem está em jogo rolando; quem ainda não pontuou fica com 0.
    Quem ainda não entrou em campo (jogo não começou) não aparece em nenhum dos dois.
    Os bônus de setor também saem na parcial (provisórios).
    """
    bench = {pos: pid for pid, pos in reserves}
    lines: list[Linha] = []
    slots: list[tuple[str, int | None]] = []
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
                slots.append((pos, pid))
                continue
            sub = bench.get(pos)
            if sub is not None and sub in done and sub in final:
                del bench[pos]
                add(pid, pos, None, captain=cap, benched=True)
                add(sub, pos, final[sub], from_bench=True)
                slots.append((pos, sub))
            else:
                add(pid, pos, None, captain=cap)
                slots.append((pos, None))
        elif pid in live:
            add(pid, pos, live[pid] * m, captain=cap)
            slots.append((pos, pid))
        else:
            add(pid, pos, None, captain=cap)
            slots.append((pos, None))
    # o luxo só decide quando a posição inteira (ele e os titulares) já tem súmula final
    if luxury is not None and luxury in done:
        lpos = next((p for p, pid in bench.items() if pid == luxury), None)
        if lpos is not None and all(pid in done for pid, p in starters if p == lpos):
            total += apply_luxury(lines, slots, bench, luxury, {k: v for k, v in final.items() if k in done}, mult)
    if coach is not None:
        add(coach, "TEC", final.get(coach) if coach in done else live.get(coach))
    res = _finish(lines, slots, total, goals, assists)
    for pos, pid in bench.items():
        res.lines.append(Linha(pid, pos, final.get(pid) if pid in done else live.get(pid)))
    return res
