// Enquanto uma tela ao vivo está no palco, o que é enfeite descansa: cada coisa que se mexe por cima
// ou em volta do vídeo obriga o PC a montar a janela inteira de novo a cada quadro.
let n = 0;

export const isWatching = () => typeof document !== "undefined" && document.documentElement.dataset.assistindo === "1";

/** Chame ao abrir uma live; devolve a função que desfaz. */
export function watchLive(): () => void {
  n++;
  document.documentElement.dataset.assistindo = "1";
  let done = false;
  return () => {
    if (done) return;
    done = true;
    if (--n === 0) delete document.documentElement.dataset.assistindo;
  };
}

/** Avisa quando a janela perde/ganha o foco ou uma live abre/fecha (data-longe e data-assistindo). */
export function onCalmChange(fn: () => void): () => void {
  const o = new MutationObserver(fn);
  o.observe(document.documentElement, { attributes: true, attributeFilter: ["data-longe", "data-assistindo"] });
  return () => o.disconnect();
}
