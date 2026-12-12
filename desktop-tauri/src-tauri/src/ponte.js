// Ponte entre o site e o app de Windows (Tauri). O site só conversa com `window.cdgDesktop`,
// igual ao app antigo em Electron, então nada muda no site.
// Só vale dentro do site da turma: em qualquer outra página nada disso existe.
(() => {
  if (location.origin !== "__ORIGEM__") return;
  const T = () => window.__TAURI__;
  const inv = (cmd, args) => T().core.invoke(cmd, args);
  // devolve "parar de ouvir" na hora, mesmo que o Tauri responda depois
  const on = (evento, cb) => {
    let off = null;
    let morto = false;
    T()
      .event.listen(evento, (e) => cb(e.payload))
      .then((u) => (morto ? u() : (off = u)))
      .catch(() => {});
    return () => {
      morto = true;
      if (off) off();
    };
  };

  Object.defineProperty(window, "cdgDesktop", {
    configurable: false,
    value: Object.freeze({
      app: "windows",
      version: "tauri",
      appVersion: "__VERSAO__",
      checkUpdate: () => inv("cdg_check_update"),
      update: () => inv("cdg_update"),
      onUpdateProgress: (cb) => on("cdg:update-progress", cb),
      // jogo aberto no PC (só o nome do jogo reconhecido)
      onGame: (cb) => {
        const off = on("cdg:game", cb);
        inv("cdg_game_now").then(cb, () => {});
        return off;
      },
      // música tocando no PC (título, artista e nome do app). Só no Windows, que tem a sessão de mídia;
      // no resto o site nem mostra a opção (o Spotify ligado pela conta continua valendo).
      onMusic: /Windows/.test(navigator.userAgent)
        ? (cb) => {
            const off = on("cdg:music", cb);
            inv("cdg_music_now").then(cb, () => {});
            return off;
          }
        : undefined,
      // status automático: { cheia: tela cheia de outro programa, parado: segundos sem mexer no PC }.
      // Só existe no Windows: no Linux e no Mac o app não sabe isso, e o site usa o próprio jeito (mexer na página).
      onActivity: /Windows/.test(navigator.userAgent) ? (cb) => on("cdg:activity", cb) : undefined,
      gameCandidates: () => inv("cdg_game_candidates"),
      customGames: (list) => inv("cdg_game_custom", { list: list === undefined ? null : list }),
      // abrir com o Windows, abrir escondido e continuar em segundo plano ao fechar
      appPrefs: (patch) => inv("cdg_app_prefs", { patch: patch === undefined ? null : patch }),
      onTray: (cb) => on("cdg:tray", cb),
      onClip: (cb) => on("cdg:clip", () => cb()),
      // passar o controle: quem transmite libera (o app confirma numa janela do Windows) e repassa os comandos
      controleIniciar: (quem) => inv("cdg_controle_iniciar", { quem: String(quem ?? "") }),
      controleEvento: (ev) => inv("cdg_controle_evento", { ev }),
      controleParar: (motivo) => inv("cdg_controle_parar", { motivo: motivo ?? null }),
      onControleParou: (cb) => on("cdg:controle-parou", cb),
    }),
  });

  // Notificações do site viram notificações do Windows com o nome e o ícone do app
  class Aviso {
    static get permission() {
      return "granted";
    }
    static requestPermission(cb) {
      if (typeof cb === "function") cb("granted");
      return Promise.resolve("granted");
    }
    constructor(title, opts = {}) {
      this.title = String(title ?? "");
      this.body = String(opts.body ?? "");
      this.onclick = null;
      this.onclose = null;
      this.onerror = null;
      this.onshow = null;
      inv("cdg_notify", { title: this.title, body: this.body }).catch(() => {});
    }
    close() {}
    addEventListener() {}
    removeEventListener() {}
  }
  try {
    Object.defineProperty(window, "Notification", { configurable: true, writable: true, value: Aviso });
  } catch {
    /* fica a do navegador */
  }

  // F5 recarrega, F11 tela cheia, Ctrl+Shift+I ferramentas (para ajudar a achar problema)
  window.addEventListener(
    "keydown",
    (e) => {
      // jogando no PC de outra pessoa: F5/F11 vão para o jogo, não para esta janela
      if (document.documentElement.dataset.cdgControle === "1") return;
      if (e.key === "F5") {
        e.preventDefault();
        location.reload();
      } else if (e.key === "F11") {
        e.preventDefault();
        inv("cdg_fullscreen").catch(() => {});
      } else if (e.ctrlKey && e.shiftKey && (e.key === "I" || e.key === "i")) {
        e.preventDefault();
        inv("cdg_devtools").catch(() => {});
      }
    },
    true,
  );
})();
