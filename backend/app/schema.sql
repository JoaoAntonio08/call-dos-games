-- Call dos Games: esquema do banco. Idempotente: roda inteiro a cada inicialização.

CREATE TABLE IF NOT EXISTS files (
    id          BIGINT PRIMARY KEY,
    owner_id    BIGINT,
    kind        TEXT NOT NULL,              -- avatar | banner | icon | attachment | sound | emoji
    mime        TEXT NOT NULL,
    size        INTEGER NOT NULL,
    name        TEXT NOT NULL DEFAULT '',
    width       INTEGER,
    height      INTEGER,
    animated    BOOLEAN NOT NULL DEFAULT FALSE,
    path        TEXT NOT NULL,
    still_path  TEXT,                       -- primeiro quadro, para imagens animadas
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE files ADD COLUMN IF NOT EXISTS stored_size BIGINT;
UPDATE files SET stored_size = size WHERE stored_size IS NULL;
ALTER TABLE files ALTER COLUMN stored_size SET NOT NULL;
-- clipe da call que subiu e ainda não foi publicado: só sai com o passe (app/clipes.py)
ALTER TABLE files ADD COLUMN IF NOT EXISTS clip BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS files_clip_pending ON files (created_at) WHERE clip;
-- arquivos apagados que ainda estão no disco: contam na cota até saírem de verdade (app/descarte.py)
CREATE TABLE IF NOT EXISTS file_removals (
    id          BIGINT PRIMARY KEY,
    owner_id    BIGINT,
    path        TEXT NOT NULL,
    still_path  TEXT,
    stored_size BIGINT NOT NULL,
    tries       INT NOT NULL DEFAULT 0,
    retry_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS users (
    id             BIGINT PRIMARY KEY,
    username       TEXT NOT NULL,
    display_name   TEXT NOT NULL,
    email          TEXT,
    password_hash  TEXT,
    google_sub     TEXT,
    avatar_id      BIGINT REFERENCES files(id) ON DELETE SET NULL,
    banner_id      BIGINT REFERENCES files(id) ON DELETE SET NULL,
    join_sound_id  BIGINT REFERENCES files(id) ON DELETE SET NULL,
    bio            TEXT NOT NULL DEFAULT '',
    accent         TEXT NOT NULL DEFAULT '#5865f2',
    status         TEXT NOT NULL DEFAULT 'online',   -- online | idle | dnd | invisible
    custom_status  TEXT NOT NULL DEFAULT '',
    pronouns       TEXT NOT NULL DEFAULT '',
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS users_username_key ON users (lower(username));
CREATE UNIQUE INDEX IF NOT EXISTS users_email_key ON users (lower(email)) WHERE email IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS users_google_key ON users (google_sub) WHERE google_sub IS NOT NULL;

CREATE TABLE IF NOT EXISTS sessions (
    id          BIGINT PRIMARY KEY,
    user_id     BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    user_agent  TEXT NOT NULL DEFAULT '',
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_seen   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS password_resets (
    token_hash  TEXT PRIMARY KEY,
    user_id     BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at  TIMESTAMPTZ NOT NULL,
    used        BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS servers (
    id           BIGINT PRIMARY KEY,
    name         TEXT NOT NULL,
    description  TEXT NOT NULL DEFAULT '',
    owner_id     BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    icon_id      BIGINT REFERENCES files(id) ON DELETE SET NULL,
    banner_id    BIGINT REFERENCES files(id) ON DELETE SET NULL,
    accent       TEXT NOT NULL DEFAULT '#5865f2',
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS members (
    server_id  BIGINT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
    user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role       TEXT NOT NULL DEFAULT 'member',   -- owner | admin | member
    nickname   TEXT NOT NULL DEFAULT '',
    joined_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (server_id, user_id)
);
CREATE INDEX IF NOT EXISTS members_user_idx ON members (user_id);

CREATE TABLE IF NOT EXISTS channels (
    id          BIGINT PRIMARY KEY,
    server_id   BIGINT REFERENCES servers(id) ON DELETE CASCADE,   -- NULL = conversa direta
    type        TEXT NOT NULL,                                     -- text | voice | dm
    name        TEXT NOT NULL DEFAULT '',
    topic       TEXT NOT NULL DEFAULT '',
    position    INTEGER NOT NULL DEFAULT 0,
    last_message_id BIGINT,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS channels_server_idx ON channels (server_id);

CREATE TABLE IF NOT EXISTS dm_participants (
    channel_id  BIGINT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
    user_id     BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    PRIMARY KEY (channel_id, user_id)
);
CREATE INDEX IF NOT EXISTS dm_user_idx ON dm_participants (user_id);

CREATE TABLE IF NOT EXISTS messages (
    id           BIGINT PRIMARY KEY,
    channel_id   BIGINT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
    author_id    BIGINT REFERENCES users(id) ON DELETE SET NULL,
    content      TEXT NOT NULL DEFAULT '',
    reply_to     BIGINT,
    attachments  JSONB NOT NULL DEFAULT '[]',
    kind         TEXT NOT NULL DEFAULT 'default',   -- default | join | system | hall
    edited_at    TIMESTAMPTZ,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS messages_channel_idx ON messages (channel_id, id DESC);

CREATE TABLE IF NOT EXISTS reactions (
    message_id  BIGINT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
    user_id     BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    emoji       TEXT NOT NULL,
    PRIMARY KEY (message_id, user_id, emoji)
);

CREATE TABLE IF NOT EXISTS read_states (
    user_id       BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    channel_id    BIGINT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
    last_read_id  BIGINT NOT NULL DEFAULT 0,
    PRIMARY KEY (user_id, channel_id)
);

CREATE TABLE IF NOT EXISTS invites (
    code        TEXT PRIMARY KEY,
    server_id   BIGINT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
    creator_id  BIGINT REFERENCES users(id) ON DELETE SET NULL,
    uses        INTEGER NOT NULL DEFAULT 0,
    max_uses    INTEGER,
    expires_at  TIMESTAMPTZ,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS friendships (
    requester_id  BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    addressee_id  BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    status        TEXT NOT NULL DEFAULT 'pending',   -- pending | accepted
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (requester_id, addressee_id)
);
CREATE INDEX IF NOT EXISTS friendships_addressee_idx ON friendships (addressee_id);

CREATE TABLE IF NOT EXISTS sounds (
    id           BIGINT PRIMARY KEY,
    server_id    BIGINT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
    uploader_id  BIGINT REFERENCES users(id) ON DELETE SET NULL,
    name         TEXT NOT NULL,
    emoji        TEXT NOT NULL DEFAULT '',
    file_id      BIGINT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
    volume       REAL NOT NULL DEFAULT 1,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sounds_server_idx ON sounds (server_id);

CREATE TABLE IF NOT EXISTS emojis (
    id          BIGINT PRIMARY KEY,
    server_id   BIGINT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
    name        TEXT NOT NULL,
    file_id     BIGINT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS emojis_name_key ON emojis (server_id, lower(name));

-- paleta nova (2026-11): cor padrão de quem nunca escolheu uma
ALTER TABLE users ALTER COLUMN accent SET DEFAULT '#5865f2';
ALTER TABLE servers ALTER COLUMN accent SET DEFAULT '#5865f2';
UPDATE users SET accent = '#5865f2' WHERE accent = '#d9663a';
UPDATE servers SET accent = '#5865f2' WHERE accent = '#d9663a';

-- Hall da Fama: mensagem que juntou reação de N pessoas diferentes
ALTER TABLE servers ADD COLUMN IF NOT EXISTS hall_threshold INT NOT NULL DEFAULT 3;
CREATE TABLE IF NOT EXISTS hall_entries (
    message_id  BIGINT PRIMARY KEY REFERENCES messages(id) ON DELETE CASCADE,
    server_id   BIGINT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
    added_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS hall_entries_server ON hall_entries (server_id, added_at DESC);

-- fila de vídeos de cada canal de voz (ou conversa)
CREATE TABLE IF NOT EXISTS queue_items (
    id          BIGINT PRIMARY KEY,
    channel_id  BIGINT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
    video_id    TEXT NOT NULL,
    start_at    INT NOT NULL DEFAULT 0,
    title       TEXT NOT NULL DEFAULT '',
    author      TEXT NOT NULL DEFAULT '',
    added_by    BIGINT REFERENCES users(id) ON DELETE SET NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS queue_items_channel ON queue_items (channel_id);
CREATE TABLE IF NOT EXISTS queue_votes (
    item_id  BIGINT NOT NULL REFERENCES queue_items(id) ON DELETE CASCADE,
    user_id  BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    PRIMARY KEY (item_id, user_id)
);

-- "onde paramos": o que a turma está assistindo e em que episódio parou
CREATE TABLE IF NOT EXISTS shows (
    id          BIGINT PRIMARY KEY,
    server_id   BIGINT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
    title       TEXT NOT NULL,
    kind        TEXT NOT NULL DEFAULT 'anime',     -- anime | serie | filme | jogo | outro
    status      TEXT NOT NULL DEFAULT 'watching',  -- watching | paused | planned | done
    season      INT,
    episode     INT NOT NULL DEFAULT 0,
    total       INT,
    note        TEXT NOT NULL DEFAULT '',
    created_by  BIGINT REFERENCES users(id) ON DELETE SET NULL,
    updated_by  BIGINT REFERENCES users(id) ON DELETE SET NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS shows_server ON shows (server_id, updated_at DESC);

-- personalização (2026-11): tema do perfil, cor do nome, insígnias, boas-vindas do servidor
ALTER TABLE users ADD COLUMN IF NOT EXISTS name_color TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS theme TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE users ADD COLUMN IF NOT EXISTS badges TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE servers ADD COLUMN IF NOT EXISTS welcome_lines TEXT[] NOT NULL DEFAULT '{}';

-- moderação de voz (2026-11): admin muta/ensurdece para todos e ajusta o volume de alguém para todos
CREATE TABLE IF NOT EXISTS voice_mods (
    server_id  BIGINT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
    user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    mute       BOOLEAN NOT NULL DEFAULT false,
    deaf       BOOLEAN NOT NULL DEFAULT false,
    gain       REAL NOT NULL DEFAULT 1,
    PRIMARY KEY (server_id, user_id)
);

-- figurinhas próprias (coleção de cada pessoa)
CREATE TABLE IF NOT EXISTS stickers (
    id          BIGINT PRIMARY KEY,
    user_id     BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name        TEXT NOT NULL DEFAULT '',
    file_id     BIGINT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS stickers_user_file ON stickers (user_id, file_id);
-- organizar a coleção: favoritas e pastas
ALTER TABLE stickers ADD COLUMN IF NOT EXISTS favorite BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE stickers ADD COLUMN IF NOT EXISTS folder TEXT NOT NULL DEFAULT '';
-- figurinha com som (como as do WhatsApp): um áudio curto que toca ao clicar
ALTER TABLE stickers ADD COLUMN IF NOT EXISTS sound_file_id BIGINT REFERENCES files(id) ON DELETE SET NULL;

-- emojis próprios: a coleção de cada pessoa, que vale em qualquer servidor e na DM
CREATE TABLE IF NOT EXISTS user_emojis (
    id          BIGINT PRIMARY KEY,
    user_id     BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name        TEXT NOT NULL,
    file_id     BIGINT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS user_emojis_name_key ON user_emojis (user_id, lower(name));

-- Steam: o que a pessoa está jogando
ALTER TABLE users ADD COLUMN IF NOT EXISTS steam_id TEXT NOT NULL DEFAULT '';

-- webhooks: bots e serviços de fora mandam mensagem num canal
CREATE TABLE IF NOT EXISTS webhooks (
    id          BIGINT PRIMARY KEY,
    channel_id  BIGINT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
    name        TEXT NOT NULL,
    token_hash  TEXT NOT NULL,
    created_by  BIGINT REFERENCES users(id) ON DELETE SET NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE messages ADD COLUMN IF NOT EXISTS webhook_id BIGINT;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS author_name TEXT NOT NULL DEFAULT '';
-- comandos com barra dos bots: a API chama o endereço do bot quando alguém usa um deles
ALTER TABLE webhooks ADD COLUMN IF NOT EXISTS command_url TEXT NOT NULL DEFAULT '';
ALTER TABLE webhooks ADD COLUMN IF NOT EXISTS commands TEXT[] NOT NULL DEFAULT '{}';
-- hype: de quanto em quanto tempo dá para chamar a turma (0 = desligado)
ALTER TABLE servers ADD COLUMN IF NOT EXISTS hype_cooldown INT NOT NULL DEFAULT 120;

-- ------------------------------------------------------------------ cargos e permissões
-- cargos próprios do servidor (além de dono/admin/membro); perms é a lista de coisas liberadas
CREATE TABLE IF NOT EXISTS roles (
    id         BIGINT PRIMARY KEY,
    server_id  BIGINT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
    name       TEXT NOT NULL,
    color      TEXT NOT NULL DEFAULT '',
    position   INT NOT NULL DEFAULT 0,
    perms      TEXT[] NOT NULL DEFAULT '{}',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS roles_server ON roles (server_id);
CREATE TABLE IF NOT EXISTS member_roles (
    server_id BIGINT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
    user_id   BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role_id   BIGINT NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
    PRIMARY KEY (user_id, role_id)
);
CREATE INDEX IF NOT EXISTS member_roles_server ON member_roles (server_id, user_id);
-- o que todo mundo do servidor pode, sem cargo nenhum
ALTER TABLE servers ADD COLUMN IF NOT EXISTS everyone_perms TEXT[] NOT NULL DEFAULT '{musica,comandos,hype}';
-- canal restrito: só esses cargos veem / escrevem (ou falam, no canal de voz). Vazio = todo mundo
ALTER TABLE channels ADD COLUMN IF NOT EXISTS view_roles BIGINT[] NOT NULL DEFAULT '{}';
ALTER TABLE channels ADD COLUMN IF NOT EXISTS send_roles BIGINT[] NOT NULL DEFAULT '{}';

-- ------------------------------------------------------------------ mensagens que só quem digitou vê (somem sozinhas)
ALTER TABLE messages ADD COLUMN IF NOT EXISTS visible_to BIGINT;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS messages_expires ON messages (expires_at) WHERE expires_at IS NOT NULL;

-- ------------------------------------------------------------------ bots montados sem código
CREATE TABLE IF NOT EXISTS server_bots (
    id         BIGINT PRIMARY KEY,
    server_id  BIGINT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
    name       TEXT NOT NULL,
    color      TEXT NOT NULL DEFAULT '#5865f2',
    modules    JSONB NOT NULL DEFAULT '{}',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS server_bots_server ON server_bots (server_id);

-- uso de transmissão (tela/câmera) por pessoa e dia; scope = id do servidor (0 = conversas diretas)
CREATE TABLE IF NOT EXISTS share_usage (
    scope     BIGINT NOT NULL,
    user_id   BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    day       DATE NOT NULL,
    seconds   INT NOT NULL DEFAULT 0,
    bytes_up  BIGINT NOT NULL DEFAULT 0,
    bytes_out BIGINT NOT NULL DEFAULT 0,
    PRIMARY KEY (scope, user_id, day)
);
CREATE INDEX IF NOT EXISTS share_usage_day ON share_usage (day);
-- quem está sem poder transmitir; scope = servidor (0 = a plataforma toda); until NULL = até liberar
CREATE TABLE IF NOT EXISTS share_blocks (
    scope      BIGINT NOT NULL,
    user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    until      TIMESTAMPTZ,
    reason     TEXT NOT NULL DEFAULT 'manual',
    by_id      BIGINT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (scope, user_id)
);
ALTER TABLE servers ADD COLUMN IF NOT EXISTS share_limit JSONB NOT NULL DEFAULT '{}';

-- jogos grátis da Steam que o bot de jogos já avisou em cada servidor
CREATE TABLE IF NOT EXISTS free_games_seen (
    server_id BIGINT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
    giveaway  TEXT NOT NULL,
    seen_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (server_id, giveaway)
);

-- limite de pessoas numa sala de voz (0 = sem limite)
ALTER TABLE channels ADD COLUMN IF NOT EXISTS user_limit INT NOT NULL DEFAULT 0;
-- modo lento: segundos entre uma mensagem e outra da mesma pessoa (0 = desligado)
ALTER TABLE channels ADD COLUMN IF NOT EXISTS slow_seconds INT NOT NULL DEFAULT 0;

-- ponte com o Discord: um canal de texto daqui espelhado com um canal do Discord
ALTER TABLE messages ADD COLUMN IF NOT EXISTS author_avatar TEXT NOT NULL DEFAULT '';
-- quem escreveu do lado de fora (id do Discord): separa as pessoas que chegam pela ponte
ALTER TABLE messages ADD COLUMN IF NOT EXISTS author_ext TEXT NOT NULL DEFAULT '';
CREATE TABLE IF NOT EXISTS discord_links (
    channel_id         BIGINT PRIMARY KEY REFERENCES channels(id) ON DELETE CASCADE,
    discord_channel_id TEXT NOT NULL UNIQUE,
    discord_guild_id   TEXT NOT NULL,
    discord_name       TEXT NOT NULL DEFAULT '',
    guild_name         TEXT NOT NULL DEFAULT '',
    webhook_id         TEXT NOT NULL,
    webhook_token      TEXT NOT NULL,
    created_by         BIGINT REFERENCES users(id) ON DELETE SET NULL,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Ponte de voz: um canal de voz daqui ligado a um canal de voz do Discord (o áudio passa pelo serviço ponte-voz)
CREATE TABLE IF NOT EXISTS discord_voice_links (
    channel_id         BIGINT PRIMARY KEY REFERENCES channels(id) ON DELETE CASCADE,
    discord_channel_id TEXT NOT NULL UNIQUE,
    discord_guild_id   TEXT NOT NULL,
    discord_name       TEXT NOT NULL DEFAULT '',
    guild_name         TEXT NOT NULL DEFAULT '',
    created_by         BIGINT REFERENCES users(id) ON DELETE SET NULL,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Noite da turma: evento marcado (ex.: sexta 21h), com lembrete, call pronta e presença registrada
CREATE TABLE IF NOT EXISTS server_events (
    id               BIGINT PRIMARY KEY,
    server_id        BIGINT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
    title            TEXT NOT NULL,
    description      TEXT NOT NULL DEFAULT '',
    starts_at        TIMESTAMPTZ NOT NULL,
    duration_min     INT NOT NULL DEFAULT 180,
    weekly           BOOLEAN NOT NULL DEFAULT false,
    voice_channel_id BIGINT REFERENCES channels(id) ON DELETE SET NULL,
    text_channel_id  BIGINT REFERENCES channels(id) ON DELETE SET NULL,
    activity         TEXT NOT NULL DEFAULT '',
    media_url        TEXT NOT NULL DEFAULT '',
    remind_min       INT NOT NULL DEFAULT 30,
    reminded_for     TIMESTAMPTZ,
    started_for      TIMESTAMPTZ,
    created_by       BIGINT REFERENCES users(id) ON DELETE SET NULL,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS server_events_server ON server_events (server_id, starts_at);
-- Noite da Mudança: uma por servidor. Se um teste antigo deixou duas, a mais nova vira noite comum (nada é apagado)
UPDATE server_events e SET activity = '' WHERE activity = 'mudanca'
    AND EXISTS (SELECT 1 FROM server_events o WHERE o.server_id = e.server_id AND o.activity = 'mudanca' AND o.id < e.id);
CREATE UNIQUE INDEX IF NOT EXISTS server_events_one_move ON server_events (server_id) WHERE activity = 'mudanca';
CREATE TABLE IF NOT EXISTS event_rsvps (
    event_id BIGINT NOT NULL REFERENCES server_events(id) ON DELETE CASCADE,
    user_id  BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    status   TEXT NOT NULL,
    PRIMARY KEY (event_id, user_id)
);
-- presença de cada noite (fica mesmo se o evento for apagado)
CREATE TABLE IF NOT EXISTS event_attendance (
    server_id BIGINT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
    night     TIMESTAMPTZ NOT NULL,
    user_id   BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    event_id  BIGINT NOT NULL,
    title     TEXT NOT NULL DEFAULT '',
    seconds   INT NOT NULL DEFAULT 0,
    PRIMARY KEY (server_id, night, user_id)
);

-- ponte com o Discord: cartões (embeds) das mensagens de lá, como o do starboard da Loritta
ALTER TABLE messages ADD COLUMN IF NOT EXISTS embeds JSONB NOT NULL DEFAULT '[]';

-- conquistas: horas contadas pelo servidor e o enfeite que cada pessoa escolheu mostrar
CREATE TABLE IF NOT EXISTS user_stats (
    user_id        BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    call_seconds   BIGINT NOT NULL DEFAULT 0,
    share_seconds  BIGINT NOT NULL DEFAULT 0,
    watch_seconds  BIGINT NOT NULL DEFAULT 0
);
ALTER TABLE users ADD COLUMN IF NOT EXISTS flair JSONB NOT NULL DEFAULT '{}';

-- minigames, recados e retrospectiva (2026-11)
CREATE TABLE IF NOT EXISTS user_secrets (
    user_id      BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    code         TEXT NOT NULL,
    unlocked_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, code)
);
CREATE TABLE IF NOT EXISTS user_counters (
    user_id  BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    key      TEXT NOT NULL,
    n        BIGINT NOT NULL DEFAULT 0,
    PRIMARY KEY (user_id, key)
);
CREATE TABLE IF NOT EXISTS stats_monthly (
    server_id      BIGINT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
    user_id        BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    month          TEXT NOT NULL,              -- AAAA-MM (horário de Brasília)
    call_seconds   BIGINT NOT NULL DEFAULT 0,
    share_seconds  BIGINT NOT NULL DEFAULT 0,
    watch_seconds  BIGINT NOT NULL DEFAULT 0,
    games_won      INT NOT NULL DEFAULT 0,
    PRIMARY KEY (server_id, user_id, month)
);
-- o que tocou no YouTube da call: jogo de música, "visto na call" e retrospectiva
CREATE TABLE IF NOT EXISTS music_log (
    id          BIGSERIAL PRIMARY KEY,
    server_id   BIGINT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
    channel_id  BIGINT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
    video_id    TEXT NOT NULL,
    title       TEXT NOT NULL DEFAULT '',
    author      TEXT NOT NULL DEFAULT '',
    played_by   BIGINT REFERENCES users(id) ON DELETE SET NULL,
    from_radio  BOOLEAN NOT NULL DEFAULT FALSE,
    played_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS music_log_server ON music_log (server_id, played_at DESC);
-- recado de voz deixado na call vazia (some sozinho em 7 dias)
CREATE TABLE IF NOT EXISTS recados (
    id          BIGINT PRIMARY KEY,
    channel_id  BIGINT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
    author_id   BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    file_id     BIGINT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
    seconds     INT NOT NULL DEFAULT 0,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS recados_channel ON recados (channel_id, created_at DESC);
CREATE INDEX IF NOT EXISTS recados_file ON recados (file_id);
CREATE TABLE IF NOT EXISTS recado_ouvidos (
    recado_id  BIGINT NOT NULL REFERENCES recados(id) ON DELETE CASCADE,
    user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    PRIMARY KEY (recado_id, user_id)
);

-- loja da comunidade: coleções de figurinhas e temas publicados para todo mundo
CREATE TABLE IF NOT EXISTS store_items (
    id          BIGINT PRIMARY KEY,
    user_id     BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind        TEXT NOT NULL,                       -- pack | theme
    name        TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    data        JSONB NOT NULL DEFAULT '{}'::jsonb,  -- tema: {style, tint}
    installs    INT NOT NULL DEFAULT 0,
    hidden      BOOLEAN NOT NULL DEFAULT false,      -- escondido por denúncias até o admin olhar
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS store_items_kind ON store_items (kind, installs DESC);
CREATE TABLE IF NOT EXISTS store_pack_stickers (
    item_id       BIGINT NOT NULL REFERENCES store_items(id) ON DELETE CASCADE,
    file_id       BIGINT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
    name          TEXT NOT NULL DEFAULT '',
    sound_file_id BIGINT REFERENCES files(id) ON DELETE SET NULL,
    position      INT NOT NULL DEFAULT 0,
    PRIMARY KEY (item_id, file_id)
);
CREATE INDEX IF NOT EXISTS store_pack_stickers_file ON store_pack_stickers (file_id);
CREATE INDEX IF NOT EXISTS store_pack_stickers_sound ON store_pack_stickers (sound_file_id);
CREATE TABLE IF NOT EXISTS store_installs (
    item_id  BIGINT NOT NULL REFERENCES store_items(id) ON DELETE CASCADE,
    user_id  BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    PRIMARY KEY (item_id, user_id)
);
CREATE TABLE IF NOT EXISTS store_reports (
    item_id    BIGINT NOT NULL REFERENCES store_items(id) ON DELETE CASCADE,
    user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    reason     TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (item_id, user_id)
);

-- Fantasy (futebol): tabela do football-data.org e jogadores da ESPN (os ids de time e jogador são os da ESPN)
CREATE TABLE IF NOT EXISTS fantasy_teams (
    id          BIGINT PRIMARY KEY,
    name        TEXT NOT NULL,
    short       TEXT NOT NULL DEFAULT '',
    abbr        TEXT NOT NULL DEFAULT '',
    color       TEXT NOT NULL DEFAULT '',
    alt_color   TEXT NOT NULL DEFAULT '',
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- time do football-data -> time da ESPN (casado pelo horário do jogo e pelo nome)
CREATE TABLE IF NOT EXISTS fantasy_team_map (
    fd_id    BIGINT PRIMARY KEY,
    team_id  BIGINT NOT NULL REFERENCES fantasy_teams(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS fantasy_comp_teams (
    comp     TEXT NOT NULL,
    season   INT NOT NULL,
    team_id  BIGINT NOT NULL REFERENCES fantasy_teams(id) ON DELETE CASCADE,
    PRIMARY KEY (comp, season, team_id)
);
CREATE TABLE IF NOT EXISTS fantasy_players (
    id          BIGINT PRIMARY KEY,
    name        TEXT NOT NULL,
    pos         TEXT NOT NULL DEFAULT 'MEI',          -- GOL ZAG LAT MEI ATA
    pos_seen    JSONB NOT NULL DEFAULT '{}'::jsonb,   -- posições em que já jogou: {"LAT": 3, "ZAG": 1}
    team_id     BIGINT REFERENCES fantasy_teams(id) ON DELETE SET NULL,
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS fantasy_players_team ON fantasy_players (team_id);
CREATE TABLE IF NOT EXISTS fantasy_matches (
    id          BIGINT PRIMARY KEY,                   -- id do jogo no football-data
    comp        TEXT NOT NULL,
    season      INT NOT NULL,
    round       INT,
    stage       TEXT NOT NULL DEFAULT '',
    kickoff     TIMESTAMPTZ NOT NULL,
    status      TEXT NOT NULL,
    home_fd     BIGINT NOT NULL,
    away_fd     BIGINT NOT NULL,
    home_name   TEXT NOT NULL DEFAULT '',
    away_name   TEXT NOT NULL DEFAULT '',
    home_goals  INT,
    away_goals  INT,
    espn_id     BIGINT,
    live_state  TEXT NOT NULL DEFAULT 'pre',          -- pre | in | post | postponed | canceled (da ESPN)
    live        JSONB NOT NULL DEFAULT '[]'::jsonb,   -- gols e cartões ao vivo (do placar do dia)
    stats_done  BOOLEAN NOT NULL DEFAULT false,       -- súmula final já lida
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS fantasy_matches_round ON fantasy_matches (comp, season, round);
CREATE INDEX IF NOT EXISTS fantasy_matches_kickoff ON fantasy_matches (kickoff);
CREATE TABLE IF NOT EXISTS fantasy_player_stats (
    match_id   BIGINT NOT NULL REFERENCES fantasy_matches(id) ON DELETE CASCADE,
    player_id  BIGINT NOT NULL REFERENCES fantasy_players(id) ON DELETE CASCADE,
    team_id    BIGINT NOT NULL,
    started    BOOLEAN NOT NULL DEFAULT false,
    played     BOOLEAN NOT NULL DEFAULT false,
    minutes    INT NOT NULL DEFAULT 0,
    pos        TEXT,
    stats      JSONB NOT NULL DEFAULT '{}'::jsonb,
    PRIMARY KEY (match_id, player_id)
);
CREATE INDEX IF NOT EXISTS fantasy_player_stats_player ON fantasy_player_stats (player_id);
-- chamadas feitas por dia (horário de Brasília) em cada fonte: o teto da ESPN mora aqui
CREATE TABLE IF NOT EXISTS fantasy_calls (
    day     DATE NOT NULL,
    source  TEXT NOT NULL,
    calls   INT NOT NULL DEFAULT 0,
    PRIMARY KEY (day, source)
);
-- quando cada coisa foi buscada pela última vez ("fd:BSA", "teams:bra.1", ...)
CREATE TABLE IF NOT EXISTS fantasy_sync (
    key  TEXT PRIMARY KEY,
    at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- campeonatos que cada servidor joga (só esses são buscados)
CREATE TABLE IF NOT EXISTS fantasy_server_comps (
    server_id  BIGINT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
    comp       TEXT NOT NULL,
    PRIMARY KEY (server_id, comp)
);

-- pontos de cada jogador (e técnico, id negativo do time) em cada jogo
ALTER TABLE fantasy_matches ADD COLUMN IF NOT EXISTS scored BOOLEAN NOT NULL DEFAULT false;
-- desarmes certos de cada time ({"time da ESPN": n}); viram pontos divididos por setor
ALTER TABLE fantasy_matches ADD COLUMN IF NOT EXISTS tackles JSONB NOT NULL DEFAULT '{}';
-- última súmula lida (inclusive ao vivo, para a parcial completa)
ALTER TABLE fantasy_matches ADD COLUMN IF NOT EXISTS sheet_at TIMESTAMPTZ;
CREATE TABLE IF NOT EXISTS fantasy_scores (
    match_id   BIGINT NOT NULL REFERENCES fantasy_matches(id) ON DELETE CASCADE,
    player_id  BIGINT NOT NULL REFERENCES fantasy_players(id) ON DELETE CASCADE,
    comp       TEXT NOT NULL,
    season     INT NOT NULL,
    round      INT,
    home       BOOLEAN NOT NULL DEFAULT false,
    points     REAL NOT NULL DEFAULT 0,
    scouts     JSONB NOT NULL DEFAULT '{}'::jsonb,
    minutes    INT NOT NULL DEFAULT 0,
    PRIMARY KEY (match_id, player_id)
);
CREATE INDEX IF NOT EXISTS fantasy_scores_player ON fantasy_scores (player_id, comp, season);
-- preço atual de cada um no campeonato
CREATE TABLE IF NOT EXISTS fantasy_prices (
    comp       TEXT NOT NULL,
    season     INT NOT NULL,
    player_id  BIGINT NOT NULL REFERENCES fantasy_players(id) ON DELETE CASCADE,
    price      REAL NOT NULL,
    variation  REAL NOT NULL DEFAULT 0,
    PRIMARY KEY (comp, season, player_id)
);
-- rodadas já fechadas (pontos contados e preços mudados)
CREATE TABLE IF NOT EXISTS fantasy_rounds (
    comp       TEXT NOT NULL,
    season     INT NOT NULL,
    round      INT NOT NULL,
    closed_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (comp, season, round)
);
CREATE TABLE IF NOT EXISTS fantasy_price_history (
    comp          TEXT NOT NULL,
    season        INT NOT NULL,
    round         INT NOT NULL,
    player_id     BIGINT NOT NULL REFERENCES fantasy_players(id) ON DELETE CASCADE,
    points        REAL NOT NULL,
    price_before  REAL NOT NULL,
    price_after   REAL NOT NULL,
    PRIMARY KEY (comp, season, round, player_id)
);

-- liga do Fantasy = o servidor: o dono escolhe o nome da moeda, o texto do prêmio e o peso do capitão
CREATE TABLE IF NOT EXISTS fantasy_leagues (
    server_id     BIGINT PRIMARY KEY REFERENCES servers(id) ON DELETE CASCADE,
    currency      TEXT NOT NULL DEFAULT 'moedas',
    prize         TEXT NOT NULL DEFAULT '',
    captain_mult  REAL NOT NULL DEFAULT 1.5
);
-- o time de cada pessoa, por servidor e campeonato (saldo em dinheiro do jogo; não vale nada fora do app)
CREATE TABLE IF NOT EXISTS fantasy_squads (
    server_id   BIGINT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
    user_id     BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    comp        TEXT NOT NULL,
    season      INT NOT NULL,
    name        TEXT NOT NULL DEFAULT '',
    cash        REAL NOT NULL DEFAULT 100,
    formation   TEXT NOT NULL DEFAULT '4-3-3',
    captain     BIGINT,
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (server_id, user_id, comp, season)
);
CREATE TABLE IF NOT EXISTS fantasy_picks (
    server_id  BIGINT NOT NULL,
    user_id    BIGINT NOT NULL,
    comp       TEXT NOT NULL,
    season     INT NOT NULL,
    player_id  BIGINT NOT NULL REFERENCES fantasy_players(id) ON DELETE CASCADE,
    role       TEXT NOT NULL,                        -- titular | reserva | tecnico
    PRIMARY KEY (server_id, user_id, comp, season, player_id),
    FOREIGN KEY (server_id, user_id, comp, season) REFERENCES fantasy_squads (server_id, user_id, comp, season) ON DELETE CASCADE
);
-- a escalação congelada quando o mercado fecha (é ela que pontua e que os outros podem ver)
CREATE TABLE IF NOT EXISTS fantasy_lineups (
    server_id  BIGINT NOT NULL,
    user_id    BIGINT NOT NULL,
    comp       TEXT NOT NULL,
    season     INT NOT NULL,
    round      INT NOT NULL,
    formation  TEXT NOT NULL,
    captain    BIGINT,
    picks      JSONB NOT NULL DEFAULT '[]'::jsonb,     -- [{"id": 1, "pos": "ATA", "role": "titular"}]
    points     REAL,                                   -- fica nulo até a rodada fechar
    detail     JSONB NOT NULL DEFAULT '[]'::jsonb,
    PRIMARY KEY (server_id, user_id, comp, season, round),
    FOREIGN KEY (server_id, user_id, comp, season) REFERENCES fantasy_squads (server_id, user_id, comp, season) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS fantasy_lineups_round ON fantasy_lineups (comp, season, round);
-- a posição fica a da compra (o elenco da ESPN ou os jogos podem mudar a do jogador depois)
ALTER TABLE fantasy_picks ADD COLUMN IF NOT EXISTS pos TEXT;

-- Fantasy com a cara do Call dos Games (fases 8 a 10)
-- canal onde sai o resumo da rodada (NULL = o primeiro canal de texto aberto do servidor)
ALTER TABLE fantasy_leagues ADD COLUMN IF NOT EXISTS channel_id BIGINT;
-- saldo que sobrou quando o mercado fechou (troféu "Mão de vaca")
ALTER TABLE fantasy_lineups ADD COLUMN IF NOT EXISTS cash REAL;
-- escudo do time de cada um: {"color": "#hex", "alt_color": "#hex", "abbr": "ABC"}
ALTER TABLE fantasy_squads ADD COLUMN IF NOT EXISTS crest JSONB NOT NULL DEFAULT '{}'::jsonb;
-- campeões de cada temporada (vão para o Hall da Fama do servidor)
CREATE TABLE IF NOT EXISTS fantasy_champions (
    server_id   BIGINT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
    comp        TEXT NOT NULL,
    season      INT NOT NULL,
    user_id     BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    points      REAL NOT NULL,
    message_id  BIGINT,
    PRIMARY KEY (server_id, comp, season)
);

-- erros da coleta do Fantasy: cada recurso espera o seu (backoff e Retry-After)
ALTER TABLE fantasy_sync ADD COLUMN IF NOT EXISTS fails INT NOT NULL DEFAULT 0;
ALTER TABLE fantasy_sync ADD COLUMN IF NOT EXISTS retry_at TIMESTAMPTZ;

-- fila de avisos do Fantasy no chat (resumo da rodada, campeão): sai de novo se falhar, sem duplicar
CREATE TABLE IF NOT EXISTS fantasy_posts (
    server_id   BIGINT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
    comp        TEXT NOT NULL,
    season      INT NOT NULL,
    round       INT NOT NULL,
    kind        TEXT NOT NULL,                       -- resumo | campeao
    status      TEXT NOT NULL DEFAULT 'pending',     -- pending | sent | skipped | failed
    attempts    INT NOT NULL DEFAULT 0,
    next_try    TIMESTAMPTZ NOT NULL DEFAULT now(),
    message_id  BIGINT,                              -- reservado na 1ª tentativa (não duplica)
    sent_at     TIMESTAMPTZ,
    PRIMARY KEY (server_id, comp, season, round, kind)
);
CREATE INDEX IF NOT EXISTS fantasy_posts_pending_idx ON fantasy_posts (next_try) WHERE status = 'pending';

-- números da temporada em andamento (do elenco da ESPN): média estimada e preço de partida de quem ainda não
-- tem rodada nossa. Técnico: vitórias e empates do time na temporada.
CREATE TABLE IF NOT EXISTS fantasy_season_stats (
    comp        TEXT NOT NULL,
    season      INT NOT NULL,
    player_id   BIGINT NOT NULL REFERENCES fantasy_players(id) ON DELETE CASCADE,
    games       INT NOT NULL DEFAULT 0,
    scouts      JSONB NOT NULL DEFAULT '{}'::jsonb,
    avg         REAL,
    price       REAL NOT NULL,
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (comp, season, player_id)
);

-- reserva não custa (como no Cartola): quem já tinha comprado reserva recebe o valor de volta uma vez só.
-- Time novo já nasce na regra nova (default true); o UPDATE só pega os antigos.
ALTER TABLE fantasy_squads ADD COLUMN IF NOT EXISTS bench_free BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE fantasy_squads ALTER COLUMN bench_free SET DEFAULT true;
UPDATE fantasy_squads q SET bench_free = true, cash = q.cash + COALESCE((
    SELECT sum(fp.price) FROM fantasy_picks k
    JOIN fantasy_prices fp ON fp.comp = k.comp AND fp.season = k.season AND fp.player_id = k.player_id
    WHERE (k.server_id, k.user_id, k.comp, k.season) = (q.server_id, q.user_id, q.comp, q.season) AND k.role = 'reserva'
), 0)
WHERE NOT q.bench_free;

-- perfil por servidor (2026-12): avatar, capa, bio e plaquinha só para a turma daquele servidor
ALTER TABLE members ADD COLUMN IF NOT EXISTS avatar_id BIGINT REFERENCES files(id) ON DELETE SET NULL;
ALTER TABLE members ADD COLUMN IF NOT EXISTS banner_id BIGINT REFERENCES files(id) ON DELETE SET NULL;
ALTER TABLE members ADD COLUMN IF NOT EXISTS bio TEXT NOT NULL DEFAULT '';
ALTER TABLE members ADD COLUMN IF NOT EXISTS flair JSONB NOT NULL DEFAULT '{}';

-- "ouvindo agora" pelo Spotify (opcional): só o token de renovação, nada do histórico
CREATE TABLE IF NOT EXISTS spotify_links (
    user_id        BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    refresh_token  TEXT NOT NULL,
    linked_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- mensagens fixadas (quem modera fixa; o mural mostra as do canal)
ALTER TABLE messages ADD COLUMN IF NOT EXISTS pinned_at TIMESTAMPTZ;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS pinned_by BIGINT;
CREATE INDEX IF NOT EXISTS messages_pinned_idx ON messages (channel_id, pinned_at) WHERE pinned_at IS NOT NULL;

-- votação ao vivo (/votar): a mensagem é a votação; os votos aparecem na hora para todo mundo
CREATE TABLE IF NOT EXISTS polls (
    message_id  BIGINT PRIMARY KEY REFERENCES messages(id) ON DELETE CASCADE,
    question    TEXT NOT NULL,
    options     JSONB NOT NULL,
    multi       BOOLEAN NOT NULL DEFAULT false,
    closes_at   TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS poll_votes (
    message_id  BIGINT NOT NULL REFERENCES polls(message_id) ON DELETE CASCADE,
    user_id     BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    option      SMALLINT NOT NULL,
    PRIMARY KEY (message_id, user_id, option)
);

-- mensagem agendada: sai sozinha na hora marcada, em nome de quem agendou
CREATE TABLE IF NOT EXISTS scheduled_messages (
    id          BIGINT PRIMARY KEY,
    channel_id  BIGINT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
    author_id   BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    content     TEXT NOT NULL,
    send_at     TIMESTAMPTZ NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- falha passageira ao enviar: quantas vezes tentou e quando tenta de novo
ALTER TABLE scheduled_messages ADD COLUMN IF NOT EXISTS tries INT NOT NULL DEFAULT 0;
ALTER TABLE scheduled_messages ADD COLUMN IF NOT EXISTS retry_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS scheduled_due_idx ON scheduled_messages (send_at);

-- painel do admin: quanto cada call do servidor ficou ocupada, por hora (calls com 2+ pessoas, privadas incluídas)
CREATE TABLE IF NOT EXISTS call_hours (
    server_id       BIGINT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
    channel_id      BIGINT NOT NULL,
    hour            TIMESTAMPTZ NOT NULL,       -- começo da hora (UTC)
    occupied_seconds INT NOT NULL DEFAULT 0,    -- tempo com call rolando
    person_seconds  INT NOT NULL DEFAULT 0,     -- soma de pessoa x tempo
    peak            SMALLINT NOT NULL DEFAULT 0,  -- mais gente junta nessa hora
    PRIMARY KEY (server_id, channel_id, hour)
);
CREATE INDEX IF NOT EXISTS call_hours_server_idx ON call_hours (server_id, hour);

-- Fantasy: relógio do jogo rolando, para acompanhar a rodada ao vivo
ALTER TABLE fantasy_matches ADD COLUMN IF NOT EXISTS live_clock TEXT NOT NULL DEFAULT '';
-- reserva de luxo: um dos reservas que entra no lugar do pior titular da posição se fizer mais pontos
ALTER TABLE fantasy_squads ADD COLUMN IF NOT EXISTS luxury BIGINT;
ALTER TABLE fantasy_lineups ADD COLUMN IF NOT EXISTS luxury BIGINT;

-- moderação (como no Discord): registro de auditoria, banimentos, castigo, nível de verificação e AutoMod
CREATE TABLE IF NOT EXISTS audit_log (
    id          BIGINT PRIMARY KEY,
    server_id   BIGINT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
    actor_id    BIGINT REFERENCES users(id) ON DELETE SET NULL,   -- NULL = o próprio app (AutoMod)
    action      TEXT NOT NULL,
    target      TEXT NOT NULL DEFAULT '',                        -- nome do alvo na hora (pessoa, canal, cargo...)
    detail      TEXT NOT NULL DEFAULT '',
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS audit_log_server_idx ON audit_log (server_id, id DESC);
CREATE TABLE IF NOT EXISTS server_bans (
    server_id   BIGINT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
    user_id     BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    by_id       BIGINT REFERENCES users(id) ON DELETE SET NULL,
    reason      TEXT NOT NULL DEFAULT '',
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (server_id, user_id)
);
ALTER TABLE servers ADD COLUMN IF NOT EXISTS verification TEXT NOT NULL DEFAULT 'nenhum';
ALTER TABLE servers ADD COLUMN IF NOT EXISTS automod JSONB NOT NULL DEFAULT '{}';
ALTER TABLE members ADD COLUMN IF NOT EXISTS timeout_until TIMESTAMPTZ;

-- convites e acesso (como no Discord): pausar convites, cargos dados pelo convite, entrada mediante pedido e regras na entrada
ALTER TABLE invites ADD COLUMN IF NOT EXISTS roles BIGINT[] NOT NULL DEFAULT '{}';
ALTER TABLE servers ADD COLUMN IF NOT EXISTS invites_paused BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE servers ADD COLUMN IF NOT EXISTS join_mode TEXT NOT NULL DEFAULT 'convite';  -- convite | pedido
ALTER TABLE servers ADD COLUMN IF NOT EXISTS rules TEXT[] NOT NULL DEFAULT '{}';
CREATE TABLE IF NOT EXISTS join_requests (
    server_id   BIGINT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
    user_id     BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    invite_code TEXT,
    message     TEXT NOT NULL DEFAULT '',
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (server_id, user_id)
);

-- perfil do servidor e engajamento (como no Discord): faixa, características, jogos, canal do sistema, canal de ausentes e notificação padrão
ALTER TABLE servers ADD COLUMN IF NOT EXISTS banner_color TEXT NOT NULL DEFAULT '';
ALTER TABLE servers ADD COLUMN IF NOT EXISTS traits JSONB NOT NULL DEFAULT '[]';     -- [{emoji, label}], até 5
ALTER TABLE servers ADD COLUMN IF NOT EXISTS games TEXT[] NOT NULL DEFAULT '{}';      -- jogos que a turma joga, até 10
ALTER TABLE servers ADD COLUMN IF NOT EXISTS system_channel BIGINT;                    -- NULL = primeiro canal de texto
ALTER TABLE servers ADD COLUMN IF NOT EXISTS sys_welcome BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE servers ADD COLUMN IF NOT EXISTS sys_wave BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE servers ADD COLUMN IF NOT EXISTS sys_leave BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE servers ADD COLUMN IF NOT EXISTS afk_channel BIGINT;
ALTER TABLE servers ADD COLUMN IF NOT EXISTS afk_timeout SMALLINT NOT NULL DEFAULT 5;  -- minutos
ALTER TABLE servers ADD COLUMN IF NOT EXISTS default_notify TEXT NOT NULL DEFAULT 'all'; -- all | mentions

-- vantagens que no Discord são pagas, aqui de graça: tag do servidor, estilo e ícone de cargo, fundo do convite e link personalizado
ALTER TABLE servers ADD COLUMN IF NOT EXISTS tag_text TEXT NOT NULL DEFAULT '';
ALTER TABLE servers ADD COLUMN IF NOT EXISTS tag_icon TEXT NOT NULL DEFAULT '';
ALTER TABLE servers ADD COLUMN IF NOT EXISTS tag_color TEXT NOT NULL DEFAULT '';
ALTER TABLE servers ADD COLUMN IF NOT EXISTS invite_bg_id BIGINT REFERENCES files(id) ON DELETE SET NULL;
ALTER TABLE servers ADD COLUMN IF NOT EXISTS vanity TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS servers_vanity_idx ON servers (vanity) WHERE vanity IS NOT NULL;
-- a tag que a pessoa usa ao lado do nome (cópia do servidor: aparece até para quem não é de lá)
ALTER TABLE users ADD COLUMN IF NOT EXISTS server_tag JSONB;
ALTER TABLE roles ADD COLUMN IF NOT EXISTS style TEXT NOT NULL DEFAULT 'solid';   -- solid | gradient | holo
ALTER TABLE roles ADD COLUMN IF NOT EXISTS color2 TEXT NOT NULL DEFAULT '';
ALTER TABLE roles ADD COLUMN IF NOT EXISTS icon TEXT NOT NULL DEFAULT '';         -- emoji

-- Só Que Não: baralho da turma (cartas escritas pela galera do servidor, só aparecem nele)
CREATE TABLE IF NOT EXISTS deck_cards (
    id         BIGINT PRIMARY KEY,
    server_id  BIGINT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
    author_id  BIGINT REFERENCES users(id) ON DELETE SET NULL,
    kind       TEXT NOT NULL,              -- frase | resposta
    text       TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS deck_cards_server_idx ON deck_cards (server_id, kind);
CREATE UNIQUE INDEX IF NOT EXISTS deck_cards_text_idx ON deck_cards (server_id, kind, lower(text));
-- denúncia de carta: vai para os admins do servidor decidirem (apagar ou manter)
CREATE TABLE IF NOT EXISTS deck_reports (
    card_id    BIGINT NOT NULL REFERENCES deck_cards(id) ON DELETE CASCADE,
    user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    reason     TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (card_id, user_id)
);
-- quando a pessoa leu o aviso do baralho (aparece na primeira carta que ela cria)
ALTER TABLE users ADD COLUMN IF NOT EXISTS deck_notice_at TIMESTAMPTZ;

-- categorias de canais, como no Discord: agrupam canais de texto e voz numa seção que cada um recolhe
CREATE TABLE IF NOT EXISTS channel_categories (
    id        BIGINT PRIMARY KEY,
    server_id BIGINT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
    name      TEXT NOT NULL,
    position  INT NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS channel_categories_server_idx ON channel_categories (server_id);
-- canal sem categoria fica no topo, como antes; apagar a categoria só solta os canais
ALTER TABLE channels ADD COLUMN IF NOT EXISTS category_id BIGINT REFERENCES channel_categories(id) ON DELETE SET NULL;

-- cartão de perfil: como o tema cobre o cartão ('' = degradê de sempre, cheio, imagem, transparente)
ALTER TABLE users ADD COLUMN IF NOT EXISTS theme_style TEXT NOT NULL DEFAULT '';
-- tema musical: trecho do YouTube que toca (até 60 s) quando alguém abre o cartão
ALTER TABLE users ADD COLUMN IF NOT EXISTS theme_song TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS theme_song_start INT NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS theme_song_title TEXT NOT NULL DEFAULT '';

-- guia do servidor: perguntas cujas respostas dão cargos ({"enabled", "intro", "questions": [...]})
ALTER TABLE servers ADD COLUMN IF NOT EXISTS guide JSONB NOT NULL DEFAULT '{}';
-- o que cada pessoa respondeu no guia e as categorias que ela escondeu só para si
CREATE TABLE IF NOT EXISTS member_guide (
    server_id         BIGINT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
    user_id           BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    picks             TEXT[] NOT NULL DEFAULT '{}',
    hidden_categories BIGINT[] NOT NULL DEFAULT '{}',
    done_at           TIMESTAMPTZ,
    PRIMARY KEY (server_id, user_id)
);

-- atalhos do topo da lateral (guia, hall, lista, noites, retro, fantasy): ordem e quais o servidor escondeu
ALTER TABLE servers ADD COLUMN IF NOT EXISTS page_order TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE servers ADD COLUMN IF NOT EXISTS pages_hidden TEXT[] NOT NULL DEFAULT '{}';

-- avisos com o app fechado (Web Push): uma linha por navegador/aparelho. Os silêncios vêm do aparelho (são locais)
CREATE TABLE IF NOT EXISTS push_subscriptions (
    endpoint       TEXT PRIMARY KEY,
    user_id        BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    p256dh         TEXT NOT NULL,
    auth           TEXT NOT NULL,
    calls          BOOLEAN NOT NULL DEFAULT true,
    muted_servers  BIGINT[] NOT NULL DEFAULT '{}',
    muted_channels BIGINT[] NOT NULL DEFAULT '{}',
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS push_subscriptions_user ON push_subscriptions (user_id);

-- selo de conquista secreta ao lado do nome: {"code","name","at"} em texto JSON ('' = nenhum). Só a própria pessoa escolhe.
ALTER TABLE users ADD COLUMN IF NOT EXISTS secret_badge TEXT NOT NULL DEFAULT '';
-- até 3 conquistas em destaque no perfil: [{"plate","mode","at","first"}] em texto JSON. NULL = nunca escolheu: valem o selo e a placa de antes.
ALTER TABLE users ADD COLUMN IF NOT EXISTS showcase TEXT;
-- efeito em cima do banner: {"style": "pontos"|"letras", "tint": "#rrggbb" ou "", "pulse": bool} em texto JSON. Vazio = a imagem normal.
ALTER TABLE users ADD COLUMN IF NOT EXISTS banner_fx TEXT NOT NULL DEFAULT '';

-- eventos temáticos do servidor (lista JSON) e as chaves de aniversário
ALTER TABLE servers ADD COLUMN IF NOT EXISTS theme_events TEXT NOT NULL DEFAULT '[]';
ALTER TABLE servers ADD COLUMN IF NOT EXISTS birthdays_on BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE servers ADD COLUMN IF NOT EXISTS anniversary_on BOOLEAN NOT NULL DEFAULT true;
-- aniversário da pessoa: só 'MM-DD' (sem ano); cada servidor só sabe se ela deixar
ALTER TABLE users ADD COLUMN IF NOT EXISTS birthday TEXT NOT NULL DEFAULT '';
CREATE TABLE IF NOT EXISTS birthday_share (
    server_id  BIGINT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
    user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    PRIMARY KEY (server_id, user_id)
);
-- parabéns do sistema já dados (um por ano)
CREATE TABLE IF NOT EXISTS birthday_posts (
    server_id  BIGINT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
    user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    year       INT NOT NULL,
    PRIMARY KEY (server_id, user_id, year)
);

-- de onde é a sessão ("desktop", "web", "mobile"), para a tela Aparelhos conectados ('' = ainda não abriu o app)
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS client TEXT NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS sessions_user ON sessions (user_id);
-- o aviso no celular é do aparelho: a sessão acaba, ele para de chegar (NULL = inscrito antes desta coluna)
ALTER TABLE push_subscriptions ADD COLUMN IF NOT EXISTS session_id BIGINT REFERENCES sessions(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS push_subscriptions_session ON push_subscriptions (session_id);

-- "Fulano está jogando X" para os amigos: quem joga escolhe se avisa; cada aparelho escolhe se recebe com o app fechado
ALTER TABLE users ADD COLUMN IF NOT EXISTS share_playing BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE push_subscriptions ADD COLUMN IF NOT EXISTS friends BOOLEAN NOT NULL DEFAULT true;

-- mensagem no celular com o app fechado (conversa direta e menção), sem mostrar o texto se a pessoa preferir;
-- mute_until: {"id do servidor ou canal": até quando, em ms}. Sem hora marcada, o silêncio vale até a pessoa tirar
ALTER TABLE push_subscriptions ADD COLUMN IF NOT EXISTS mute_until JSONB NOT NULL DEFAULT '{}';
ALTER TABLE push_subscriptions ADD COLUMN IF NOT EXISTS messages BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE push_subscriptions ADD COLUMN IF NOT EXISTS mentions BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE push_subscriptions ADD COLUMN IF NOT EXISTS hide_text BOOLEAN NOT NULL DEFAULT false;

-- mensagem encaminhada: o texto original fica separado do comentário de quem encaminhou (NULL = não é encaminhada)
ALTER TABLE messages ADD COLUMN IF NOT EXISTS forward_text TEXT;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS forward_from BIGINT;
-- mensagens salvas: lista particular de cada pessoa. Apagou a mensagem, some daqui também
CREATE TABLE IF NOT EXISTS saved_messages (
    user_id     BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    message_id  BIGINT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
    saved_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, message_id)
);
CREATE INDEX IF NOT EXISTS saved_messages_message ON saved_messages (message_id);

-- conversa direta fixada no topo da lista (só para quem fixou)
ALTER TABLE dm_participants ADD COLUMN IF NOT EXISTS pinned BOOLEAN NOT NULL DEFAULT false;
-- anotação particular sobre uma pessoa: só quem escreveu lê
CREATE TABLE IF NOT EXISTS user_notes (
    user_id     BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    target_id   BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    text        TEXT NOT NULL,
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, target_id)
);
CREATE INDEX IF NOT EXISTS user_notes_target ON user_notes (target_id);

-- GIFs favoritos de cada pessoa (só endereços do GIPHY)
CREATE TABLE IF NOT EXISTS favorite_gifs (
    user_id   BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    url       TEXT NOT NULL,
    title     TEXT NOT NULL DEFAULT 'GIF',
    preview   TEXT NOT NULL,
    width     INT NOT NULL DEFAULT 200,
    height    INT NOT NULL DEFAULT 200,
    saved_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, url)
);
-- jogos que a pessoa já abriu, para "Jogos em comum" entre amigos; desligar apaga
ALTER TABLE users ADD COLUMN IF NOT EXISTS share_games BOOLEAN NOT NULL DEFAULT true;
CREATE TABLE IF NOT EXISTS played_games (
    user_id  BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    key      TEXT NOT NULL,
    name     TEXT NOT NULL,
    last_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, key)
);

-- selo de participação: 10 minutos de call acompanhado durante uma data (app/selos.py)
CREATE TABLE IF NOT EXISTS event_badges (
    user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    event      TEXT NOT NULL,
    year       INT NOT NULL,
    seconds    INT NOT NULL DEFAULT 0,
    earned_at  TIMESTAMPTZ,
    PRIMARY KEY (user_id, event, year)
);

-- ponte: a cópia no Discord de cada mensagem daqui, para apagar lá quando apagarem aqui
CREATE TABLE IF NOT EXISTS discord_sent (
    message_id  BIGINT PRIMARY KEY REFERENCES messages(id) ON DELETE CASCADE,
    webhook_id  TEXT NOT NULL,
    discord_id  TEXT NOT NULL
);

-- mascote do servidor: uma imagem que o app monta em partículas; quem administra troca, cada pessoa pode esconder
ALTER TABLE servers ADD COLUMN IF NOT EXISTS mascot_id BIGINT REFERENCES files(id) ON DELETE SET NULL;
ALTER TABLE servers ADD COLUMN IF NOT EXISTS mascot_name TEXT NOT NULL DEFAULT '';

-- Palpitão: palpites do servidor valendo fichas de brincadeira. As fichas não se compram, não se vendem e não passam de uma pessoa para outra.
CREATE TABLE IF NOT EXISTS palpites (
    id         BIGINT PRIMARY KEY,
    server_id  BIGINT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
    author_id  BIGINT REFERENCES users(id) ON DELETE SET NULL,
    question   TEXT NOT NULL,
    options    TEXT NOT NULL,                       -- lista JSON
    pack       TEXT NOT NULL DEFAULT '',            -- "premiacao:2027": palpites da mesma noite, com placar próprio
    closes_at  TIMESTAMPTZ NOT NULL,
    status     TEXT NOT NULL DEFAULT 'open',        -- open | done | void
    winner     INT,
    settled_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
    settled_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS palpites_server ON palpites (server_id, status, closes_at);
CREATE TABLE IF NOT EXISTS palpite_apostas (
    palpite_id BIGINT NOT NULL REFERENCES palpites(id) ON DELETE CASCADE,
    user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    option     INT NOT NULL,
    fichas     INT NOT NULL CHECK (fichas > 0),
    voltou     INT NOT NULL DEFAULT 0,              -- o que recebeu de volta quando saiu o resultado
    PRIMARY KEY (palpite_id, user_id)
);
CREATE INDEX IF NOT EXISTS palpite_apostas_user ON palpite_apostas (user_id);
CREATE TABLE IF NOT EXISTS palpitao_fichas (
    server_id BIGINT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
    user_id   BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    fichas    INT NOT NULL CHECK (fichas >= 0),
    ajuda_em  DATE,                                 -- último dia em que pegou a ajuda da casa
    PRIMARY KEY (server_id, user_id)
);

-- "Minhas mais ouvidas": só conta para quem ligou (desligado de fábrica); desligar apaga o que foi contado
ALTER TABLE users ADD COLUMN IF NOT EXISTS count_songs BOOLEAN NOT NULL DEFAULT false;
CREATE TABLE IF NOT EXISTS music_heard (
    user_id   BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    server_id BIGINT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
    month     TEXT NOT NULL,                         -- AAAA-MM
    video_id  TEXT NOT NULL,
    title     TEXT NOT NULL DEFAULT '',
    author    TEXT NOT NULL DEFAULT '',
    n         INT NOT NULL DEFAULT 1,
    PRIMARY KEY (user_id, server_id, month, video_id)
);

-- quem esteve na Noite da Mudança (a primeira noite da turma na casa nova): selo de Fundador daquele servidor
CREATE TABLE IF NOT EXISTS server_founders (
    server_id BIGINT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
    user_id   BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    at        TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (server_id, user_id)
);

-- tela de consentimento: a versão que a pessoa aceitou e quando; e se ela deixa a voz e a tela entrarem nos clipes (vale em todo aparelho)
ALTER TABLE users ADD COLUMN IF NOT EXISTS privacy_version INT NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS privacy_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS laugh_ok BOOLEAN NOT NULL DEFAULT false;
