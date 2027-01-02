// Quando um clipe ainda pode sair: a turma da call e o que cada um aceitou precisam ser os mesmos do começo da gravação.

interface Here {
  voice: Record<string, { user_id: string; laugh?: boolean }[] | undefined>;
  discordVoice: Record<string, { id: string }[] | undefined>;
}

/** O passe do servidor: `key` é o acordo da call na hora em que ele foi dado. Sem um que valha, o clipe não é publicado. */
export interface ClipPass {
  ticket: string;
  key: string;
}

/** Muda quando alguém entra, sai (daqui ou do Discord) ou muda de ideia sobre entrar nos clipes. O servidor monta igual (consent_key em backend/app/clipes.py). */
export function clipConsentKey(s: Here, channelId: string | null | undefined): string {
  if (!channelId) return "";
  const here = (s.voice[channelId] ?? []).map((m) => `${m.user_id}:${m.laugh ? 1 : 0}`).sort().join(",");
  const bridge = (s.discordVoice[channelId] ?? []).map((m) => m.id).sort().join(",");
  return `${here}|${bridge}`;
}

/** Quem entra no clipe, lido da própria chave do acordo (assim as vozes misturadas e a chave nunca discordam): só quem
 *  aceitou. Quem recusou, quem ainda não apareceu na lista e a ponte do Discord ficam de fora. */
export function clipAccepted(key: string): string[] {
  return key
    .split("|")[0]
    .split(",")
    .filter((m) => m.endsWith(":1"))
    .map((m) => m.slice(0, -2));
}

export const CLIP_DROPPED = "A call mudou enquanto o clipe era salvo, então ele foi descartado.";
