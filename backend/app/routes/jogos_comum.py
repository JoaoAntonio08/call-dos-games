"""Jogos em comum: no perfil de um amigo, os jogos que vocês dois já abriram.

Guarda só o nome do jogo e a última vez em que ele foi aberto (nada de horas), e só o que já aparecia no "jogando agora":
invisível não conta. Aparece apenas entre amigos, e só o que os dois têm. Quem desliga tem a lista apagada na hora,
e também deixa de ver a dos outros.
"""

from __future__ import annotations

import re
import unicodedata

from ..core import pool

KEEP = 300  # jogos por pessoa; passou disso, os mais antigos saem
SHOW = 12


def game_key(name: str) -> str:
    """O mesmo jogo com nome um pouco diferente na Steam e no app do PC (™, acento, dois-pontos) conta como um só."""
    text = re.sub(r"[™®©]", "", name)  # antes do NFKD, que transformaria ™ em "TM"
    text = unicodedata.normalize("NFKD", text).casefold()
    return "".join(c for c in text if c.isalnum())[:80]


async def remember(user_id: int, name: str) -> None:
    key = game_key(name)
    if not key:
        return
    async with pool().acquire() as con, con.transaction():
        # trava a pessoa: se ela estiver desligando agora, ou isto entra antes de apagar, ou nem entra
        if not await con.fetchval("SELECT share_games FROM users WHERE id = $1 FOR UPDATE", user_id):
            return
        await con.execute(
            """INSERT INTO played_games (user_id, key, name) VALUES ($1, $2, $3)
               ON CONFLICT (user_id, key) DO UPDATE SET last_at = now(), name = EXCLUDED.name""",
            user_id, key, name.replace("\x00", "")[:80],
        )
        await con.execute(
            "DELETE FROM played_games WHERE user_id = $1 AND key IN (SELECT key FROM played_games WHERE user_id = $1 ORDER BY last_at DESC OFFSET $2)",
            user_id, KEEP,
        )


async def set_sharing(user_id: int, on: bool) -> None:
    async with pool().acquire() as con, con.transaction():
        await con.execute("UPDATE users SET share_games = $2 WHERE id = $1", user_id, on)
        if not on:
            await con.execute("DELETE FROM played_games WHERE user_id = $1", user_id)


async def in_common(a: int, b: int) -> list[str]:
    """Os dois já abriram: primeiro os que os dois jogaram há menos tempo. Quem chama já conferiu que são amigos."""
    rows = await pool().fetch(
        """SELECT x.name FROM played_games x JOIN played_games y ON y.key = x.key AND y.user_id = $2
           JOIN users ua ON ua.id = x.user_id AND ua.share_games JOIN users ub ON ub.id = y.user_id AND ub.share_games
           WHERE x.user_id = $1 ORDER BY LEAST(x.last_at, y.last_at) DESC, x.name LIMIT $3""",
        a, b, SHOW,
    )
    return [r["name"] for r in rows]
