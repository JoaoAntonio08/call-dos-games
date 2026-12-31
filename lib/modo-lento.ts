// Modo lento: quanto falta para a pessoa poder escrever de novo em cada canal. Quem decide é o servidor; aqui é só o relógio na tela.

export const SLOW: [number, string][] = [
  [0, "Desligado"],
  [5, "5 segundos"],
  [10, "10 segundos"],
  [15, "15 segundos"],
  [30, "30 segundos"],
  [60, "1 minuto"],
  [120, "2 minutos"],
  [300, "5 minutos"],
  [600, "10 minutos"],
];
export const slowLabel = (s: number) => SLOW.find(([v]) => v === s)?.[1] ?? `${s} segundos`;

const until = new Map<string, number>();

/** Mandou uma mensagem agora. */
export function sent(channelId: string, slow: number, now = Date.now()) {
  if (slow > 0) until.set(channelId, now + slow * 1000);
}

/** O servidor recusou dizendo quanto falta ("Modo lento: espere 12 s…"). Devolve se era isso. */
export function refused(channelId: string, message: string, now = Date.now()): boolean {
  const m = /^Modo lento: espere (\d+) s/.exec(message);
  if (!m) return false;
  until.set(channelId, now + Number(m[1]) * 1000);
  return true;
}

/** Segundos que faltam (0 = pode escrever). `slow` é o tempo de agora: se o canal afrouxou, a espera encolhe junto. */
export function left(channelId: string, slow: number, now = Date.now()): number {
  if (slow <= 0) return 0;
  return Math.min(slow, Math.max(0, Math.ceil(((until.get(channelId) ?? 0) - now) / 1000)));
}

export const clock = (s: number) => (s < 60 ? `${s} s` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`);
