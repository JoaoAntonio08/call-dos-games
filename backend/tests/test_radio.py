"""Rádio da call: quando a fila acaba, entra música na mesma vibe (artista único → artista; vários → gênero)."""

from __future__ import annotations

from types import SimpleNamespace

import pytest

from app.routes import radio

REAL_SEARCH = radio._search  # o fixture troca por um falso; os testes da cota usam o de verdade

CALL = 77


@pytest.fixture(autouse=True)
def clean(monkeypatch):
    for d in (radio.history, radio.picked):
        d.clear()
    radio.off.clear()
    radio._busy.clear()
    monkeypatch.setattr(radio.settings, "youtube_key", "chave-de-teste")
    monkeypatch.setattr(radio.random, "choice", lambda xs: xs[0])  # previsível
    searches: list[str] = []

    async def search(q, n=15, lang=""):
        searches.append(q)
        return SEARCH.get(q, [])

    monkeypatch.setattr(radio, "_search", search)
    return searches


SEARCH: dict[str, list[tuple[str, str, str]]] = {}


def play(*songs):
    for vid, title, author in songs:
        radio.remember(CALL, vid, title, author)


def test_names_are_cleaned():
    assert radio.artist_of("Matuê - Topic") == "Matuê"
    assert radio.artist_of("AnittaVEVO") == "Anitta"
    assert radio.artist_of("Charlie Brown Jr. Oficial") == "Charlie Brown Jr."
    assert radio.same_song_key("Matuê - Quer Voar (Official Music Video)") == radio.same_song_key("Matuê - Quer Voar [Lyric Video]")
    assert radio.same_song_key("Song ft. Fulano") == radio.same_song_key("Song")
    assert radio.same_song_key("Matuê - Quer Voar") == radio.same_song_key("Quer Voar")
    seen = {radio.same_song_key("Veigh - Novo Balanço")}
    assert radio.choose([("x0000000001", "VEIGH - Novo Balanço (Clipe Oficial) I Ecoando Amazon Music", "VEIGH")], set(), seen, "artista", set()) is None
    assert radio.genre_of("https://en.wikipedia.org/wiki/Hip_hop_music") == "Hip hop music"
    # o canal pode ser a gravadora: o título manda
    assert radio.artist_from("Matuê - Máquina do Tempo", "30PRAUM") == "Matuê"
    assert radio.artist_from("Matuê, Teto & WIU - VAMPiro", "30PRAUM") == "Matuê"
    assert radio.artist_from("VEIGH - Novo Balanço (Clipe Oficial)", "VEIGH") == "VEIGH"
    assert radio.artist_from("Máquina do Tempo", "Matuê - Topic") == "Matuê"
    assert radio._NOT_A_SONG.search("Levitating / Adore You (Mashup!)") and radio._NOT_A_SONG.search("blinding lights (sped up+reverb)")
    assert radio.genre_of("https://en.wikipedia.org/wiki/Music") == ""


@pytest.mark.asyncio
async def test_one_artist_searches_by_artist():
    play(("aaaaaaaaaa1", "Quer Voar", "Matuê - Topic"))
    assert await radio.plan(CALL) == ("Matuê", "artista")
    play(("aaaaaaaaaa2", "Kenny G", "Matuê"))
    assert await radio.plan(CALL) == ("Matuê", "artista"), "o mesmo artista com canal diferente continua sendo um só"


