"""Apagar arquivo sem perder a conta: o registro sai de `files` e entra na fila `file_removals` na mesma transação.

Quem olha de fora já não acha o arquivo, mas ele continua contando na cota até sair do disco de verdade. Se o disco
recusar (arquivo preso, permissão), a fila tenta de novo sozinha, inclusive depois de reiniciar.
"""

from __future__ import annotations

import asyncio
import json
import logging
from typing import Any, Iterable

from .core import pool, settings, sid

log = logging.getLogger("cdg.descarte")
SWEEP_EVERY = 300
CLIP_WAIT = "1 hour"  # clipe que subiu e nunca foi publicado


async def retire(con: Any, ids: Iterable[int]) -> list[int]:
    """Dentro da transação de quem chama. Depois do commit, chame `sweep` com o que voltou."""
    rows = await con.fetch(
        """WITH gone AS (DELETE FROM files WHERE id = ANY($1::bigint[]) RETURNING id, owner_id, path, still_path, stored_size)
           INSERT INTO file_removals (id, owner_id, path, still_path, stored_size) SELECT * FROM gone RETURNING id""",
        list(ids),
    )
    return [r["id"] for r in rows]


async def in_use(con: Any, fid: int) -> bool:
    """Alguma mensagem mostra este arquivo (anexo, som da figurinha ou imagem de cartão)?"""
    f = sid(fid)
    return bool(await con.fetchval(
        """SELECT 1 FROM messages WHERE attachments @> $1::jsonb OR attachments @> $2::jsonb OR embeds @> $3::jsonb OR embeds @> $4::jsonb LIMIT 1""",
        json.dumps([{"id": f}]), json.dumps([{"sound": {"id": f}}]), json.dumps([{"image": {"file_id": f}}]), json.dumps([{"thumbnail": {"file_id": f}}]),
    ))


async def drop_unused(fid: int, *, owner: int | None = None, recent: bool = False, pending_clip: bool = False) -> bool:
    """Apaga o anexo se nenhuma mensagem usa. Quem publica prende a mesma linha (`hold`), então um espera o outro:
    ou a mensagem entra e o arquivo fica, ou o arquivo sai e a mensagem é recusada."""
    async with pool().acquire() as con, con.transaction():
        if not await con.fetchval(
            f"""SELECT id FROM files WHERE id = $1 AND kind = 'attachment' AND ($2::bigint IS NULL OR owner_id = $2)
                  AND (NOT $3 OR created_at > now() - interval '1 hour') AND (NOT $4 OR (clip AND created_at < now() - interval '{CLIP_WAIT}'))
                FOR UPDATE""",
            fid, owner, recent, pending_clip,
        ):
            return False
        # comando separado de propósito: só assim ele enxerga a mensagem gravada enquanto a trava acima esperava
        if await in_use(con, fid):
            return False
        ids = await retire(con, [fid])
    await sweep(ids)
    return bool(ids)


async def hold(con: Any, attachments: list | None, embeds: list | None) -> bool:
    """Prende até o commit os arquivos que a mensagem vai mostrar. False = algum já não existe."""
    ids = {int(a["id"]) for a in attachments or [] if isinstance(a, dict) and a.get("id")}
    ids |= {int(e[k]["file_id"]) for e in embeds or [] if isinstance(e, dict) for k in ("image", "thumbnail") if (e.get(k) or {}).get("file_id")}
    if not ids:
        return True
    got = await con.fetch("SELECT id FROM files WHERE id = ANY($1::bigint[]) ORDER BY id FOR KEY SHARE", sorted(ids))
    return len(got) == len(ids)


def _erase(rel: str | None) -> None:
    if not rel:
        return
    path = (settings.upload_dir / rel).resolve()
    if settings.upload_dir.resolve() in path.parents:
        path.unlink(missing_ok=True)


async def sweep(ids: list[int] | None = None) -> int:
    """Tira do disco o que está na fila (ou só estes). Nunca derruba quem chamou: o que falhar fica para a próxima."""
    if ids is not None and not ids:
        return 0
    done = 0
    try:
        rows = await pool().fetch(
            """SELECT id, path, still_path FROM file_removals WHERE CASE WHEN $1::bigint[] IS NULL THEN retry_at <= now() ELSE id = ANY($1::bigint[]) END
               ORDER BY retry_at LIMIT 500""",
            ids,
        )
        for r in rows:
            try:
                _erase(r["path"])
                _erase(r["still_path"])
            except OSError as e:
                log.warning("arquivo %s não saiu do disco, tento de novo depois (%s)", r["id"], type(e).__name__)
                await pool().execute(
                    "UPDATE file_removals SET tries = tries + 1, retry_at = now() + LEAST(60 * power(2, LEAST(tries, 10)), 21600) * interval '1 second' WHERE id = $1", r["id"],
                )
                continue
            await pool().execute("DELETE FROM file_removals WHERE id = $1", r["id"])
            done += 1
    except Exception as e:  # noqa: BLE001 — a fila está no banco: a próxima volta retoma
        log.warning("descarte: volta interrompida (%s)", type(e).__name__)
    return done


async def queue_leftover(fid: int, owner_id: int, path: str, still: str | None, size: int) -> None:
    """O envio falhou e o arquivo já escrito não quis sair: entra na fila como os outros."""
    await pool().execute(
        "INSERT INTO file_removals (id, owner_id, path, still_path, stored_size) VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING", fid, owner_id, path, still, size,
    )


async def clean() -> None:
    await sweep()
    for r in await pool().fetch(f"SELECT id FROM files WHERE clip AND created_at < now() - interval '{CLIP_WAIT}' LIMIT 200"):
        await drop_unused(r["id"], pending_clip=True)


async def removal_loop() -> None:
    while True:
        try:
            await clean()
        except Exception as e:  # noqa: BLE001
            log.warning("descarte: limpeza falhou (%s)", type(e).__name__)
        await asyncio.sleep(SWEEP_EVERY)
