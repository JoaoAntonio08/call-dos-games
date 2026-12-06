/** Decide se o que o microfone mutado captou é voz de verdade (usado por lib/muted-talk.ts). */

/** volume (RMS) a partir do qual conta como voz; o microfone aqui vem sem o filtro da call, então é mais alto */
export const TALK_RMS = 0.03;
/** quanto tempo de voz (somado numa janela) até avisar: tosse ou batida na mesa não contam */
export const TALK_MS = 450;
const WINDOW_MS = 1200;
/** depois de avisar, espera antes de avisar de novo */
export const COOLDOWN_MS = 20_000;

export interface TalkGate {
  loud: number[];
  lastFire: number;
}

export const newGate = (): TalkGate => ({ loud: [], lastFire: -Infinity });

/** Recebe uma leitura do volume (a cada `step` ms) e diz se é hora de avisar. */
export function feedGate(g: TalkGate, rms: number, now: number, step: number): boolean {
  if (rms >= TALK_RMS) g.loud.push(now);
  while (g.loud.length && now - g.loud[0] > WINDOW_MS) g.loud.shift();
  if (g.loud.length * step < TALK_MS || now - g.lastFire < COOLDOWN_MS) return false;
  g.lastFire = now;
  g.loud = [];
  return true;
}
