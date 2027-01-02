"""O que entra em "Baixar meus dados" além de conta, servidores, amizades, mensagens e coleção.

Tabela nova com dado de pessoa? Some aqui também (e na página /privacidade). Segredos (senha, chaves de aviso,
autorização do Spotify) nunca saem: o arquivo diz só que existem.
"""

from __future__ import annotations

import json
from datetime import date, datetime
from typing import Any

from .core import file_url, sid

# chave no arquivo: consulta (sempre só do que é da pessoa, $1)
LISTS: dict[str, str] = {
    "perfil_por_servidor": """SELECT s.name AS servidor, m.bio, m.avatar_id AS foto, m.banner_id AS banner, m.flair AS enfeites, m.timeout_until AS castigo_ate
        FROM members m JOIN servers s ON s.id = m.server_id WHERE m.user_id = $1 ORDER BY m.joined_at""",
    "votos_em_enquetes": """SELECT p.question AS enquete, p.options->>v.option::int AS voto FROM poll_votes v JOIN polls p USING (message_id)
        WHERE v.user_id = $1 ORDER BY v.message_id""",
    "musicas_que_voce_ouviu": """SELECT s.name AS servidor, h.month AS mes, h.title AS musica, h.author AS de, h.n AS vezes
        FROM music_heard h JOIN servers s ON s.id = h.server_id WHERE h.user_id = $1 ORDER BY h.month, h.n DESC, h.video_id""",
    "palpites_que_voce_criou": """SELECT s.name AS servidor, p.question AS pergunta, p.created_at AS em FROM palpites p JOIN servers s ON s.id = p.server_id
        WHERE p.author_id = $1 ORDER BY p.id""",
    "seus_palpites": """SELECT s.name AS servidor, p.question AS pergunta, p.options::json->>a.option AS palpite, a.fichas AS fichas, a.voltou AS voltou
        FROM palpite_apostas a JOIN palpites p ON p.id = a.palpite_id JOIN servers s ON s.id = p.server_id WHERE a.user_id = $1 ORDER BY p.id""",
    "fichas_de_brincadeira": "SELECT s.name AS servidor, f.fichas AS fichas FROM palpitao_fichas f JOIN servers s ON s.id = f.server_id WHERE f.user_id = $1 ORDER BY s.name",
    "mensagens_agendadas": "SELECT content AS texto, send_at AS para FROM scheduled_messages WHERE author_id = $1 ORDER BY send_at",
    "recados_de_voz": "SELECT file_id AS audio, seconds AS segundos, created_at AS em FROM recados WHERE author_id = $1 ORDER BY id",
    "sons_que_voce_subiu": """SELECT s.name AS servidor, x.name AS nome, x.file_id AS audio FROM sounds x JOIN servers s ON s.id = x.server_id
        WHERE x.uploader_id = $1 ORDER BY x.id""",
    "servidores_que_voce_ajudou_a_fundar": "SELECT s.name AS servidor, f.at AS em FROM server_founders f JOIN servers s ON s.id = f.server_id WHERE f.user_id = $1 ORDER BY f.at",
    "presenca_em_eventos": "SELECT title AS evento, night AS em, seconds AS segundos FROM event_attendance WHERE user_id = $1 ORDER BY night",
    "respostas_a_eventos": """SELECT e.title AS evento, r.status AS resposta FROM event_rsvps r JOIN server_events e ON e.id = r.event_id
        WHERE r.user_id = $1 ORDER BY e.starts_at""",
    "uso_por_mes": """SELECT s.name AS servidor, m.month AS mes, m.call_seconds AS segundos_em_call, m.share_seconds AS segundos_transmitindo,
               m.watch_seconds AS segundos_assistindo, m.games_won AS partidas_ganhas
        FROM stats_monthly m JOIN servers s ON s.id = m.server_id WHERE m.user_id = $1 ORDER BY m.month, s.name""",
    "transmissao_por_dia": """SELECT day AS dia, sum(seconds)::bigint AS segundos, sum(bytes_up)::bigint AS bytes_enviados
        FROM share_usage WHERE user_id = $1 GROUP BY day ORDER BY day""",
    "contadores_de_conquistas": "SELECT key AS nome, n AS total FROM user_counters WHERE user_id = $1 ORDER BY key",
    "conquistas_secretas": "SELECT code AS nome, unlocked_at AS em FROM user_secrets WHERE user_id = $1 ORDER BY unlocked_at",
    "publicado_na_loja": "SELECT kind AS tipo, name AS nome, description AS descricao, created_at AS em FROM store_items WHERE user_id = $1 ORDER BY id",
    "cartas_que_voce_criou": "SELECT kind AS tipo, text AS texto, created_at AS em FROM deck_cards WHERE author_id = $1 ORDER BY id",
    "fantasy": """SELECT s.name AS servidor, f.comp AS campeonato, f.season AS temporada, f.name AS time, f.formation AS formacao, f.cash AS dinheiro,
               ARRAY(SELECT pl.name FROM fantasy_picks p JOIN fantasy_players pl ON pl.id = p.player_id
                     WHERE (p.server_id, p.user_id, p.comp, p.season) = (f.server_id, f.user_id, f.comp, f.season) ORDER BY pl.name) AS jogadores
        FROM fantasy_squads f JOIN servers s ON s.id = f.server_id WHERE f.user_id = $1 ORDER BY f.season, f.comp""",
    "aniversario_aparece_em": "SELECT s.name AS servidor FROM birthday_share b JOIN servers s ON s.id = b.server_id WHERE b.user_id = $1 ORDER BY s.name",
    "avisos_com_app_fechado": """SELECT created_at AS desde, calls AS calls, messages AS mensagens, mentions AS mencoes, friends AS amigo_jogando,
               hide_text AS esconder_texto FROM push_subscriptions WHERE user_id = $1 ORDER BY created_at""",
    "pedidos_de_entrada": """SELECT s.name AS servidor, j.message AS recado, j.created_at AS em FROM join_requests j JOIN servers s ON s.id = j.server_id
        WHERE j.user_id = $1 ORDER BY j.created_at""",
    "convites_que_voce_criou": """SELECT s.name AS servidor, i.code AS codigo, i.uses AS usos, i.created_at AS em FROM invites i JOIN servers s ON s.id = i.server_id
        WHERE i.creator_id = $1 ORDER BY i.created_at""",
    "banido_de": "SELECT s.name AS servidor, b.created_at AS em FROM server_bans b JOIN servers s ON s.id = b.server_id WHERE b.user_id = $1 ORDER BY b.created_at",
    "suas_acoes_de_moderacao": """SELECT s.name AS servidor, a.action AS acao, a.created_at AS em FROM audit_log a JOIN servers s ON s.id = a.server_id
        WHERE a.actor_id = $1 ORDER BY a.id""",
}
# podem ser muitas: as mais novas, até o limite
CAPPED: dict[str, str] = {
    "reacoes": "SELECT message_id AS mensagem, emoji FROM reactions WHERE user_id = $1 ORDER BY message_id DESC LIMIT $2",
    "musicas_que_voce_tocou": "SELECT title AS musica, author AS de, played_at AS em FROM music_log WHERE played_by = $1 AND NOT from_radio ORDER BY id DESC LIMIT $2",
}
FILES = {"foto", "banner", "audio"}
IDS = {"mensagem"}


