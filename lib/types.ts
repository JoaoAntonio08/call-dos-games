export type Presence = "online" | "idle" | "dnd" | "invisible" | "offline";

export interface Media {
  url: string;
  still: string;
  animated: boolean;
}

export interface User {
  id: string;
  username: string;
  display_name: string;
  bio: string;
  accent: string;
  pronouns: string;
  custom_status: string;
  status: Presence;
  avatar: Media | null;
  banner: Media | null;
  join_sound: string | null;
  created_at: string;
  /** tag do servidor que a pessoa usa ao lado do nome */
  tag?: { server_id: string; text: string; icon: string; color: string } | null;
  /** cor do nome ("" = tom da cor do perfil) */
  name_color: string;
  /** tema do cartão: [cima, baixo] ou [] */
  theme: string[];
  /** como o tema cobre o cartão: "" (degradê de sempre), "cheio", "imagem" (banner no cartão todo) ou "transparente" */
  theme_style?: "" | "cheio" | "imagem" | "transparente";
  /** efeito em cima do banner (null = a imagem normal) */
  banner_fx?: BannerFx | null;
  /** tema musical: trecho do YouTube que toca quando alguém abre o cartão */
  theme_song?: { video_id: string; start: number; title: string } | null;
  badges: string[];
  /** enfeites de conquista que a pessoa escolheu mostrar */
  flair?: Flair;
  /** selo de uma conquista secreta, ao lado do nome (o "como liberar" não vem: continua segredo) */
  secret_badge?: { code: string; name: string; at: string } | null;
  /** até 3 conquistas em destaque; null = nunca escolheu (valem secret_badge e flair.plate) */
  showcase?: ShowItem[] | null;
  /** mensagem de webhook (bot) */
  bot?: boolean;
  /** veio pela ponte com o Discord */
  via?: "discord";
}

/** Conquista em destaque: "placa" aparece por escrito no cartão; "selo", só a insígnia ao lado do nome. */
export interface BannerFx {
  style: "pontos" | "letras";
  /** cor única ("" = as cores da imagem) */
  tint: string;
  /** mexe de leve com o cartão aberto */
  pulse: boolean;
}

export interface ShowItem {
  plate: string;
  /** em destaque no cartão, placa escrita, ou só a insígnia ao lado do nome */
  mode: "placa" | "selo" | "destaque";
  /** quando achou (só secretas e caçadas) */
  at?: string;
  /** primeira pessoa do app a achar este item da caçada */
  first?: boolean;
}

export interface Me extends User {
  email: string | null;
  has_password: boolean;
  has_google: boolean;
  /** avisa os amigos quando começa um jogo no PC */
  share_playing?: boolean;
  /** guarda os jogos que eu abro, para o "Jogos em comum" */
  share_games?: boolean;
  /** contar as músicas que ouço nas calls, para a minha retrospectiva */
  count_songs?: boolean;
  /** a versão da tela de consentimento que eu aceitei (0 = nenhuma) */
  privacy_version?: number;
  /** deixo a risada da call virar clipe */
  laugh_ok?: boolean;
  /** admin da plataforma toda (vê o uso de todos os servidores) */
  platform_admin?: boolean;
}

export type Relation = "none" | "friends" | "outgoing" | "incoming" | "self";

export interface Friend {
  user: User;
  relation: Exclude<Relation, "none" | "self">;
}

export interface Channel {
  id: string;
  server_id: string | null;
  type: "text" | "voice";
  name: string;
  topic: string;
  position: number;
  last_message_id: string | null;
  /** cargos que veem o canal (vazio = todo mundo) */
  view_roles?: string[];
  /** cargos que escrevem (texto) ou falam (voz) no canal (vazio = todo mundo) */
  send_roles?: string[];
  /** sala de voz: máximo de pessoas (0 = sem limite) */
  user_limit?: number;
  /** modo lento: segundos entre uma mensagem e outra da mesma pessoa (0 = desligado) */
  slow_seconds?: number;
  /** categoria onde o canal fica (null = sem categoria, no topo) */
  category_id?: string | null;
  /** ponte: nome do canal do Discord ligado a este (o que se escreve ou fala aqui também vai para lá) */
  discord?: string | null;
}

/** Categoria de canais (seção recolhível da barra lateral). */
export interface Category {
  id: string;
  name: string;
  position: number;
}

export type Perm = "musica" | "dj" | "comandos" | "hype" | "apelidos" | "moderar_voz" | "uso" | "fixar";

