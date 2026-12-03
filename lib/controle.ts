// Passar o controle: as contas que não dependem da tela (testadas em tests/controle.test.ts).
// O formato dos comandos é o mesmo do `Evento` do app de Windows (desktop-tauri/src-tauri/src/controle.rs).

export type ControlEvent =
  | { t: "k"; c: string; d: boolean }
  | { t: "m"; x: number; y: number }
  | { t: "r"; dx: number; dy: number }
  | { t: "b"; b: number; d: boolean }
  | { t: "w"; dy: number }
  | { t: "g"; b: number; lt: number; rt: number; lx: number; ly: number; rx: number; ry: number }
  | { t: "solta" };

export type PadEvent = Extract<ControlEvent, { t: "g" }>;

/** Posição (0 a 1) dentro da imagem do vídeo, descontando as faixas pretas do "contain". */
export function pointInVideo(
  video: { getBoundingClientRect(): { left: number; top: number; width: number; height: number }; videoWidth: number; videoHeight: number },
  cx: number,
  cy: number,
) {
  const r = video.getBoundingClientRect();
  const vw = video.videoWidth || r.width;
  const vh = video.videoHeight || r.height;
  const s = Math.min(r.width / vw, r.height / vh) || 1;
  const w = vw * s;
  const h = vh * s;
  const clamp = (n: number) => Math.min(1, Math.max(0, n));
  return { x: clamp((cx - r.left - (r.width - w) / 2) / w), y: clamp((cy - r.top - (r.height - h) / 2) / h) };
}

// botões do controle no "mapeamento padrão" do navegador → bits do XInput (controle de Xbox).
// O 16 (botão central) fica de fora: no Windows ele abre a Game Bar.
const PAD_BITS: [number, number][] = [
  [0, 0x1000], // A
  [1, 0x2000], // B
  [2, 0x4000], // X
  [3, 0x8000], // Y
  [4, 0x0100], // LB
  [5, 0x0200], // RB
  [8, 0x0020], // Back
  [9, 0x0010], // Start
  [10, 0x0040], // L3
  [11, 0x0080], // R3
  [12, 0x0001], // cima
  [13, 0x0002], // baixo
  [14, 0x0004], // esquerda
  [15, 0x0008], // direita
];

/** O estado do controle do navegador no formato do XInput (eixo Y para cima é positivo lá). */
export function padState(g: { buttons: readonly { pressed: boolean; value: number }[]; axes: readonly number[] }): PadEvent {
  let b = 0;
  for (const [i, bit] of PAD_BITS) if (g.buttons[i]?.pressed) b |= bit;
  const stick = (v = 0, invert = false) => {
    const x = Math.abs(v) < 0.08 ? 0 : v; // zona morta: controle parado não "anda" sozinho
    return Math.max(-32768, Math.min(32767, Math.round((invert ? -x : x) * 32767))) || 0; // sem -0
  };
  const trig = (i: number) => Math.round(Math.min(1, Math.max(0, g.buttons[i]?.value ?? 0)) * 255);
  return { t: "g", b, lt: trig(6), rt: trig(7), lx: stick(g.axes[0]), ly: stick(g.axes[1], true), rx: stick(g.axes[2]), ry: stick(g.axes[3], true) };
}

export const NEUTRAL_PAD: PadEvent = { t: "g", b: 0, lt: 0, rt: 0, lx: 0, ly: 0, rx: 0, ry: 0 };

/** O pedido do controle ainda vale depois da confirmação do Windows? Qualquer "não" desfaz a liberação. */
export function grantStillValid(c: { gen: number; genNow: number; sameRoom: boolean; sharing: boolean; present: boolean; stillAsked: boolean }): boolean {
  return c.gen === c.genNow && c.sameRoom && c.sharing && c.present && c.stillAsked;
}

/** Um "cancela" só vale de quem pediu ou de quem está jogando: os outros não atrapalham o pedido alheio. */
export function cancelApplies(sender: string, askers: readonly string[], playing: string | null): boolean {
  return askers.includes(sender) || playing === sender;
}