@pytest.mark.asyncio
async def test_many_artists_search_by_most_common_genre(monkeypatch):
    play(("v1xxxxxxxxx", "A", "Matuê"), ("v2xxxxxxxxx", "B", "Teto"), ("v3xxxxxxxxx", "C", "Anitta"))

    async def meta(ids):
        return {
            "v1xxxxxxxxx": ["Hip hop music", "Music of Latin America"],
            "v2xxxxxxxxx": ["Hip hop music"],
            "v3xxxxxxxxx": ["Pop music"],
        }

    monkeypatch.setattr(radio, "_videos_meta", meta)
    assert await radio.plan(CALL) == ("rap Matuê Teto Anitta", "estilo"), "gênero + quem tocou (títulos sem cara de português)"
    radio.history.clear()
    play(("v1xxxxxxxxx", "Quer Voar", "Matuê"), ("v2xxxxxxxxx", "Dia Azul", "Teto"), ("v3xxxxxxxxx", "Você Não Sabe", "Anitta"))
    assert await radio.plan(CALL) == ("rap nacional Matuê Teto Anitta", "estilo"), "a turma ouvindo em português: rap nacional"


@pytest.mark.asyncio
async def test_many_artists_without_genre_fall_back_to_last_artist(monkeypatch):
    play(("v1xxxxxxxxx", "A", "Matuê"), ("v2xxxxxxxxx", "B", "Teto"))

    async def meta(ids):
        return {}

    monkeypatch.setattr(radio, "_videos_meta", meta)
    assert await radio.plan(CALL) == ("Teto", "artista")


def test_choose_never_repeats_and_varies_artist_on_style():
    results = [
        ("old00000001", "Quer Voar (Official Video)", "Matuê"),  # já tocou (outro upload)
        ("queued00001", "Na fila", "Teto"),  # já está na fila
        ("same0000001", "Outra do Matuê", "Matuê"),
        ("new00000001", "Música nova", "Veigh"),
    ]
    seen_ids = {"queued00001"}
    seen_titles = {radio.same_song_key("Quer Voar [Lyrics]"), radio.same_song_key("Na fila")}
    assert radio.choose(results, seen_ids, seen_titles, "artista", {"matuê"})[0] == "same0000001"
    assert radio.choose(results, seen_ids, seen_titles, "estilo", {"matuê"})[0] == "new00000001", "por estilo prefere outro artista"
    assert radio.choose(results[:2], seen_ids, seen_titles, "estilo", set()) is None


class FakeDB:
    def __init__(self, queue=None):
        self.queue = list(queue or [])
        self.inserted: list[tuple] = []

    async def fetchval(self, q, *a):
        return len(self.queue)

    async def fetch(self, q, *a):
        if q.startswith("DELETE"):
            gone = [r for r in self.queue if r.get("added_by") is None]
            self.queue = [r for r in self.queue if r.get("added_by") is not None]
            return gone
        return [{"video_id": r["video_id"], "title": r["title"]} for r in self.queue]

    async def execute(self, q, *a):
        self.inserted.append(a)
        self.queue.append({"video_id": a[2], "title": a[3], "added_by": None})


@pytest.fixture
def world(monkeypatch):
    db = FakeDB()
    sent: list = []
    monkeypatch.setattr(radio, "pool", lambda: db)
    monkeypatch.setattr(radio.hub, "voice", {CALL: {1: {}, 2: {}}})
    monkeypatch.setattr(radio.hub, "music", {CALL: {"video_id": "aaaaaaaaaa1"}})

    async def send(users, event, data):
        sent.append((event, data))

    async def announce(cid):
        return []

    monkeypatch.setattr(radio.hub, "send", send)
    import app.routes.extras as extras

    monkeypatch.setattr(extras, "announce_queue", announce)
    return SimpleNamespace(db=db, sent=sent)


@pytest.mark.asyncio
async def test_empty_queue_gets_a_song_in_the_same_vibe(world, clean):
    SEARCH["Matuê"] = [("aaaaaaaaaa1", "Quer Voar", "Matuê"), ("bbbbbbbbbb1", "Máquina do Tempo", "Matuê")]
    play(("aaaaaaaaaa1", "Quer Voar", "Matuê"))
    await radio.fill_if_empty(CALL)
    assert clean == ["Matuê"]
    assert world.db.inserted and world.db.inserted[0][2] == "bbbbbbbbbb1", "não repete a que acabou de tocar"
    assert radio.picked[CALL] == "bbbbbbbbbb1"
    assert world.sent[-1][0] == "music_added" and world.sent[-1][1]["radio"] is True