export interface GuideOption {
  id: string;
  label: string;
  emoji: string;
  role_ids: string[];
}
export interface GuideQuestion {
  id: string;
  title: string;
  multi: boolean;
  required: boolean;
  options: GuideOption[];
}
export interface Guide {
  enabled: boolean;
  intro: string;
  questions: GuideQuestion[];
}
/** o que eu respondi no guia e as categorias que escondi */
export interface GuideMine {
  picks: string[];
  hidden_categories: string[];
  done: boolean;
}

export interface Role {
  id: string;
  name: string;
  color: string;
  position: number;
  perms: Perm[];
  /** nome em cor sólida, degradê (color → color2) ou holográfico */
  style?: "solid" | "gradient" | "holo";
  color2?: string;
  /** emoji ao lado do nome */
  icon?: string;
}

export interface Member {
  user: User;
  role: "owner" | "admin" | "member";
  nickname: string;
  /** ids dos cargos da pessoa */
  roles?: string[];
  joined_at: string;
  /** de castigo até essa hora (null = livre) */
  timeout_until?: string | null;
  /** o que a pessoa trocou só neste servidor (null = perfil de sempre) */
  profile?: ServerLook | null;
}

export interface ServerLook {
  avatar: Media | null;
  banner: Media | null;
  bio: string;
  flair: Flair;
}

/** O perfil como a turma deste servidor vê: foto, capa, bio e enfeites do servidor por cima dos de sempre. */
export function withServerLook<T extends User>(u: T, member?: Pick<Member, "profile"> | null): T {
  const look = member?.profile;
  if (!look) return u;
  return {
    ...u,
    avatar: look.avatar ?? u.avatar,
    banner: look.banner ?? u.banner,
    bio: look.bio || u.bio,
    flair: { ...(u.flair ?? {}), ...look.flair },
  };
}

export interface Sound {
  id: string;
  name: string;
  emoji: string;
  url: string;
  volume: number;
  uploader_id: string | null;
}

export interface CustomEmoji {
  id: string;
  name: string;
  url: string;
  animated: boolean;
}

/** Emoji da sua coleção: vale em qualquer servidor e na DM (vai na mensagem como <e:nome:arquivo>). */
export interface UserEmoji extends CustomEmoji {
  file_id: string;
}

export interface Server {
  id: string;
  name: string;
  description: string;
  owner_id: string;
  accent: string;
  hall_threshold: number;
  /** segundos entre um hype e outro (0 = hype desligado) */
  hype_cooldown?: number;
  roles?: Role[];
  /** o que todo mundo do servidor pode, sem cargo nenhum */
  everyone_perms?: Perm[];
  /** o que EU posso neste servidor (dono e admins: tudo) */
  my_perms?: Perm[];
  /** frases de boas-vindas próprias, com {nome}; vazio = as padrão */
  welcome_lines: string[];
  /** guia do servidor (perguntas de "Canais e cargos") */
  guide?: Guide;
  /** atalhos do topo da lateral: ordem escolhida e os que o servidor escondeu */
  page_order?: string[];
  pages_hidden?: string[];
  /** eventos temáticos que o dono montou (components/app/eventos-servidor.tsx) */
  theme_events?: ServerThemeEvent[];
  birthdays_on?: boolean;
  anniversary_on?: boolean;
  /** quem faz aniversário hoje e deixou este servidor saber */
  birthdays_today?: { id: string; display_name: string }[];
  /** dia (Brasília) a que birthdays_today vale */
  birthdays_day?: string;
  /** convites pausados: ninguém entra por link */
  invites_paused?: boolean;
  /** regras que quem entra precisa aceitar */
  rules?: string[];
  created_at?: string;
  /** faixa colorida do perfil do servidor (quando não tem capa) */
  banner_color?: string;
  /** até 5 características com emoji */
  traits?: { emoji: string; label: string }[];
  /** jogos que a turma joga */
  games?: string[];
  /** canal onde o app escreve os avisos (null = primeiro canal de texto) */
  system_channel?: string | null;
  sys_welcome?: boolean;
  sys_wave?: boolean;
  sys_leave?: boolean;
  /** canal de voz para onde vai quem fica ausente na call */
  afk_channel?: string | null;
  afk_timeout?: number;
  /** aviso padrão de mensagens do servidor */
  default_notify?: "all" | "mentions";
  /** tag do servidor (até 4 letras + ícone + cor) */
  tag?: { text: string; icon: string; color: string } | null;
  /** fundo da página de convite */
  invite_bg?: Media | null;
  /** link de convite personalizado (/convite/<vanity>) */
  vanity?: string | null;
  icon: Media | null;
  banner: Media | null;
  /** mascote do servidor (components/app/mascote.tsx) */
  mascot?: { name: string; url: string } | null;
  channels: Channel[];
  categories?: Category[];
  members: Member[];
  sounds: Sound[];
  emojis: CustomEmoji[];
}

