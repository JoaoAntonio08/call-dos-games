// A mudança do Discord: escolhas e textos do assistente (sem tela, para dar para testar).
export interface Chan {
  id: string;
  name: string;
  type: "text" | "voice";
  private: boolean;
}

/** Marcados de saída: os públicos, sem repetir nome (o servidor não aceita dois iguais do mesmo tipo). */
export function firstPick(channels: Chan[]): string[] {
  const seen = new Set<string>();
  return channels
    .filter((c) => {
      const key = `${c.type}:${c.name.trim().toLowerCase()}`;
      if (c.private || seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .map((c) => c.id);
}

/** Troca os canais que nascem com o servidor só se a escolha tem texto e voz: a casa não pode ficar sem um dos dois. */
export function modeFor(channels: Chan[], picked: string[]): "add" | "replace" {
  const kinds = new Set(channels.filter((c) => picked.includes(c.id)).map((c) => c.type));
  return kinds.size === 2 ? "replace" : "add";
}

/** O recado para a pessoa colar no Discord. Quem manda é ela, no canal que ela quiser. */
export function invitation(house: string, link: string, night: Date | null): string {
  const lines = [`Pessoal, montei a nossa casa nova no Call dos Games: ${house}.`];
  if (night) {
    const day = night.toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" });
    const hour = night.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
    lines.push(`A Noite da Mudança é ${day}, às ${hour}. Quem vier ganha o selo de Fundador.`);
  }
  lines.push(`Entra por aqui: ${link}`);
  return lines.join("\n");
}