@pytest.mark.asyncio
async def test_does_nothing_when_queue_has_songs_off_or_call_empty(world, clean, monkeypatch):
    play(("aaaaaaaaaa1", "Quer Voar", "Matuê"))
    world.db.queue = [{"video_id": "zzzzzzzzzz1", "title": "Pedido", "added_by": 5}]
    await radio.fill_if_empty(CALL)
    radio.off.add(CALL)
    world.db.queue = []
    await radio.fill_if_empty(CALL)
    radio.off.clear()
    monkeypatch.setattr(radio.hub, "voice", {})
    await radio.fill_if_empty(CALL)
    monkeypatch.setattr(radio.settings, "youtube_key", "")
    monkeypatch.setattr(radio.hub, "voice", {CALL: {1: {}}})
    await radio.fill_if_empty(CALL)
    assert clean == [] and world.db.inserted == [], "nem pesquisa: fila com música, rádio desligado, call vazia ou sem chave"


@pytest.mark.asyncio
async def test_radio_command_toggles_and_clears_radio_songs(world):
    world.db.queue = [{"video_id": "r1xxxxxxxxx", "title": "do rádio", "added_by": None}, {"video_id": "p1xxxxxxxxx", "title": "pedido", "added_by": 5}]
    text = await radio.radio_command("", CALL)
    assert "desligado" in text and CALL in radio.off
    assert [r["video_id"] for r in world.db.queue] == ["p1xxxxxxxxx"], "tira só o que o rádio pôs"
    text = await radio.radio_command("", CALL)
    assert "ligado" in text and CALL not in radio.off
    assert "desligado" in await radio.radio_command("desligar", CALL)
    assert "desligado" in await radio.radio_command("desligar", CALL), "desligar duas vezes continua desligado"
    assert "ligado" in await radio.radio_command("ligar", CALL)


def test_videos_about_music_are_not_songs():
    for t in ["OS MELHORES RIFFS DE PEARL JAM", "Pearl Jam Alive - guitar lesson", "REAGINDO a Pearl Jam pela primeira vez", "Pearl Jam: a história (documentário)"]:
        assert radio._NOT_A_SONG.search(t), t
    # nome de música de verdade não pode cair no filtro
    for t in ["Frank Ocean - Solo", "Foo Fighters - Best Of You", "One Direction - Story of My Life", "Nossa História"]:
        assert not radio._NOT_A_SONG.search(t), t


def test_official_uploads_win_over_third_party():
    assert radio.music_score("Alive", "Pearl Jam - Topic") == 3
    assert radio.music_score("Pearl Jam - Alive (Official Video)", "PearlJamVEVO") == 3
    assert radio.music_score("Pearl Jam - Black", "Pearl Jam") == 2
    assert radio.music_score("Pearl Jam Black tocando no barzinho kkkk", "Zé da Resenha") == 0
    results = [
        ("random00001", "Pearl Jam Black tocando no barzinho kkkk", "Zé da Resenha"),
        ("topic000001", "Even Flow", "Pearl Jam - Topic"),
    ]
    for _ in range(20):
        assert radio.choose(results, set(), set(), "artista", {"pearl jam"})[0] == "topic000001"
    # sem nada oficial, ainda toca alguma coisa
    assert radio.choose(results[:1], set(), set(), "artista", {"pearl jam"})[0] == "random00001"


def test_mixes_and_durations():
    assert radio._NOT_A_SONG.search("HIP-HOP ANOS 2000 RELÍQUIAS, SÓ AS BRABAS!")
    assert radio._NOT_A_SONG.search("Lit Hip Hop Mix 2026")
    assert not radio._NOT_A_SONG.search("Matuê - Máquina do Tempo")
    assert radio._seconds("PT3M41S") == 221 and radio._seconds("PT1H2M") == 3720 and radio._seconds("P1DT1S") == 86401