def _value(key: str, v: Any) -> Any:
    if key in FILES:
        return file_url(v)
    if key in IDS:
        return sid(v)
    if isinstance(v, (datetime, date)):
        return v.isoformat()
    return v


def _json(v: Any) -> Any:
    return json.loads(v) if isinstance(v, str) else v


def _row(r: Any) -> dict:
    out = {k: _value(k, v) for k, v in dict(r).items()}
    if "enfeites" in out:
        out["enfeites"] = _json(out["enfeites"])
    return out


async def extras(db: Any, user_id: int, limit: int) -> dict[str, Any]:
    u = await db.fetchrow(
        """SELECT steam_id, birthday, name_color, theme, theme_style, theme_song, theme_song_title, badges, secret_badge, flair, showcase, banner_fx, server_tag,
                  share_playing, share_games, count_songs, privacy_version, privacy_at, laugh_ok,
                  (SELECT linked_at FROM spotify_links WHERE user_id = users.id) AS spotify
           FROM users WHERE id = $1""",
        user_id,
    )
    use = await db.fetchrow("SELECT call_seconds, share_seconds, watch_seconds FROM user_stats WHERE user_id = $1", user_id)
    out: dict[str, Any] = {
        "mais_do_perfil": {
            "aniversario": u["birthday"], "steam_id": u["steam_id"], "spotify_ligado_em": _value("", u["spotify"]),
            "cor_do_nome": u["name_color"], "cores_do_perfil": list(u["theme"]), "estilo_do_perfil": u["theme_style"],
            "musica_do_perfil": u["theme_song"], "titulo_da_musica": u["theme_song_title"],
            "insignias": list(u["badges"]), "selo_secreto": u["secret_badge"], "enfeites": _json(u["flair"]),
            "conquistas_no_perfil": _json(u["showcase"] or None), "efeito_do_banner": _json(u["banner_fx"] or None), "tag_de_servidor": _json(u["server_tag"]),
            "avisar_amigos_quando_jogar": u["share_playing"], "guardar_jogos_em_comum": u["share_games"], "contar_musicas_ouvidas": u["count_songs"],
            "aceitou_a_privacidade_em": _value("", u["privacy_at"]), "versao_da_privacidade_aceita": u["privacy_version"], "deixa_clipe_de_risada": u["laugh_ok"],
        },
        "uso_total": {
            "segundos_em_call": use["call_seconds"] if use else 0,
            "segundos_transmitindo": use["share_seconds"] if use else 0,
            "segundos_assistindo": use["watch_seconds"] if use else 0,
        },
    }
    for key, query in LISTS.items():
        out[key] = [_row(r) for r in await db.fetch(query, user_id)]
    for key, query in CAPPED.items():
        out[key] = [_row(r) for r in await db.fetch(query, user_id, limit)]
    return out
