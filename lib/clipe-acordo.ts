// Quando um clipe ainda pode sair: a turma da call e o que cada um aceitou precisam ser os mesmos do começo da gravação.

interface Here {
  voice: Record<string, { user_id: string; laugh?: boolean }[] | undefined>;
  discordVoice: Record<string, { id: string }[] | undefined>;
}

/** Muda quando alguém entra, sai (daqui ou do Discord) ou muda de ideia sobre o clipe de risada. */
export function clipConsentKey(s: Here, channelId: string | null | undefined): string {
  if (!channelId) return "";
  const here = (s.voice[channelId] ?? []).map((m) => `${m.user_id}:${m.laugh ? 1 : 0}`).sort().join(",");
  const bridge = (s.discordVoice[channelId] ?? []).map((m) => m.id).sort().join(",");
  return `${here}|${bridge}`;
}

export const CLIP_DROPPED = "A call mudou enquanto o clipe era salvo, então ele foi descartado.";
