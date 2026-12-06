import { isPhone } from "./aparencia";

export type ShareResult = "shared" | "copied" | "cancelled" | "failed";

/** Manda um link para a turma. No celular abre o compartilhar do sistema (WhatsApp e cia.); no PC copia,
 *  porque a janela de compartilhar do Windows atrapalha mais do que ajuda. */
export async function shareLink(url: string, title?: string): Promise<ShareResult> {
  if (isPhone() && typeof navigator.share === "function") {
    try {
      await navigator.share({ title, url });
      return "shared";
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return "cancelled";
      // sem permissão para compartilhar: cai no copiar
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    return "copied";
  } catch {
    return "failed";
  }
}