def test_reset_when_call_empties():
    play(("aaaaaaaaaa1", "Quer Voar", "Matuê"))
    radio.off.add(CALL)
    radio.picked[CALL] = "x"
    radio.reset(CALL)
    assert CALL not in radio.history and CALL not in radio.off and CALL not in radio.picked


@pytest.mark.asyncio
async def test_song_ending_asks_the_radio_again(monkeypatch):
    """A escolha do começo falhou (ou tiraram a próxima da fila): quando a música para, o rádio tenta de novo."""
    from app.routes import musica

    asked: list[int] = []
    monkeypatch.setattr(musica.radio, "schedule_fill", lambda cid: asked.append(cid))
    monkeypatch.setattr(musica.hub, "user_voice", {5: CALL})
    monkeypatch.setattr(musica.hub, "music", {CALL: {"video_id": "aaaaaaaaaa1", "playing": True, "owner_id": "5"}})

    async def set_music(cid, m):
        musica.hub.music[cid] = m

    monkeypatch.setattr(musica.hub, "set_music", set_music)
    monkeypatch.setitem(musica._titles, "aaaaaaaaaa1", ("Quer Voar", "Matuê"))

    async def fetch_user(uid):
        return {"display_name": "Ana"}

    monkeypatch.setattr(musica, "fetch_user", fetch_user)
    me = SimpleNamespace(id=5)
    body = musica.NowPlayingIn(channel_id=str(CALL), video_id="aaaaaaaaaa1", playing=False)
    await musica.now_playing(body, me)
    assert asked == [CALL], "parou no fim: rádio tenta escolher a próxima"
    body = musica.NowPlayingIn(channel_id=str(CALL), video_id="aaaaaaaaaa1", playing=True)
    await musica.now_playing(body, me)
    assert asked == [CALL], "voltar a tocar a mesma não pesquisa de novo"


class FakeYouTube:
    """Faz o papel do httpx.AsyncClient: conta as buscas e responde 200 ou 403 de cota."""

    calls = 0
    quota = False

    def __init__(self, *a, **k):
        pass

    async def __aenter__(self):
        return self

    async def __aexit__(self, *a):
        return False

    async def get(self, url, params=None):
        if "/search" in url:
            FakeYouTube.calls += 1
            if FakeYouTube.quota:
                return SimpleNamespace(status_code=403, text='{"error":{"errors":[{"reason":"quotaExceeded"}]}}', json=lambda: {})
            items = [{"id": {"videoId": "bbbbbbbbbb1"}, "snippet": {"title": "Música boa", "channelTitle": "Artista"}}]
            return SimpleNamespace(status_code=200, text="", json=lambda: {"items": items})
        return SimpleNamespace(status_code=200, text="", json=lambda: {"items": [{"id": "bbbbbbbbbb1", "contentDetails": {"duration": "PT3M"}}]})


@pytest.fixture
def youtube(monkeypatch):
    FakeYouTube.calls, FakeYouTube.quota = 0, False
    radio._searches.clear()
    monkeypatch.setattr(radio, "quota_out_until", 0.0)
    monkeypatch.setattr(radio.httpx, "AsyncClient", FakeYouTube)
    return FakeYouTube


@pytest.mark.asyncio
async def test_same_search_is_reused_instead_of_spending_quota(youtube):
    first = await REAL_SEARCH("Artista")
    again = await REAL_SEARCH("artista")
    assert first == again == [("bbbbbbbbbb1", "Música boa", "Artista")]
    assert youtube.calls == 1


@pytest.mark.asyncio
async def test_quota_exceeded_stops_searching_until_it_resets(youtube):
    youtube.quota = True
    assert await REAL_SEARCH("Outro") == []
    assert radio.quota_out()
    youtube.quota = False
    assert await REAL_SEARCH("Mais outro") == []  # nem tenta: a cota só volta no dia seguinte
    assert youtube.calls == 1
