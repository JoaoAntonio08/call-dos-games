"""Fantasy, fase 4: liga do servidor (configuração do dono, ranking e time dos outros só com o mercado fechado)."""

from __future__ import annotations

import os
from datetime import datetime, timedelta, timezone

import httpx
import pytest

from test_integration_fantasy_coleta import FakeEspn, FakeFd
from test_integration_fantasy_time import TABLES, pick_451

pytestmark = pytest.mark.skipif(os.environ.get("RUN_INTEGRATION") != "1", reason="requer PostgreSQL sintético isolado")


@pytest.mark.asyncio
async def test_league_config_ranking_and_hidden_lineups(monkeypatch):
    from app import core
    from app.fantasy import rotas
    from app.fantasy.coleta import Coleta
    from app.fantasy.orcamento import Budget
    from app.fantasy.rodadas import advance
    from app.main import app

    async with app.router.lifespan_context(app):
        db = core.pool()
        for t in TABLES:
            await db.execute(f"DELETE FROM {t}")
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            tag = core.new_id()
            sessions = []
            for n in (1, 2):
                r = await client.post("/auth/register", json={
                    "email": f"liga-{tag}-{n}@example.invalid", "username": f"liga{tag % 10**8}{n}",
                    "display_name": f"Técnico {n}", "password": "correct horse battery staple",
                })
                assert r.status_code == 200, r.text
                sessions.append(r.json())
            owner, friend = (int(s["user"]["id"]) for s in sessions)
            h_owner = {"Authorization": f"Bearer {sessions[0]['token']}"}
            h_friend = {"Authorization": f"Bearer {sessions[1]['token']}"}
            srv = core.new_id()
            await db.execute("INSERT INTO servers (id, name, owner_id) VALUES ($1, 'Liga', $2)", srv, owner)
            await db.execute("INSERT INTO members (server_id, user_id, role) VALUES ($1, $2, 'owner'), ($1, $3, 'member')", srv, owner, friend)

            # o dono liga o Brasileirão, muda a moeda, o prêmio e o capitão; o membro não pode
            r = await client.patch(f"/servers/{srv}/fantasy", headers=h_friend, json={"comps": ["BSA"]})
            assert r.status_code == 403
            r = await client.patch(f"/servers/{srv}/fantasy", headers=h_owner, json={"comps": ["BSA"], "currency": "  cartoletas ", "prize": "Pizza paga pelo último", "captain_mult": 2})
            assert r.status_code == 200, r.text
            cfg = r.json()
            assert [c["code"] for c in cfg["comps"]] == ["BSA"] and cfg["currency"] == "cartoletas" and cfg["captain_mult"] == 2
            assert (await client.patch(f"/servers/{srv}/fantasy", headers=h_owner, json={"captain_mult": 3})).status_code == 400
            assert (await client.patch(f"/servers/{srv}/fantasy", headers=h_owner, json={"comps": ["XYZ"]})).status_code == 400
            r = await client.get(f"/servers/{srv}/fantasy", headers=h_friend)
            assert r.json()["prize"] == "Pizza paga pelo último" and r.json()["can_edit"] is False

            # dados e uma rodada 32 no futuro
            clock = {"now": datetime(2026, 10, 18, 23, 0, tzinfo=timezone.utc)}
            col = Coleta(db, FakeFd(), FakeEspn(), Budget(limit=100), now=lambda: clock["now"])
            await col.tick()
            clock["now"] = datetime(2026, 10, 23, 12, 0, tzinfo=timezone.utc)
            await col.tick()
            fd_a, fd_b = [r["fd_id"] for r in await db.fetch(
                # os dois times que a fonte falsa tem jogadores
                "SELECT tm.fd_id FROM fantasy_team_map tm JOIN fantasy_players p ON p.team_id = tm.team_id GROUP BY tm.fd_id ORDER BY count(*) DESC, tm.fd_id LIMIT 2"
            )]
            kickoff = datetime.now(timezone.utc) + timedelta(days=3)
            match32 = core.new_id()
            await db.execute(
                "INSERT INTO fantasy_matches (id, comp, season, round, kickoff, status, home_fd, away_fd) VALUES ($1, 'BSA', 2026, 32, $2, 'TIMED', $3, $4)",
                match32, kickoff, fd_a, fd_b,
            )
            rotas._market_cache.clear()
            mk = (await client.get("/fantasy/BSA/mercado", headers=h_owner)).json()
            players = [p for p in mk["players"] if p["team"] in mk["playing"]]
            body = pick_451(players)
            for h in (h_owner, h_friend):
                r = await client.put(f"/servers/{srv}/fantasy/BSA/time", headers=h, json=body)
                assert r.status_code == 200, r.text
            # o amigo escolhe outro capitão
            other_cap = body["starters"][0]
            r = await client.put(f"/servers/{srv}/fantasy/BSA/time", headers=h_friend, json=dict(body, captain=other_cap))
            assert r.status_code == 200

            # mercado aberto: ninguém vê o time do outro
            r = await client.get(f"/servers/{srv}/fantasy/BSA/time/{owner}?rodada=32", headers=h_friend)
            assert r.status_code == 403
            # sem dizer a rodada vale a última visível (31), que ele não jogou
            assert (await client.get(f"/servers/{srv}/fantasy/BSA/time/{owner}", headers=h_friend)).status_code == 404
            # o próprio dono vê a dele
            assert (await client.get(f"/servers/{srv}/fantasy/BSA/time/{owner}?rodada=32", headers=h_owner)).status_code == 404
            r = await client.get(f"/servers/{srv}/fantasy/BSA/ranking", headers=h_friend)
            assert r.status_code == 200 and r.json()["shown_round"] == 31 and len(r.json()["people"]) == 2  # a última fechada

            # mercado fecha: congela e todo mundo vê
            after = kickoff + timedelta(minutes=1)
            monkeypatch.setattr(rotas, "now", lambda: after)
            await advance(db, "BSA", after)
            r = await client.get(f"/servers/{srv}/fantasy/BSA/time/{owner}", headers=h_friend)
            assert r.status_code == 200, r.text
            seen = r.json()
            assert seen["round"] == 32 and seen["captain"] == body["captain"] and len(seen["picks"]) == 13

            # jogo rolando: o capitão do dono fez um gol (parcial: 8 × 2) e o técnico empata
            from app.fantasy import parciais

            parciais._cache.clear()
            live = [{"kind": "gol", "player": body["captain"], "team": None, "minute": 12, "penalty": False}]
            await db.execute(
                "UPDATE fantasy_matches SET live_state = 'in', live = $2::jsonb, home_goals = 1, away_goals = 1 WHERE id = $1",
                match32, __import__("json").dumps(live),
            )
            r = await client.get(f"/servers/{srv}/fantasy/BSA/ranking", headers=h_friend)
            rk = r.json()
            assert rk["live"] is True and rk["shown_round"] == 32
            owner_row = next(p for p in rk["people"] if p["user"]["id"] == str(owner))
            # o técnico é de um dos times do jogo: empate parcial vale 1
            assert owner_row["round_points"] == pytest.approx(16 + 1)
            r = await client.get(f"/servers/{srv}/fantasy/BSA/time/{owner}", headers=h_friend)
            assert r.json()["live"] is True
            assert next(p for p in r.json()["picks"] if p["id"] == body["captain"])["points"] == 16
            parciais._cache.clear()

            # chegou a súmula ao vivo: parcial completa (gol + finalização para fora + desarmes do setor)
            cap_team = await db.fetchval("SELECT team_id FROM fantasy_players WHERE id = $1", body["captain"])
            await db.execute(
                "UPDATE fantasy_matches SET sheet_at = now(), tackles = $2::jsonb WHERE id = $1",
                match32, __import__("json").dumps({str(cap_team): 10}),
            )
            await db.execute(
                """
                INSERT INTO fantasy_player_stats (match_id, player_id, team_id, started, played, minutes, pos, stats)
                VALUES ($1, $2, $3, true, true, 90, NULL, '{"gols": 1, "no_gol": 1, "finalizacoes": 2}'::jsonb)
                """,
                match32, body["captain"], cap_team,
            )
            rk = (await client.get(f"/servers/{srv}/fantasy/BSA/ranking", headers=h_friend)).json()
            owner_row = next(p for p in rk["people"] if p["user"]["id"] == str(owner))
            # sozinho no time, o capitão leva os 10 desarmes; (8 + 0,8 + 10) × 2 + empate do técnico
            assert owner_row["round_points"] == pytest.approx((8 + 0.8 + 10) * 2 + 1)
            await db.execute("DELETE FROM fantasy_player_stats WHERE match_id = $1", match32)
            await db.execute("UPDATE fantasy_matches SET sheet_at = NULL WHERE id = $1", match32)
            parciais._cache.clear()

            # rodada acaba: o capitão do dono fez 10, o do amigo 1; capitão vale 2×
            await db.execute("UPDATE fantasy_matches SET stats_done = true, scored = true, live_state = 'post', home_goals = 0, away_goals = 0 WHERE id = $1", match32)
            for pid in body["starters"]:
                await db.execute(
                    "INSERT INTO fantasy_scores (match_id, player_id, comp, season, round, home, points, minutes) VALUES ($1, $2, 'BSA', 2026, 32, true, $3, 90)",
                    match32, pid, 10.0 if pid == body["captain"] else 1.0,
                )
            end = kickoff + timedelta(hours=3)
            await advance(db, "BSA", end)
            monkeypatch.setattr(rotas, "now", lambda: end)
            r = await client.get(f"/servers/{srv}/fantasy/BSA/ranking", headers=h_friend)
            rk = r.json()
            assert rk["shown_round"] == 32
            assert [p["user"]["id"] for p in rk["people"]] == [str(owner), str(friend)]
            assert rk["people"][0]["total"] == pytest.approx(10 * 1 + 10 * 2)
            assert rk["people"][1]["total"] == pytest.approx(9 * 1 + 1 * 2 + 10)
            assert rk["league"]["currency"] == "cartoletas"
            r = await client.get(f"/servers/{srv}/fantasy/BSA/time/{owner}?rodada=32", headers=h_friend)
            cap_line = next(p for p in r.json()["picks"] if p["id"] == body["captain"])
            assert cap_line["points"] == 20

            # desligar o campeonato tira o acesso
            r = await client.patch(f"/servers/{srv}/fantasy", headers=h_owner, json={"comps": []})
            assert r.status_code == 200 and r.json()["comps"] == []
            assert (await client.get(f"/servers/{srv}/fantasy/BSA/ranking", headers=h_owner)).status_code == 404
