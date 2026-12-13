"""Fantasy, fase 3: mercado e meu time pela API, com PostgreSQL de verdade e fontes falsas."""

from __future__ import annotations

import asyncio
import os
from datetime import datetime, timedelta, timezone

import httpx
import pytest

from test_integration_fantasy_coleta import FakeEspn, FakeFd

pytestmark = pytest.mark.skipif(os.environ.get("RUN_INTEGRATION") != "1", reason="requer PostgreSQL sintético isolado")

TABLES = ("fantasy_lineups", "fantasy_picks", "fantasy_squads", "fantasy_leagues", "fantasy_price_history", "fantasy_prices",
          "fantasy_rounds", "fantasy_scores", "fantasy_player_stats", "fantasy_matches", "fantasy_players", "fantasy_team_map",
          "fantasy_comp_teams", "fantasy_teams", "fantasy_calls", "fantasy_sync", "fantasy_server_comps", "fantasy_posts",
          "fantasy_champions")


def pick_451(players: list[dict]) -> dict:
    want = {"GOL": 1, "ZAG": 2, "LAT": 2, "MEI": 5, "ATA": 1}  # a fonte falsa só tem 2 atacantes
    by = sorted(players, key=lambda p: p["price"])
    starters = []
    for pos, n in want.items():
        starters += [p["id"] for p in by if p["pos"] == pos][:n]
    coach = next(p["id"] for p in by if p["pos"] == "TEC")
    # reserva custa no máximo o titular mais barato da posição: o goleiro mais barato fica no banco
    keepers = [p["id"] for p in by if p["pos"] == "GOL"]
    reserve, starters[0] = keepers[0], keepers[1]
    return {"formation": "4-5-1", "starters": starters, "reserves": [reserve], "captain": starters[-1], "coach": coach}


