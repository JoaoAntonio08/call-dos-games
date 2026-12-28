// "Longe": a janela perdeu o foco (a pessoa foi jogar, por exemplo). Os enfeites param até ela voltar,
// para o app não gastar o PC à toa. O CSS lê html[data-longe]; os efeitos em canvas leem isAway().

export const isAway = () => typeof document !== "undefined" && document.documentElement.dataset.longe === "1";

export function watchAway(): () => void {
  const root = document.documentElement;
  let t = 0;
  const check = () => {
    // clicar num vídeo do YouTube também dá "blur", mas o documento continua com o foco
    if (document.hidden || !document.hasFocus()) root.dataset.longe = "1";
    else delete root.dataset.longe;
  };
  const later = () => {
    window.clearTimeout(t);
    t = window.setTimeout(check, 50);
  };
  check();
  window.addEventListener("focus", later);
  window.addEventListener("blur", later);
  document.addEventListener("visibilitychange", later);
  return () => {
    window.clearTimeout(t);
    window.removeEventListener("focus", later);
    window.removeEventListener("blur", later);
    document.removeEventListener("visibilitychange", later);
    delete root.dataset.longe;
  };
}
