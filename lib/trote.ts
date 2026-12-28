// 1º de abril: os nomes do servidor aparecem trocados, só na tela de quem olha. Aqui fica só a conta (sem React).

function hash(text: string): number {
  let h = 2166136261;
  for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 2246822519) >>> 0;
  return (h ^ (h >>> 13)) >>> 0;
}

/** Quem aparece com o nome de quem. Cada nome é usado uma vez, ninguém fica com o próprio e a troca não muda durante o dia. */
export function swapNames(ids: string[], seed: string): Map<string, string> {
  const order = [...new Set(ids)].map((id) => [hash(`${seed}|${id}`), id] as const).sort((a, b) => a[0] - b[0] || (a[1] < b[1] ? -1 : 1));
  if (order.length < 2) return new Map();
  return new Map(order.map(([, id], i) => [id, order[(i + 1) % order.length][1]]));
}