@pytest.mark.asyncio
async def test_market_and_my_team(monkeypatch):
    from app import core
    from app.fantasy import rotas
    from app.fantasy.coleta import Coleta
    from app.fantasy.orcamento import Budget
    from app.fantasy.liga import snapshot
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
                    "email": f"fant-{tag}-{n}@example.invalid", "username": f"fant{tag % 10**8}{n}",
                    "display_name": f"Fã {n}", "password": "correct horse battery staple",
                })
                assert r.status_code == 200, r.text
                sessions.append(r.json())
            me, outsider = (int(s["user"]["id"]) for s in sessions)
            h_me = {"Authorization": f"Bearer {sessions[0]['token']}"}
            h_out = {"Authorization": f"Bearer {sessions[1]['token']}"}
            srv, other_srv = core.new_id(), core.new_id()
            await db.execute("INSERT INTO servers (id, name, owner_id) VALUES ($1, 'Liga', $2), ($3, 'Outro', $2)", srv, me, other_srv)
            await db.execute("INSERT INTO members (server_id, user_id, role) VALUES ($1, $2, 'owner'), ($3, $2, 'owner')", srv, me, other_srv)
            await db.execute("INSERT INTO fantasy_server_comps (server_id, comp) VALUES ($1, 'BSA')", srv)

            # dados: rodada 31 inteira (fontes falsas) e fechada
            clock = {"now": datetime(2026, 10, 18, 23, 0, tzinfo=timezone.utc)}
            col = Coleta(db, FakeFd(), FakeEspn(), Budget(limit=100), now=lambda: clock["now"])
            await col.tick()
            clock["now"] = datetime(2026, 10, 23, 12, 0, tzinfo=timezone.utc)
            await col.tick()
            # uma rodada 32 no futuro, entre dois times já casados
            fd_a, fd_b = [r["fd_id"] for r in await db.fetch(
                # os dois times que a fonte falsa tem jogadores
                "SELECT tm.fd_id FROM fantasy_team_map tm JOIN fantasy_players p ON p.team_id = tm.team_id GROUP BY tm.fd_id ORDER BY count(*) DESC, tm.fd_id LIMIT 2"
            )]
            kickoff = datetime.now(timezone.utc) + timedelta(days=3)
            match32 = core.new_id()
            await db.execute(
                "INSERT INTO fantasy_matches (id, comp, season, round, kickoff, status, home_fd, away_fd, home_name, away_name) VALUES ($1, 'BSA', 2026, 32, $2, 'TIMED', $3, $4, 'A', 'B')",
                match32, kickoff, fd_a, fd_b,
            )
            rotas._market_cache.clear()

            r = await client.get("/fantasy/BSA/mercado", headers=h_me)
            assert r.status_code == 200, r.text
            m = r.json()
            assert m["rodada"]["numero"] == 32 and m["rodada"]["status"] == "aberto"
            assert len(m["games"]) == 1 and m["games"][0]["home_team"]
            players = m["players"]
            assert players and all(p["price"] > 0 and p["mv"] > 0 for p in players)
            scored = [p for p in players if p["games"]]
            assert scored and all(p["avg"] is not None for p in scored)
            assert any(p["scouts"] for p in scored)

            # não é membro / servidor sem o campeonato
            assert (await client.get(f"/servers/{srv}/fantasy/BSA/time", headers=h_out)).status_code == 404
            assert (await client.get(f"/servers/{other_srv}/fantasy/BSA/time", headers=h_me)).status_code == 404
            assert (await client.get(f"/servers/{srv}/fantasy/XYZ/time", headers=h_me)).status_code == 404

            r = await client.get(f"/servers/{srv}/fantasy/BSA/time", headers=h_me)
            assert r.status_code == 200 and r.json()["cash"] == 100 and r.json()["league"]["currency"] == "moedas"

            # só os dois times do jogo 32 jogam a rodada: os outros não podem ser comprados
            assert m["playing"] is not None and len(m["playing"]) == 2
            off = next(p for p in players if p["team"] not in m["playing"] and p["pos"] == "TEC")
            players = [p for p in players if p["team"] in m["playing"]]
            body = pick_451(players)
            r = await client.put(f"/servers/{srv}/fantasy/BSA/time", headers=h_me, json=dict(body, coach=off["id"]))
            assert r.status_code == 400 and "Sem jogo nesta rodada" in r.json()["error"]
            bad = dict(body, captain=body["reserves"][0])
            r = await client.put(f"/servers/{srv}/fantasy/BSA/time", headers=h_me, json=bad)
            assert r.status_code == 400 and "capitão" in r.json()["error"]

            r = await client.put(f"/servers/{srv}/fantasy/BSA/time", headers=h_me, json=dict(body, name="Os Brabos"))
            assert r.status_code == 200, r.text
            t = r.json()
            price = {p["id"]: p["price"] for p in players}
            # reserva não custa: o saldo pagou só titulares e técnico
            spent = sum(price[i] for i in body["starters"] + [body["coach"]])
            assert t["cash"] == pytest.approx(100 - spent, abs=0.01)
            assert t["value"] == pytest.approx(spent, abs=0.01)
            # reserva mais caro que o titular da posição não passa
            pricier = dict(body, starters=[body["reserves"][0], *body["starters"][1:]], reserves=[body["starters"][0]])
            if price[body["starters"][0]] > price[body["reserves"][0]]:
                r = await client.put(f"/servers/{srv}/fantasy/BSA/time", headers=h_me, json=pricier)
                assert r.status_code == 400 and "titular mais barato" in r.json()["error"]
            assert t["name"] == "Os Brabos" and len(t["picks"]) == 13 and t["captain"] == body["captain"]
            # reserva de luxo: só um dos reservas; fica salvo e volta na tela
            r = await client.put(f"/servers/{srv}/fantasy/BSA/time", headers=h_me, json=dict(body, luxury=body["starters"][0]))
            assert r.status_code == 400 and "luxo" in r.json()["error"]
            r = await client.put(f"/servers/{srv}/fantasy/BSA/time", headers=h_me, json=dict(body, luxury=body["reserves"][0]))
            assert r.status_code == 200 and r.json()["luxury"] == body["reserves"][0]

            # a posição do jogador muda depois (elenco da ESPN corrigiu): no meu time ele segue na da compra
            moved = body["starters"][1]
            old = next(p["pos"] for p in players if p["id"] == moved)
            await db.execute("UPDATE fantasy_players SET pos = 'ATA' WHERE id = $1", moved)
            r = await client.get(f"/servers/{srv}/fantasy/BSA/time", headers=h_me)
            assert next(p["pos"] for p in r.json()["picks"] if p["id"] == moved) == old
            r = await client.put(f"/servers/{srv}/fantasy/BSA/time", headers=h_me, json=body)
            assert r.status_code == 200, r.text

            # sem saldo, trocar um meia por um meia caro não dá
            await db.execute("UPDATE fantasy_squads SET cash = 0 WHERE user_id = $1", me)
            out_mei = next(i for i in body["starters"] if price[i] and next(p for p in players if p["id"] == i)["pos"] == "MEI")
            pricey = next(p["id"] for p in players if p["pos"] == "MEI" and p["id"] not in body["starters"])
            await db.execute("UPDATE fantasy_prices SET price = 30 WHERE player_id = $1", pricey)
            swap = dict(body, starters=[pricey if i == out_mei else i for i in body["starters"]])
            r = await client.put(f"/servers/{srv}/fantasy/BSA/time", headers=h_me, json=swap)
            assert r.status_code == 400 and "Saldo insuficiente" in r.json()["error"]
            await db.execute("UPDATE fantasy_squads SET cash = $2 WHERE user_id = $1", me, t["cash"])

            # corrida: a primeira olhada vê o mercado aberto, mas ele fecha antes da gravação; não grava nada
            ticks = iter([kickoff - timedelta(seconds=1), kickoff + timedelta(seconds=1)])
            monkeypatch.setattr(rotas, "now", lambda: next(ticks, kickoff + timedelta(seconds=1)))
            before = await db.fetchval("SELECT updated_at FROM fantasy_squads WHERE user_id = $1", me)
            r = await client.put(f"/servers/{srv}/fantasy/BSA/time", headers=h_me, json=dict(body, name="Tarde Demais"))
            assert r.status_code == 409 and "acabou de fechar" in r.json()["error"]
            assert await db.fetchval("SELECT updated_at FROM fantasy_squads WHERE user_id = $1", me) == before
            monkeypatch.setattr(rotas, "now", lambda: kickoff - timedelta(hours=1))

            # salvamento em andamento: o congelamento da rodada espera ele terminar e pega o time novo
            async with db.acquire() as con, con.transaction():
                await con.execute("SELECT pg_advisory_xact_lock_shared(hashtext($1))", "fantasy-market:BSA:2026")
                frozen = asyncio.create_task(snapshot(db, "BSA", 2026, 32))
                await asyncio.sleep(0.3)
                assert not frozen.done(), "o congelamento esperou o salvamento"
                new_cap = next(i for i in body["starters"] if i != body["captain"])
                await con.execute("UPDATE fantasy_squads SET captain = $2 WHERE user_id = $1", me, new_cap)
            assert await asyncio.wait_for(frozen, 5) == 1
            assert await db.fetchval("SELECT captain FROM fantasy_lineups WHERE round = 32") == new_cap
            # time já congelado nesta rodada: salvar de novo (relógio ainda aberto) também não passa
            r = await client.put(f"/servers/{srv}/fantasy/BSA/time", headers=h_me, json=body)
            assert r.status_code == 409
            await db.execute("DELETE FROM fantasy_lineups WHERE round = 32")
            await db.execute("UPDATE fantasy_squads SET captain = $2 WHERE user_id = $1", me, body["captain"])

            # mercado fecha no 1º jogo da rodada
            monkeypatch.setattr(rotas, "now", lambda: kickoff + timedelta(minutes=1))
            r = await client.put(f"/servers/{srv}/fantasy/BSA/time", headers=h_me, json=body)
            assert r.status_code == 409

            # rodada 32 rola: escalação congela; acaba: o time pontua (capitão em dobro? não: 1,5 padrão)
            await advance(db, "BSA", kickoff + timedelta(minutes=1))
            assert await db.fetchval("SELECT count(*) FROM fantasy_lineups WHERE round = 32") == 1
            cap = body["captain"]
            await db.execute("UPDATE fantasy_matches SET stats_done = true, scored = true, live_state = 'post', home_goals = 1, away_goals = 0 WHERE id = $1", match32)
            for pid in body["starters"]:
                await db.execute(
                    "INSERT INTO fantasy_scores (match_id, player_id, comp, season, round, home, points, minutes) VALUES ($1, $2, 'BSA', 2026, 32, true, $3, 90)",
                    match32, pid, 4.0 if pid == cap else 1.0,
                )
            await advance(db, "BSA", kickoff + timedelta(hours=3))
            pts = await db.fetchval("SELECT points FROM fantasy_lineups WHERE round = 32")
            assert pts == pytest.approx(10 * 1.0 + 4.0 * 1.5)
            monkeypatch.setattr(rotas, "now", lambda: kickoff + timedelta(hours=3))
            r = await client.get(f"/servers/{srv}/fantasy/BSA/time", headers=h_me)
            assert r.json()["history"] == [{"round": 32, "points": pytest.approx(16.0)}]
