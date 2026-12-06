// Fundo do chat com uma imagem da própria pessoa. Fica só neste aparelho (localStorage): nada vai para o servidor,
// e a imagem não entra no tema que a Loja publica. Antes de guardar, a imagem é reduzida e recomprimida,
// para caber no armazenamento do navegador e para que só fique guardada uma imagem que o próprio app gerou.

/** Tipos aceitos na escolha do arquivo. */
export const WALL_IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;
/** Tamanho máximo do arquivo escolhido (antes de reduzir). */
export const WALL_IMAGE_MAX_BYTES = 10 * 1024 * 1024;
/** Maior lado da imagem guardada, em pixels. */
export const WALL_IMAGE_MAX_SIDE = 1920;
/** Tamanho máximo do texto guardado (o navegador costuma dar uns 5 milhões de caracteres para o site todo). */
export const WALL_IMAGE_MAX_CHARS = 1_500_000;
/** Quanto a imagem é escurecida para o texto continuar legível (0 a 1). */
export const WALL_DIM_MIN = 0.2;
export const WALL_DIM_MAX = 0.85;
export const WALL_DIM_DEFAULT = 0.55;

/** Confere o arquivo escolhido. Devolve o motivo da recusa, ou "" se estiver tudo certo. */
export function checkWallImage(file: { type: string; size: number }): string {
  if (!(WALL_IMAGE_TYPES as readonly string[]).includes(file.type)) return "Escolha uma imagem PNG, JPG ou WebP.";
  if (file.size <= 0) return "Essa imagem está vazia.";
  if (file.size > WALL_IMAGE_MAX_BYTES) return "A imagem passa de 10 MB. Escolha uma menor.";
  return "";
}

/** Tamanho final mantendo a proporção, com o maior lado no máximo em `max`. */
export function fitSize(w: number, h: number, max = WALL_IMAGE_MAX_SIDE): { w: number; h: number } {
  if (!(w > 0) || !(h > 0)) return { w: 0, h: 0 };
  const k = Math.min(1, max / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}

const DATA_URL = /^data:image\/(?:webp|jpeg|png);base64,[A-Za-z0-9+/]+={0,2}$/;

/** Só aceita o que o próprio app gera: data URL de imagem em base64 (sem aspas nem parênteses, seguro dentro de url()). */
export function isWallImage(v: unknown): v is string {
  return typeof v === "string" && v.length <= WALL_IMAGE_MAX_CHARS && DATA_URL.test(v);
}

export function cleanDim(v: unknown): number {
  const n = typeof v === "number" && Number.isFinite(v) ? v : WALL_DIM_DEFAULT;
  return Math.min(WALL_DIM_MAX, Math.max(WALL_DIM_MIN, Math.round(n * 100) / 100));
}

/** O estilo do fundo com a imagem: escurecida por cima e parada enquanto a conversa rola. */
export function wallImageStyle(src: string, dim: number): Record<string, string> {
  if (!isWallImage(src)) return {};
  const d = cleanDim(dim);
  return {
    backgroundColor: "#111214",
    backgroundImage: `linear-gradient(rgba(10,10,12,${d}), rgba(10,10,12,${d})), url("${src}")`,
    backgroundSize: "cover",
    backgroundPosition: "center",
    backgroundRepeat: "no-repeat",
    backgroundAttachment: "scroll",
  };
}

/** Lê o arquivo, reduz e recomprime no navegador. Rejeita com uma frase curta para mostrar à pessoa. */
export async function prepareWallImage(file: File): Promise<string> {
  const bad = checkWallImage(file);
  if (bad) throw new Error(bad);
  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(file);
  } catch {
    throw new Error("Não deu para abrir essa imagem.");
  }
  try {
    for (const [side, q] of [
      [WALL_IMAGE_MAX_SIDE, 0.82],
      [1280, 0.72],
      [960, 0.6],
    ] as const) {
      const { w, h } = fitSize(bmp.width, bmp.height, side);
      if (!w) break;
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) break;
      ctx.drawImage(bmp, 0, 0, w, h);
      let url = canvas.toDataURL("image/webp", q);
      // navegador sem WebP devolve PNG: troca por JPEG, que fica bem menor
      if (!url.startsWith("data:image/webp")) url = canvas.toDataURL("image/jpeg", q);
      if (isWallImage(url)) return url;
    }
  } finally {
    bmp.close();
  }
  throw new Error("Não deu para preparar essa imagem. Tente outra.");
}
