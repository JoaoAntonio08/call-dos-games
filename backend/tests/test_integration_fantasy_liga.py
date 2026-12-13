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
    from app.fantasy.rodadas import current_round as rodadas_current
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
            # o técnico é do clube do capitão: faz 10% do que o clube fez até agora (o gol do capitão, 8)
            assert owner_row["round_points"] == pytest.approx(16 + 0.8)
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
            # sozinho no time, o capitão leva os 10 desarmes; (8 + 0,8 + 10) × 2 + 10% disso para o técnico do clube
            assert owner_row["round_points"] == pytest.approx((8 + 0.8 + 10) * 2 + (8 + 0.8 + 10) * 0.1)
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
            # auditoria P1: se a pontuação dos times quebra no meio, a rodada NÃO fica fechada (nem os preços mudam)
            from app.fantasy import rodadas as rod

            prices_before = await db.fetch("SELECT player_id, price FROM fantasy_prices WHERE comp = 'BSA' ORDER BY player_id")

            async def boom(*_a, **_k):
                raise RuntimeError("queda no meio da pontuação")

            real_score = rod.score_lineups
            monkeypatch.setattr(rod, "score_lineups", boom)
            with pytest.raises(RuntimeError):
                await advance(db, "BSA", end)
            assert await db.fetchval("SELECT count(*) FROM fantasy_rounds WHERE comp = 'BSA' AND round = 32") == 0
            assert await db.fetch("SELECT player_id, price FROM fantasy_prices WHERE comp = 'BSA' ORDER BY player_id") == prices_before
            monkeypatch.setattr(rod, "score_lineups", real_score)
            # a próxima volta fecha certinho, com os pontos
            await advance(db, "BSA", end)
            assert await db.fetchval("SELECT count(*) FROM fantasy_lineups WHERE comp = 'BSA' AND round = 32 AND points IS NULL") == 0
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

            # ---- fases 8 a 10: resumo no chat, campeão no Hall, confrontos, escudo, troféus, lembrete e gol na call
            from app.fantasy import social

            text_ch, voice_ch = core.new_id(), core.new_id()
            await db.execute(
                "INSERT INTO channels (id, server_id, type, name, position) VALUES ($1, $3, 'text', 'geral', 0), ($2, $3, 'voice', 'Sala', 1)",
                text_ch, voice_ch, srv,
            )
            # auditoria: envio que falha fica na fila e sai na próxima volta, uma vez só
            real_say = social.say

            async def say_down(*_a, **_k):
                raise RuntimeError("chat fora do ar")

            monkeypatch.setattr(social, "say", say_down)
            assert await social.round_closed(db, "BSA", 2026, 32) == 0
            row = await db.fetchrow("SELECT status, attempts, message_id, next_try FROM fantasy_posts WHERE server_id = $1 AND round = 32 AND kind = 'resumo'", srv)
            assert row["status"] == "pending" and row["attempts"] == 1 and row["message_id"] is not None
            reserved = row["message_id"]
            monkeypatch.setattr(social, "say", real_say)
            assert await social.round_closed(db, "BSA", 2026, 32) == 0  # ainda esperando o backoff
            later = row["next_try"] + timedelta(seconds=1)
            assert (await social.deliver(db, later, "BSA"))["sent"] >= 1
            assert await social.round_closed(db, "BSA", 2026, 32, now=later) == 0  # uma vez só
            # mesma mensagem reservada mandada de novo (o envio deu certo mas a confirmação não): não duplica
            assert await social._deliver_one(db, srv, "BSA", 2026, 32, "resumo", message_id=reserved)
            msgs = await db.fetch(
                "SELECT id, content, embeds, author_name FROM messages WHERE channel_id = $1 AND webhook_id = $2 ORDER BY id", text_ch, social.BOT_ID
            )
            summaries = [m for m in msgs if m["embeds"] not in (None, "[]", [])]
            assert len(summaries) == 1 and summaries[0]["id"] == reserved
            msg = summaries[0]
            card = __import__("json").loads(msg["embeds"])[0] if isinstance(msg["embeds"], str) else msg["embeds"][0]
            assert msg["author_name"] == "Fantasy" and card["title"].startswith("Rodada 32 fechada")
            assert "Mito da rodada:** Técnico 1" in card["description"]

            # o dono escolhe outro canal para o resumo; canal de voz não vale
            assert (await client.patch(f"/servers/{srv}/fantasy", headers=h_owner, json={"channel_id": str(voice_ch)})).status_code == 400
            r = await client.patch(f"/servers/{srv}/fantasy", headers=h_owner, json={"channel_id": str(text_ch)})
            assert r.status_code == 200 and r.json()["channel_id"] == str(text_ch)

            # fim de temporada: campeão no Hall da Fama
            totals = await social.season_totals(db, srv, "BSA", 2026, 32)
            await social.crown(db, srv, "BSA", 2026, totals, await social.names_of(db, srv, list(totals)))
            champ = await db.fetchrow("SELECT user_id, message_id FROM fantasy_champions WHERE server_id = $1", srv)
            assert champ["user_id"] == owner
            assert await db.fetchval("SELECT count(*) FROM hall_entries WHERE message_id = $1", champ["message_id"]) == 1
            hall = (await client.get(f"/servers/{srv}/hall", headers=h_friend)).json()
            assert "campeão do Fantasy" in hall[0]["message"]["content"] and "Pizza" in hall[0]["message"]["content"]

            # confronto direto: dono 30 x 21 amigo
            r = await client.get(f"/servers/{srv}/fantasy/BSA/confrontos?rodada=32", headers=h_friend)
            duel = r.json()
            assert r.status_code == 200 and len(duel["pairs"]) == 1 and duel["bye"] is None
            pair = duel["pairs"][0]
            winner = pair["a"] if pair["result"] == 1 else pair["b"]
            assert winner["id"] == str(owner)
            assert duel["table"][0]["user"]["id"] == str(owner) and duel["table"][0]["pts"] == 3 and duel["table"][1]["d"] == 1

            # escudo do time
            r = await client.put(f"/servers/{srv}/fantasy/BSA/escudo", headers=h_owner, json={"color": "#112233", "alt_color": "#FFFFFF", "abbr": "b-r"})
            assert r.status_code == 200 and r.json()["crest"] == {"color": "#112233", "alt_color": "#ffffff", "abbr": "BR"}
            assert (await client.put(f"/servers/{srv}/fantasy/BSA/escudo", headers=h_owner, json={"color": "red", "alt_color": "#ffffff", "abbr": "X"})).status_code == 400
            rk = (await client.get(f"/servers/{srv}/fantasy/BSA/ranking", headers=h_friend)).json()
            assert next(p for p in rk["people"] if p["user"]["id"] == str(owner))["crest"]["abbr"] == "BR"

            # troféus no perfil (o amigo vê os do dono) e o Fantasy na retrospectiva do mês
            prof = (await client.get(f"/users/{owner}", headers=h_friend)).json()
            keys = {t["key"] for t in prof["fantasy_trophies"]}
            assert {"campeao", "mito"} <= keys
            r = await client.get(f"/servers/{srv}/retrospectiva", headers=h_friend)
            assert r.status_code == 200, r.text
            retro = r.json()
            assert retro["fantasy"]["top"][0]["user"]["id"] == str(owner)
            assert retro["fantasy"]["best_round"]["value"] == pytest.approx(30)
            assert retro["fantasy"]["captain"]["user"]["id"] == str(owner)

            # gol ao vivo: só quem está na call do servidor recebe, com os pontos de cada dono
            sent = []

            async def fake_send(users, event, data):
                sent.append((set(users), event, data))

            monkeypatch.setattr(social.hub, "send", fake_send)
            monkeypatch.setattr(social.hub, "voice", {voice_ch: {friend: {}}})
            n = await social.goals_in_call(db, match32, [{"kind": "gol", "player": body["captain"], "minute": 10}])
            assert n == 1 and sent[0][0] == {friend} and sent[0][1] == "fantasy_goal"
            owners = {o["user_id"]: o["points"] for o in sent[0][2]["owners"]}
            assert owners == {str(owner): 16.0, str(friend): 8.0}
            monkeypatch.setattr(social.hub, "voice", {})
            assert await social.goals_in_call(db, match32, [{"kind": "gol", "player": body["captain"], "minute": 11}]) == 0

            # lembrete: 1 h antes do próximo mercado fechar, quem não mexeu no time desde a última rodada
            sent.clear()
            await db.execute("DELETE FROM fantasy_matches WHERE comp = 'BSA' AND season = 2026 AND round > 32")
            k33 = end + timedelta(hours=5)
            await db.execute(
                "INSERT INTO fantasy_matches (id, comp, season, round, kickoff, status, home_fd, away_fd) VALUES ($1, 'BSA', 2026, 33, $2, 'TIMED', $3, $4)",
                core.new_id(), k33, fd_a, fd_b,
            )
            nxt = await rodadas_current(db, "BSA", k33 - timedelta(hours=1))
            assert nxt.round == 33 and nxt.status == "aberto"
            assert await social.remind(db, "BSA", k33 - timedelta(hours=3)) == 0  # ainda cedo
            assert await social.remind(db, "BSA", k33 - timedelta(hours=1)) == 2
            assert {e for _, e, _ in sent} == {"fantasy_reminder"} and sent[0][2]["round"] == 33
            assert await social.remind(db, "BSA", k33 - timedelta(minutes=30)) == 0  # uma vez só

            # desligar o campeonato tira o acesso
            r = await client.patch(f"/servers/{srv}/fantasy", headers=h_owner, json={"comps": []})
            assert r.status_code == 200 and r.json()["comps"] == []
            assert (await client.get(f"/servers/{srv}/fantasy/BSA/ranking", headers=h_owner)).status_code == 404