export interface Dm {
  id: string;
  type: "dm";
  recipients: User[];
  last_message_id: string | null;
  /** fixada no topo da lista (só para mim) */
  pinned?: boolean;
}

export interface Attachment {
  /** GIF da busca não tem id: vem direto do GIPHY */
  id?: string;
  sticker?: boolean;
  /** som da figurinha com áudio */
  sound?: { id: string; url: string };
  gif?: boolean;
  url: string;
  name: string;
  mime: string;
  size: number;
  width: number | null;
  height: number | null;
  animated: boolean;
}

export interface Reaction {
  emoji: string;
  count: number;
  me: boolean;
}

/** Cartão de uma mensagem que veio do Discord (starboard, avisos de bot, prévia de link). */
export interface Embed {
  color: string | null;
  author: { name: string; icon: string; url: string } | null;
  title: string;
  url: string;
  description: string;
  fields: { name: string; value: string; inline: boolean }[];
  image: { url: string; file_id?: string; width?: number | null; height?: number | null } | null;
  thumbnail: { url: string; file_id?: string; width?: number | null; height?: number | null } | null;
  footer: { text: string; icon: string } | null;
  provider: string;
}

export interface Message {
  id: string;
  channel_id: string;
  author: User | null;
  content: string;
  kind: "default" | "join" | "leave" | "system" | "hall" | "hype" | "poll";
  attachments: Attachment[];
  /** está no mural de fixadas do canal */
  pinned?: boolean;
  /** encaminhada: o texto original (o content é o comentário de quem encaminhou). O canal só vem dentro do mesmo servidor */
  forward?: { text: string; channel_id: string | null; channel_name: string | null };
  /** votação ao vivo (/votar) */
  poll?: Poll;
  /** cartões que vieram do Discord pela ponte */
  embeds?: Embed[];
  reply_to: { id: string; author_id: string | null; author_name: string; content: string; has_attachments: boolean } | null;
  reply_missing: boolean;
  reactions: Reaction[];
  edited_at: string | null;
  created_at: string;
  /** só quem enviou vê (comando de música e respostas dele); some sozinha */
  ephemeral?: boolean;
  expires_at?: string | null;
  /** só no cliente: mensagem ainda sendo enviada */
  pending?: boolean;
  nonce?: string;
}

export interface Poll {
  question: string;
  options: { text: string; voters: string[] }[];
  multi: boolean;
  closes_at: string | null;
  closed: boolean;
}

/** O que o "DJ" está tocando numa call (aparece como mais um na call). */
export interface NowPlaying {
  video_id: string;
  title: string;
  author: string;
  owner_id: string;
  owner_name: string;
  playing: boolean;
}

export interface VoiceMember {
  user_id: string;
  mic: boolean;
  deaf: boolean;
  video: boolean;
  stream: boolean;
  since: number;
  /** mutado / sem som por um admin, para todos */
  smute?: boolean;
  sdeaf?: boolean;
  /** volume da pessoa para todos (0..1), escolhido por um admin */
  gain?: number;
  /** sem poder transmitir tela/câmera (passou do limite ou foi restringido) */
  noshare?: boolean;
  /** aceitou entrar nos clipes (voz e tela); quem não aceitou fica de fora deles */
  laugh?: boolean;
  /** "já volto": saiu um instante e volta quando falar */
  away?: boolean;
  listen?: boolean;
}

/** "Ouvindo agora": vem do app de Windows ou da conta do Spotify ligada. */
export interface Listening {
  title: string;
  artist: string;
  /** "Spotify", "Deezer", "Apple Music"... ou "" quando não dá para saber (navegador) */
  app: string;
  source: "app" | "spotify";
}

export interface Game {
  name: string;
  appid: string;
  /** "app" quando veio do app de Windows (sem Steam) */
  source?: "app";
  /** quando começou a jogar (ms), para o "há 2 h" */
  since?: number;
}

export interface Sticker {
  id: string;
  name: string;
  file_id: string;
  url: string;
  width: number | null;
  height: number | null;
  animated: boolean;
  favorite?: boolean;
  /** pasta da coleção ("" = sem pasta) */
  folder?: string;
  /** som que toca ao clicar (figurinha com áudio) */
  sound?: string | null;
}

export interface Gif {
  id: string;
  title: string;
  url: string;
  preview: string;
  width: number;
  height: number;
}

