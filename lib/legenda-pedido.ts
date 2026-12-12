/* Pedido de legenda: alguém da call pediu há pouco? "Nunca pediu" é null, nunca 0 (o relógio também começa em 0). */

export const WANT_TTL = 50_000;

/** Tem pedido vigente: houve um pedido de verdade, o relógio já andou e o pedido tem menos de WANT_TTL. */
export function captionWanted(now: number, wantedAt: number | null): boolean {
  if (wantedAt === null || now <= 0) return false;
  const age = now - wantedAt;
  return age >= 0 && age < WANT_TTL;
}
