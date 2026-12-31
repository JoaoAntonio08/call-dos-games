"use client";

// Mostra a cena de um evento (lib/cenas.ts). O desenho vira uma imagem só: o navegador pinta uma vez e guarda,
// em vez de manter milhares de formas na página. O código das cenas só é baixado quando uma vai aparecer.
import { useEffect, useState } from "react";
import type { SceneId } from "@/lib/efeitos";

export function useCena(id: SceneId | undefined, w: number, h: number): string {
  const [made, setMade] = useState<{ key: string; url: string } | null>(null);
  const key = id && w > 0 ? `${id}-${w}x${h}` : "";
  useEffect(() => {
    if (!key || !id) return;
    let url = "";
    let gone = false;
    import("@/lib/cenas")
      .then(({ drawScene }) => {
        if (gone) return;
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${drawScene(id, w, h, "c")}</svg>`;
        url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
        setMade({ key, url });
      })
      .catch(() => {
        /* sem a arte, fica a cor do evento */
      });
    return () => {
      gone = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [key, id, w, h]);
  return made && made.key === key ? made.url : "";
}