export interface SteamProfile {
  name: string;
  url: string;
  public: boolean;
  playing: Game | null;
  recent: { appid: string; name: string; hours_2weeks: number; hours_total: number; image: string; icon?: string }[];
}

/** Alguém que está na call do Discord ligada a um canal de voz daqui. */
export interface DiscordVoiceMember {
  id: string;
  name: string;
  avatar: string;
  mute: boolean;
  deaf: boolean;
}

export interface Bootstrap {
  me: Me;
  servers: Server[];
  dms: Dm[];
  friends: Friend[];
  read_states: Record<string, string>;
  voice: Record<string, VoiceMember[]>;
  music?: Record<string, NowPlaying>;
  /** quem está nas calls do Discord ligadas pela ponte de voz (canal de voz daqui -> pessoas) */
  discord_voice?: Record<string, DiscordVoiceMember[]>;
  livekit: boolean;
  livekit_cloud: boolean;
}

export interface HallEntry {
  message: Message;
  channel_name: string;
  added_at: string;
}

export interface QueueItem {
  id: string;
  video_id: string;
  start: number;
  title: string;
  author: string;
  added_by: string | null;
  voters: string[];
  created_at: string;
}

export type ShowKind = "anime" | "serie" | "filme" | "jogo" | "outro";
export type ShowStatus = "watching" | "paused" | "planned" | "done";

export interface Show {
  id: string;
  title: string;
  kind: ShowKind;
  status: ShowStatus;
  season: number | null;
  episode: number;
  total: number | null;
  note: string;
  created_by: string | null;
  updated_by: string | null;
  updated_at: string;
}

/** Enfeites de conquista (backend/app/conquistas.py). Vazio = normal. */
export interface Flair {
  name?: string;
  ring?: string;
  banner?: string;
  plate?: string;
  /** moldura em volta da foto */
  deco?: string;
  /** efeito animado no cartão de perfil */
  effect?: string;
  /** fundo do nome na lista de membros */
  nameplate?: string;
}

export type Rarity = "comum" | "raro" | "epico" | "lendario";

export interface RewardInfo {
  reward: string;
  label: string;
  rarity: Rarity;
}

export interface AchievementStep {
  at: number;
  reward: string;
  label: string;
  rarity?: Rarity;
  unlocked: boolean;
}
export interface AchievementTrack {
  id: string;
  name: string;
  unit: string;
  value: number;
  max: number;
  steps: AchievementStep[];
  /** lado da aba: "call" (call e tela) ou "jogos" */
  group?: string;
}
export interface SecretAchievement {
  code: string;
  name: string;
  how: string;
  reward: string;
  label: string;
  rewards?: RewardInfo[];
  rarity?: Rarity;
  unlocked: boolean;
  /** caçada: foi a primeira pessoa do app a achar */
  first?: boolean;
  /** "call", "jogos", "fantasy" ou "especial" */
  group?: string;
}

/** O que chega do servidor quando algo é liberado (evento "conquista"). */
export interface UnlockEvent {
  reward: string;
  label: string;
  name?: string;
  how?: string;
  secret?: boolean;
  /** código da secreta (para mostrar o selo direto da carta) */
  code?: string;
  /** item da caçada das datas (lib/cacadas.ts) */
  caca?: string;
  /** foi a primeira pessoa do app a achar o item */
  first?: boolean;
  rarity?: Rarity;
  rewards?: RewardInfo[];
}

export interface Achievements {
  tracks: AchievementTrack[];
  unlocked: string[];
  flair: Flair;
  /** só as secretas que você já achou (as outras o servidor nem manda) */
  secrets?: SecretAchievement[];
  secrets_total?: number;
  /** vêm da conta (ex.: Pioneiro da turma); a pessoa escolhe se mostra */
  specials?: SecretAchievement[];
  /** caçada das datas: uma por data; a carta só vem depois de achar */
  cacadas?: { id: string; date: string; live: boolean; unlocked: boolean; year?: number; card?: SecretAchievement }[];
  /** código da secreta (ou "caca:item-ano") → dia em que ganhou */
  when?: Record<string, string>;
  /** selos de quem esteve na call numa data */
  selos?: { event: string; year: number; at: string }[];
}

/** Evento temático de um servidor (o servidor confere tudo: backend/app/routes/eventos_servidor.py). */
export interface ServerThemeEvent {
  id: string;
  name: string;
  tagline: string;
  start: string;
  end: string;
  accent: `#${string}`;
  tint: `#${string}`;
  effects: string[];
}
