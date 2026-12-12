// App de Windows do Call dos Games, em Rust (Tauri): uma janela leve que abre o site publicado.
// Como o conteúdo vem do site, o app se atualiza sozinho sempre que o site é republicado.
// Só esta casca (bandeja, jogos abertos, abrir com o Windows) precisa de instalador novo.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod controle;
mod jogos;
mod musica;
mod lojas;

use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashSet};
use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering::SeqCst};
use std::sync::Mutex;
use std::time::Duration;
use sysinfo::{ProcessRefreshKind, ProcessesToUpdate, System, UpdateKind};
use tauri::ipc::CapabilityBuilder;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::webview::{DownloadEvent, NewWindowFeatures, NewWindowResponse, PermissionKind, PermissionResponse};
use tauri::window::Color;
use tauri::{AppHandle, Emitter, Manager, Url, Webview, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent, Wry};
use tauri_plugin_autostart::ManagerExt as _;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};
use tauri_plugin_notification::NotificationExt;
use tauri_plugin_opener::OpenerExt;
use tauri_plugin_updater::UpdaterExt;

/// O manifesto é fixo; a assinatura do artefato é conferida pelo plugin antes da instalação.
const UPDATE_MANIFEST: &str = "https://github.com/JoaoAntonio08/call-dos-games/releases/download/desktop-latest/latest.json";

#[cfg(test)]
mod updater_channel_tests {
    use super::UPDATE_MANIFEST;

    #[test]
    fn desktop_uses_its_own_release_channel() {
        assert!(UPDATE_MANIFEST.ends_with("/releases/download/desktop-latest/latest.json"));
    }
}

#[cfg(test)]
mod download_tests {
    use super::download_do_projeto;
    use tauri::Url;

    fn ok(u: &str) -> bool {
        download_do_projeto(&Url::parse(u).unwrap())
    }

    #[test]
    fn so_os_arquivos_das_versoes_do_projeto() {
        assert!(ok("https://github.com/JoaoAntonio08/call-dos-games/releases/latest/download/Call-dos-Games-Windows-2.1.1.exe"));
        assert!(ok("https://release-assets.githubusercontent.com/github-production-release-asset/1/abc?x=1"));
        assert!(!ok("https://github.com/JoaoAntonio08/call-dos-games"));
        assert!(!ok("https://github.com/outra-pessoa/repo/releases/latest/download/x.exe"));
        assert!(!ok("http://github.com/JoaoAntonio08/call-dos-games/releases/latest/download/x.exe"));
        assert!(!ok("https://evil.example/JoaoAntonio08/call-dos-games/releases/latest/download/x.exe"));
    }
}

#[cfg(test)]
mod iframe_tests {
    use super::iframe_liberado;
    use tauri::Url;

    fn ok(u: &str) -> bool {
        iframe_liberado(&Url::parse(u).unwrap())
    }

    #[test]
    fn so_https_porta_padrao_e_caminhos_do_site() {
        assert!(ok("https://accounts.google.com/gsi/button?x=1"));
        assert!(ok("https://www.youtube-nocookie.com/embed/abc"));
        assert!(!ok("http://accounts.google.com/gsi/button"));
        assert!(!ok("https://accounts.google.com:8443/gsi/button"));
        assert!(!ok("https://accounts.google.com/o/oauth2/auth"));
        assert!(!ok("https://www.youtube.com/watch?v=abc"));
        assert!(!ok("https://evil.example/embed/abc"));
    }
}

/// O build tem a chave pública das atualizações assinadas (só o do Windows, por enquanto).
fn updater_ready() -> bool {
    option_env!("CDG_UPDATER_PUBKEY").is_some_and(|key| !key.trim().is_empty())
}

fn updater(app: &AppHandle) -> Result<tauri_plugin_updater::Updater, String> {
    let pubkey = option_env!("CDG_UPDATER_PUBKEY")
        .filter(|key| !key.trim().is_empty())
        .ok_or("Atualizações assinadas ainda não foram configuradas.")?;
    let endpoint = Url::parse(UPDATE_MANIFEST).map_err(|_| "Endpoint de atualização inválido.")?;
    app.updater_builder()
        .pubkey(pubkey)
        .endpoints(vec![endpoint]).map_err(|_| "Endpoint de atualização inválido.")?
        .timeout(Duration::from_secs(30))
        .build().map_err(|_| "Falha ao configurar o atualizador.".into())
}

#[cfg(windows)]
fn confirmar_atualizacao(versao: &str) -> bool {
    use windows_sys::Win32::UI::WindowsAndMessaging::{MessageBoxW, IDYES, MB_DEFBUTTON2, MB_ICONQUESTION, MB_SETFOREGROUND, MB_TOPMOST, MB_YESNO};
    let titulo: Vec<u16> = "Call dos Games — atualização assinada\0".encode_utf16().collect();
    let mensagem: Vec<u16> = format!("Instalar a versão {versao} e reiniciar o aplicativo?\0").encode_utf16().collect();
    // na frente de tudo: a tela de "atualização obrigatória" cobre o app inteiro e escondia esta pergunta atrás dela
    unsafe {
        MessageBoxW(
            std::ptr::null_mut(),
            mensagem.as_ptr(),
            titulo.as_ptr(),
            MB_YESNO | MB_ICONQUESTION | MB_DEFBUTTON2 | MB_TOPMOST | MB_SETFOREGROUND,
        ) == IDYES
    }
}

#[cfg(not(windows))]
fn confirmar_atualizacao(_versao: &str) -> bool { false }

/// Só baixa instalador das versões publicadas do projeto no GitHub.
/// Login com Google abre na janelinha do próprio Google; o resto de fora vai para o navegador.
const POPUP_HOSTS: &[&str] = &["accounts.google.com"];

/// Iframes que o site usa: o botão de login do Google e o player do YouTube.
/// No Linux o WebKitGTK manda a navegação de cada iframe para o `navegar`, como se fosse a janela.
const EMBED_HOSTS: &[&str] = &["accounts.google.com", "www.youtube.com", "youtube.com", "www.youtube-nocookie.com", "youtube-nocookie.com"];

/* ------------------------------------------------------------------ preferências e estado */

/// startup: abrir junto com o Windows; hidden: nesse caso, abrir só na bandeja;
/// background: o X esconde a janela e a call continua (fecha de vez pela bandeja)
#[derive(Clone, Serialize, Deserialize)]
#[serde(default)]
struct Prefs {
    startup: bool,
    hidden: bool,
    background: bool,
}
impl Default for Prefs {
    fn default() -> Self {
        Self { startup: false, hidden: false, background: true }
    }
}

#[derive(Serialize, Deserialize, Default)]
#[serde(default)]
struct Janela {
    x: Option<f64>,
    y: Option<f64>,
    width: Option<f64>,
    height: Option<f64>,
    maximized: bool,
}

#[derive(Serialize)]
struct Meu {
    exe: String,
    name: String,
}

#[derive(Serialize)]
struct Candidato {
    exe: String,
    title: String,
}

struct Estado {
    site: Url,
    origem: String,
    dir: PathBuf,
    prefs: Mutex<Prefs>,
    meus: Mutex<BTreeMap<String, String>>,
    jogo: Mutex<Option<String>>,
    musica: Mutex<Option<musica::Tocando>>,
    /// true quando a pessoa mandou fechar de vez (bandeja, atualização)
    fechando: AtomicBool,
    avisou_bandeja: AtomicBool,
    atualizando: AtomicBool,
}

impl Estado {
    fn arquivo(&self, nome: &str) -> PathBuf {
        self.dir.join(nome)
    }
    fn do_site(&self, url: &Url) -> bool {
        url.origin().ascii_serialization() == self.origem
    }
}

fn ler<T: for<'de> Deserialize<'de> + Default>(p: &PathBuf) -> T {
    fs::read_to_string(p).ok().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default()
}

fn gravar<T: Serialize>(p: &PathBuf, v: &T) {
    if let Ok(s) = serde_json::to_string(v) {
        let _ = fs::write(p, s);
    }
}

/// Quem já usava o app antigo (Electron) mantém as opções, os jogos adicionados e o tamanho da janela.
fn trazer_do_app_antigo(dir: &PathBuf) {
    let Some(appdata) = std::env::var_os("APPDATA") else { return };
    let antigo = PathBuf::from(appdata).join("Call dos Games");
    for nome in ["app.json", "jogos-meus.json", "janela.json"] {
        let novo = dir.join(nome);
        if !novo.exists() {
            let _ = fs::copy(antigo.join(nome), novo);
        }
    }
}

/// Chamadas do site só valem vindas do próprio site da turma.
fn so_do_site(wv: &Webview, e: &Estado) -> Result<(), String> {
    match wv.url() {
        Ok(u) if e.do_site(&u) => Ok(()),
        _ => Err("origem".into()),
    }
}

/* ------------------------------------------------------------------ janela */

fn mostrar(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

fn guardar_janela(w: &WebviewWindow, e: &Estado) {
    let mut j: Janela = ler(&e.arquivo("janela.json"));
    j.maximized = w.is_maximized().unwrap_or(false);
    if !j.maximized && !w.is_minimized().unwrap_or(false) {
        if let (Ok(f), Ok(p), Ok(s)) = (w.scale_factor(), w.outer_position(), w.inner_size()) {
            let p = p.to_logical::<f64>(f);
            let s = s.to_logical::<f64>(f);
            j.x = Some(p.x);
            j.y = Some(p.y);
            j.width = Some(s.width);
            j.height = Some(s.height);
        }
    }
    gravar(&e.arquivo("janela.json"), &j);
}

/// O canto da janela salva ainda cai em algum monitor? (monitor desligado: abre no meio da tela)
fn na_tela(app: &AppHandle, x: f64, y: f64) -> bool {
    app.available_monitors()
        .map(|ms| {
            ms.iter().any(|m| {
                let f = m.scale_factor();
                let p = m.position().to_logical::<f64>(f);
                let s = m.size().to_logical::<f64>(f);
                x + 60.0 >= p.x && x <= p.x + s.width - 60.0 && y + 10.0 >= p.y && y <= p.y + s.height - 60.0
            })
        })
        .unwrap_or(false)
}

fn fechar_de_vez(app: &AppHandle) {
    let e = app.state::<Estado>();
    e.fechando.store(true, SeqCst);
    if let Some(w) = app.get_webview_window("main") {
        guardar_janela(&w, &e);
    }
    app.exit(0);
}

/// Navegação na janela principal: só o site da turma; o resto abre no navegador.
fn navegar(app: &AppHandle, url: &Url) -> bool {
    if matches!(url.scheme(), "tauri" | "about" | "data" | "blob") || url.host_str() == Some("tauri.localhost") {
        return true;
    }
    if app.state::<Estado>().do_site(url) {
        return true;
    }
    // instalador do próprio projeto: baixa aqui mesmo (o on_download põe em Downloads e mostra a pasta)
    if download_do_projeto(url) {
        return true;
    }
    if matches!(url.scheme(), "http" | "https") {
        if cfg!(target_os = "linux") {
            // aqui não dá para saber se é a janela ou um iframe (anúncio dentro do player, por exemplo):
            // libera os iframes do site e nega o resto sem abrir o navegador; links de fora vão pelo nova_janela
            return iframe_liberado(url);
        }
        let _ = app.opener().open_url(url.as_str(), None::<&str>);
    }
    false
}

/// Arquivo publicado nas versões do projeto no GitHub (e o redirecionamento para onde ele fica guardado).
/// Antes ia para o navegador, que abria e fechava sem o download aparecer; agora o app baixa sozinho.
fn download_do_projeto(url: &Url) -> bool {
    if url.scheme() != "https" || url.port().is_some_and(|p| p != 443) {
        return false;
    }
    let caminho = url.path();
    match url.host_str() {
        Some("github.com") => caminho.starts_with("/JoaoAntonio08/call-dos-games/releases/") && caminho.contains("/download/"),
        Some("objects.githubusercontent.com" | "release-assets.githubusercontent.com") => caminho.starts_with("/github-production-release-asset"),
        _ => false,
    }
}

/// Avisa o site (que mostra "Baixando…" / "Baixou") — versões antigas do site só ignoram.
fn avisar_download(app: &AppHandle, evento: &str, nome: &str) {
    let nome = serde_json::to_string(nome).unwrap_or_default();
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.eval(format!("window.dispatchEvent(new CustomEvent({evento:?}, {{ detail: {nome} }}))"));
    }
}

/// Downloads da janela principal (instalador, anexo do chat, "baixar meus dados"): vão para a pasta
/// Downloads de sempre, o site avisa, e no fim a pasta abre com o arquivo marcado.
fn baixando(app: &AppHandle, evento: DownloadEvent<'_>) -> bool {
    match evento {
        DownloadEvent::Requested { destination, .. } => {
            let nome = destination.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
            avisar_download(app, "cdg:baixando", &nome);
        }
        DownloadEvent::Finished { path, success, .. } => match path.filter(|_| success) {
            Some(p) => {
                avisar_download(app, "cdg:baixou", &p.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default());
                let _ = tauri_plugin_opener::reveal_item_in_dir(&p);
            }
            None => avisar_download(app, "cdg:baixou", ""),
        },
        _ => {}
    }
    true
}

/// Iframe que o site pode carregar no Linux: só HTTPS na porta padrão, e só os caminhos que o site usa
/// (o botão do Google em /gsi/ e o player do YouTube em /embed/).
fn iframe_liberado(url: &Url) -> bool {
    if url.scheme() != "https" || url.port().is_some_and(|p| p != 443) {
        return false;
    }
    let Some(host) = url.host_str() else { return false };
    if !EMBED_HOSTS.contains(&host) {
        return false;
    }
    let caminho = url.path();
    if host == "accounts.google.com" {
        caminho.starts_with("/gsi/")
    } else {
        caminho.starts_with("/embed/")
    }
}

/// window.open e links em nova aba.
fn nova_janela(app: &AppHandle, url: Url, recursos: NewWindowFeatures) -> NewWindowResponse<Wry> {
    // login do Google (a janelinha começa em branco e depois vai para o Google)
    if url.as_str() == "about:blank" || url.host_str().is_some_and(|h| POPUP_HOSTS.contains(&h)) {
        return janela_do_google(app, url, recursos);
    }
    if app.state::<Estado>().do_site(&url) {
        // o site pede o navegador de propósito (call no Linux sem WebRTC, por exemplo)
        if url.query_pairs().any(|(k, v)| k == "navegador" && v == "1") {
            let _ = app.opener().open_url(url.as_str(), None::<&str>);
            return NewWindowResponse::Deny;
        }
        if url.path() == "/app" || url.path().starts_with("/app/") {
            // navega dentro do site já aberto: recarregar a janela derrubaria a call
            let mut caminho = url.path().to_string();
            if let Some(q) = url.query() {
                caminho.push('?');
                caminho.push_str(q);
            }
            if let Some(f) = url.fragment() {
                caminho.push('#');
                caminho.push_str(f);
            }
            let caminho = serde_json::to_string(&caminho).unwrap_or_default();
            let completo = serde_json::to_string(url.as_str()).unwrap_or_default();
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.eval(format!("window.__cdgOpen ? window.__cdgOpen({caminho}) : location.assign({completo})"));
            }
            mostrar(app);
            return NewWindowResponse::Deny;
        }
        // convite e outras páginas do site: janelinha separada, a principal (com a call) fica como está
        return NewWindowResponse::Allow;
    }
    if matches!(url.scheme(), "http" | "https") {
        let _ = app.opener().open_url(url.as_str(), None::<&str>);
    }
    NewWindowResponse::Deny
}

/// No Windows e no macOS a janelinha do Google abre pelo caminho padrão do sistema.
#[cfg(not(target_os = "linux"))]
fn janela_do_google(_app: &AppHandle, _url: Url, _recursos: NewWindowFeatures) -> NewWindowResponse<Wry> {
    NewWindowResponse::Allow
}

/// No Linux o caminho padrão cria uma janela GTK solta: ao fechar sem terminar o login, o foco do teclado
/// não voltava para a janela principal e os campos de e-mail e senha paravam de responder. Aqui o próprio app
/// cria a janelinha, deixa ela navegar só pelo Google e, quando ela fecha, devolve o foco à janela principal.
#[cfg(target_os = "linux")]
fn janela_do_google(app: &AppHandle, url: Url, recursos: NewWindowFeatures) -> NewWindowResponse<Wry> {
    use std::sync::atomic::AtomicU32;
    static CONTADOR: AtomicU32 = AtomicU32::new(0);
    let nome = format!("google-{}", CONTADOR.fetch_add(1, SeqCst));
    let h = app.clone();
    let janela = WebviewWindowBuilder::new(app, &nome, WebviewUrl::External(url))
        .window_features(recursos)
        .title("Entrar com o Google")
        .inner_size(480.0, 640.0)
        .on_navigation(|u| {
            u.as_str() == "about:blank"
                || (u.scheme() == "https"
                    && u.host_str().is_some_and(|h| h == "google.com" || h.ends_with(".google.com") || h.ends_with(".gstatic.com")))
        })
        .build();
    match janela {
        Ok(w) => {
            w.on_window_event(move |e| {
                if let WindowEvent::Destroyed = e {
                    if let Some(m) = h.get_webview_window("main") {
                        let _ = m.set_focus();
                        let _ = m.eval("window.dispatchEvent(new Event('cdg-google-fechou'))");
                    }
                }
            });
            NewWindowResponse::Create { window: w }
        }
        Err(_) => NewWindowResponse::Deny,
    }
}

fn criar_janela(app: &AppHandle, mostrar_agora: bool) -> tauri::Result<WebviewWindow> {
    let e = app.state::<Estado>();
    let j: Janela = ler(&e.arquivo("janela.json"));
    let ponte = include_str!("ponte.js")
        .replace("__ORIGEM__", &e.origem)
        .replace("__VERSAO__", env!("CARGO_PKG_VERSION"));
    let (h_nav, h_nova, h_baixa) = (app.clone(), app.clone(), app.clone());
    let origem = e.origem.clone();

    let mut b = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
        .title("Call dos Games")
        .inner_size(j.width.unwrap_or(1280.0).max(940.0), j.height.unwrap_or(800.0).max(560.0))
        .min_inner_size(940.0, 560.0)
        .background_color(Color(0x1f, 0x20, 0x23, 0xff))
        .visible(false)
        .initialization_script(ponte)
        .on_navigation(move |url| navegar(&h_nav, url))
        .on_new_window(move |url, recursos| nova_janela(&h_nova, url, recursos))
        .on_download(move |_, evento| baixando(&h_baixa, evento))
        // microfone, câmera, tela e notificações só para o site do app
        .on_permission_request(move |wv, tipo| {
            let do_site = wv.url().is_ok_and(|u| u.origin().ascii_serialization() == origem);
            let ok = matches!(
                tipo,
                PermissionKind::Microphone
                    | PermissionKind::Camera
                    | PermissionKind::DisplayCapture
                    | PermissionKind::Notifications
                    | PermissionKind::ClipboardRead
                    | PermissionKind::Autoplay
                    | PermissionKind::WindowManagement
            );
            if do_site && ok {
                PermissionResponse::Allow
            } else {
                PermissionResponse::Default
            }
        });
    // o painel de mídia do Windows (Win + volume) mostrava o título da música do YouTube, o que entregava a
    // resposta no "Adivinhe a música": o app não se registra mais nele. Os três primeiros são os padrões do Tauri.
    #[cfg(windows)]
    {
        b = b.additional_browser_args("--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection,HardwareMediaKeyHandling");
    }
    b = match (j.x, j.y) {
        (Some(x), Some(y)) if na_tela(app, x, y) => b.position(x, y),
        _ => b.center(),
    };
    let w = b.build()?;
    ligar_midia_linux(&w);
    if mostrar_agora {
        let _ = w.show();
        if j.maximized {
            let _ = w.maximize();
        }
    }
    Ok(w)
}

/// No Linux o WebKitGTK vem com WebRTC e captura de microfone/câmera desligados: sem isso a call não conecta.
/// (O áudio e o vídeo em si passam pelo GStreamer, que vai junto no AppImage e é dependência do .deb.)
#[cfg(target_os = "linux")]
fn ligar_midia_linux(w: &WebviewWindow) {
    let _ = w.with_webview(|wv| {
        use webkit2gtk::{SettingsExt, WebViewExt};
        if let Some(s) = WebViewExt::settings(&wv.inner()) {
            s.set_enable_webrtc(true);
            s.set_enable_media_stream(true);
            s.set_enable_mediasource(true);
            s.set_media_playback_requires_user_gesture(false);
        }
    });
}

#[cfg(not(target_os = "linux"))]
fn ligar_midia_linux(_w: &WebviewWindow) {}

/* ------------------------------------------------------------------ bandeja e avisos */

fn criar_bandeja(app: &AppHandle) -> tauri::Result<()> {
    let abrir = MenuItem::with_id(app, "abrir", "Abrir o Call dos Games", true, None::<&str>)?;
    let atualizar = MenuItem::with_id(app, "atualizar", "Verificar atualização assinada", true, None::<&str>)?;
    let sair_call = MenuItem::with_id(app, "sair-call", "Sair da call", true, None::<&str>)?;
    let linha = PredefinedMenuItem::separator(app)?;
    let fechar = MenuItem::with_id(app, "fechar", "Fechar de vez", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&abrir, &atualizar, &sair_call, &linha, &fechar])?;
    let mut t = TrayIconBuilder::with_id("bandeja")
        .tooltip("Call dos Games")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, ev| match ev.id().as_ref() {
            "abrir" => mostrar(app),
            "atualizar" => {
                let app = app.clone();
                tauri::async_runtime::spawn(async move {
                    match instalar_atualizacao(&app).await {
                        Ok(_) => (),
                        Err(e) => avisar(&app, "Atualização", &e),
                    }
                });
            }
            "sair-call" => {
                let _ = app.emit("cdg:tray", "leave");
            }
            "fechar" => fechar_de_vez(app),
            _ => {}
        })
        .on_tray_icon_event(|t, ev| match ev {
            TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. }
            | TrayIconEvent::DoubleClick { button: MouseButton::Left, .. } => mostrar(t.app_handle()),
            _ => {}
        });
    if let Some(icone) = app.default_window_icon() {
        t = t.icon(icone.clone());
    }
    t.build(app)?;
    Ok(())
}

fn avisar(app: &AppHandle, titulo: &str, texto: &str) {
    let _ = app.notification().builder().title(titulo).body(texto).show();
}

fn aplicar_inicio(app: &AppHandle, ligar: bool) {
    let al = app.autolaunch();
    // só mexe no registro quando muda de verdade
    if al.is_enabled().unwrap_or(false) != ligar {
        let _ = if ligar { al.enable() } else { al.disable() };
    }
}

/* ------------------------------------------------------------------ jogo aberto no PC */
// A cada 15 s olha a lista de programas abertos (só o nome) e avisa o site quando o jogo muda.
// Nada sai do PC além do nome do jogo reconhecido, e o site só manda se a pessoa deixar ligado.

fn nomes_abertos(sys: &mut System) -> HashSet<String> {
    sys.refresh_processes_specifics(ProcessesToUpdate::All, true, ProcessRefreshKind::nothing());
    sys.processes().values().map(|p| p.name().to_string_lossy().to_lowercase()).collect()
}

fn escanear(app: &AppHandle, sys: &mut System) {
    let abertos = nomes_abertos(sys);
    let e = app.state::<Estado>();
    // os jogos que a pessoa adicionou têm preferência sobre a lista pronta
    let achado = {
        let meus = e.meus.lock().unwrap();
        meus.iter().find(|(exe, _)| abertos.contains(*exe)).map(|(_, n)| n.clone())
    }
    .or_else(|| jogos::CONHECIDOS.iter().find(|(exe, _)| abertos.contains(*exe)).map(|(_, n)| n.to_string()))
    // fora das listas: qualquer jogo instalado pela Steam ou pela Epic, pela pasta de onde ele roda
    .or_else(|| {
        sys.refresh_processes_specifics(ProcessesToUpdate::All, false, ProcessRefreshKind::nothing().with_exe(UpdateKind::OnlyIfNotSet));
        lojas::jogo_aberto(sys.processes().values().filter_map(|p| p.exe()))
    });
    let mut atual = e.jogo.lock().unwrap();
    if *atual != achado {
        atual.clone_from(&achado);
        drop(atual);
        let _ = app.emit("cdg:game", achado);
    }
}

/* ------------------------------------------------------------------ música tocando no PC */
// A cada 10 s pergunta ao Windows o que está tocando e avisa o site quando muda.

#[cfg(windows)]
fn vigiar_musica(app: AppHandle) {
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_secs(5));
        loop {
            let agora = musica::agora();
            let e = app.state::<Estado>();
            let mut atual = e.musica.lock().unwrap();
            if *atual != agora {
                atual.clone_from(&agora);
                drop(atual);
                let _ = app.emit("cdg:music", agora);
            }
            std::thread::sleep(Duration::from_secs(10));
        }
    });
}

/* ------------------------------------------------------------------ status automático */
// A cada 5 s: há quanto tempo ninguém mexe no PC e se a janela da frente está em tela cheia.
// O site usa isso para "Ausente" e para "Não perturbe" enquanto um jogo ocupa a tela.

#[cfg(windows)]
#[derive(Clone, PartialEq, serde::Serialize)]
struct Atividade {
    cheia: bool,
    parado: u64,
}

#[cfg(windows)]
fn vigiar_atividade(app: AppHandle) {
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_secs(6));
        let mut antes: Option<(bool, u64)> = None;
        loop {
            let agora = Atividade { cheia: tela_cheia(), parado: segundos_parado() };
            // manda quando a tela cheia muda ou o tempo parado cruza um minuto (o site decide o resto)
            let chave = (agora.cheia, agora.parado / 60);
            if antes != Some(chave) {
                antes = Some(chave);
                let _ = app.emit("cdg:activity", agora);
            }
            std::thread::sleep(Duration::from_secs(5));
        }
    });
}

/// A janela da frente (de outro programa) cobre o monitor inteiro.
#[cfg(windows)]
fn tela_cheia() -> bool {
    use windows_sys::Win32::Foundation::RECT;
    use windows_sys::Win32::Graphics::Gdi::{GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTONEAREST};
    use windows_sys::Win32::UI::WindowsAndMessaging::{GetDesktopWindow, GetForegroundWindow, GetShellWindow, GetWindowRect, GetWindowThreadProcessId};
    unsafe {
        let h = GetForegroundWindow();
        if h.is_null() || h == GetShellWindow() || h == GetDesktopWindow() {
            return false;
        }
        let mut pid = 0u32;
        GetWindowThreadProcessId(h, &mut pid);
        if pid == std::process::id() {
            return false;
        }
        let mut r: RECT = std::mem::zeroed();
        if GetWindowRect(h, &mut r) == 0 {
            return false;
        }
        let mut info: MONITORINFO = std::mem::zeroed();
        info.cbSize = std::mem::size_of::<MONITORINFO>() as u32;
        if GetMonitorInfoW(MonitorFromWindow(h, MONITOR_DEFAULTTONEAREST), &mut info) == 0 {
            return false;
        }
        let m = info.rcMonitor;
        r.left <= m.left && r.top <= m.top && r.right >= m.right && r.bottom >= m.bottom
    }
}

/// Segundos desde o último toque no teclado ou no mouse (no PC inteiro).
#[cfg(windows)]
fn segundos_parado() -> u64 {
    use windows_sys::Win32::System::SystemInformation::GetTickCount;
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO};
    unsafe {
        let mut li = LASTINPUTINFO { cbSize: std::mem::size_of::<LASTINPUTINFO>() as u32, dwTime: 0 };
        if GetLastInputInfo(&mut li) == 0 {
            return 0;
        }
        u64::from(GetTickCount().wrapping_sub(li.dwTime)) / 1000
    }
}

fn vigiar_jogos(app: AppHandle) {
    std::thread::spawn(move || {
        let Ok(mut sys) = System::new() else { return };
        std::thread::sleep(Duration::from_secs(4));
        loop {
            escanear(&app, &mut sys);
            std::thread::sleep(Duration::from_secs(15));
        }
    });
}

/// No Linux e no Mac a lista de janelas fica vazia: a pessoa adiciona o jogo pelo nome do programa.
#[cfg(not(windows))]
fn janelas_abertas() -> Vec<(u32, String)> {
    Vec::new()
}

/// Janelas visíveis com título: (id do processo, título)
#[cfg(windows)]
fn janelas_abertas() -> Vec<(u32, String)> {
    use windows_sys::Win32::Foundation::{HWND, LPARAM};
    use windows_sys::Win32::UI::WindowsAndMessaging::{EnumWindows, GetWindowTextLengthW, GetWindowTextW, GetWindowThreadProcessId, IsWindowVisible};

    unsafe extern "system" fn cada(h: HWND, l: LPARAM) -> i32 {
        let lista = unsafe { &mut *(l as *mut Vec<(u32, String)>) };
        unsafe {
            if IsWindowVisible(h) == 0 {
                return 1;
            }
            let n = GetWindowTextLengthW(h);
            if n <= 0 {
                return 1;
            }
            let mut buf = vec![0u16; n as usize + 1];
            let lidos = GetWindowTextW(h, buf.as_mut_ptr(), buf.len() as i32).max(0) as usize;
            let mut pid = 0u32;
            GetWindowThreadProcessId(h, &mut pid);
            lista.push((pid, String::from_utf16_lossy(&buf[..lidos])));
        }
        1
    }
    let mut lista: Vec<(u32, String)> = Vec::new();
    unsafe {
        EnumWindows(Some(cada), &mut lista as *mut _ as LPARAM);
    }
    lista
}

/* ------------------------------------------------------------------ comandos que o site chama */

#[tauri::command]
fn cdg_site(estado: tauri::State<Estado>) -> String {
    estado.site.to_string()
}

#[tauri::command]
fn cdg_app_prefs(app: AppHandle, webview: Webview, estado: tauri::State<Estado>, patch: Option<serde_json::Value>) -> Result<Prefs, String> {
    so_do_site(&webview, &estado)?;
    let mut p = estado.prefs.lock().unwrap();
    if let Some(serde_json::Value::Object(m)) = patch {
        let b = |k: &str| m.get(k).and_then(|v| v.as_bool());
        if let Some(v) = b("startup") {
            p.startup = v;
        }
        if let Some(v) = b("hidden") {
            p.hidden = v;
        }
        if let Some(v) = b("background") {
            p.background = v;
        }
        gravar(&estado.arquivo("app.json"), &*p);
        aplicar_inicio(&app, p.startup);
    }
    Ok(p.clone())
}

#[tauri::command]
fn cdg_music_now(webview: Webview, estado: tauri::State<Estado>) -> Option<musica::Tocando> {
    so_do_site(&webview, &estado).ok()?;
    estado.musica.lock().unwrap().clone()
}

#[tauri::command]
fn cdg_game_now(webview: Webview, estado: tauri::State<Estado>) -> Option<String> {
    so_do_site(&webview, &estado).ok()?;
    estado.jogo.lock().unwrap().clone()
}

/// Janelas abertas agora, para a pessoa escolher um jogo que a lista não conhece.
#[tauri::command]
async fn cdg_game_candidates(webview: Webview, estado: tauri::State<'_, Estado>) -> Result<Vec<Candidato>, String> {
    so_do_site(&webview, &estado)?;
    let janelas = janelas_abertas();
    let Ok(mut sys) = System::new() else { return Ok(vec![]) };
    sys.refresh_processes_specifics(ProcessesToUpdate::All, true, ProcessRefreshKind::nothing());
    let eu = std::env::current_exe().ok().and_then(|p| p.file_name().map(|n| n.to_string_lossy().to_lowercase())).unwrap_or_default();
    let pular: HashSet<&str> = [
        "explorer.exe",
        "taskmgr.exe",
        "applicationframehost.exe",
        "textinputhost.exe",
        "systemsettings.exe",
        "searchhost.exe",
        "shellexperiencehost.exe",
        "startmenuexperiencehost.exe",
        "msedgewebview2.exe",
        eu.as_str(),
    ]
    .into_iter()
    .collect();
    let mut vistos = BTreeMap::new();
    for (pid, titulo) in janelas {
        let Some(proc_) = sys.process(sysinfo::Pid::from_u32(pid)) else { continue };
        let exe = proc_.name().to_string_lossy().to_lowercase();
        if !exe.ends_with(".exe") || pular.contains(exe.as_str()) || titulo.trim().is_empty() || vistos.contains_key(&exe) {
            continue;
        }
        let titulo: String = titulo.chars().take(120).collect();
        vistos.insert(exe.clone(), Candidato { exe, title: titulo });
    }
    let mut lista: Vec<Candidato> = vistos.into_values().collect();
    lista.sort_by_key(|c| c.title.to_lowercase());
    Ok(lista)
}

#[tauri::command]
fn cdg_game_custom(app: AppHandle, webview: Webview, estado: tauri::State<Estado>, list: Option<Vec<serde_json::Value>>) -> Result<Vec<Meu>, String> {
    so_do_site(&webview, &estado)?;
    if let Some(lista) = list {
        let mut novo = BTreeMap::new();
        for it in lista.iter().take(60) {
            let exe = it.get("exe").and_then(|v| v.as_str()).unwrap_or("").trim().to_lowercase();
            let nome: String = it.get("name").and_then(|v| v.as_str()).unwrap_or("").trim().chars().take(80).collect();
            let valido = exe.ends_with(".exe")
                && (5..=84).contains(&exe.chars().count())
                && !exe.contains(['\\', '/', ':', '*', '?', '"', '<', '>', '|']);
            if valido && !nome.is_empty() {
                novo.insert(exe, nome);
            }
        }
        gravar(&estado.arquivo("jogos-meus.json"), &novo);
        *estado.meus.lock().unwrap() = novo;
        // confere de novo na hora, sem esperar os 15 s
        std::thread::spawn(move || {
            if let Ok(mut sys) = System::new() {
                escanear(&app, &mut sys);
            }
        });
    }
    let meus = estado.meus.lock().unwrap();
    Ok(meus.iter().map(|(exe, name)| Meu { exe: exe.clone(), name: name.clone() }).collect())
}

#[tauri::command]
fn cdg_notify(app: AppHandle, webview: Webview, estado: tauri::State<Estado>, title: String, body: String) -> Result<(), String> {
    so_do_site(&webview, &estado)?;
    let titulo: String = title.chars().take(120).collect();
    let texto: String = body.chars().take(400).collect();
    // sem o som do Windows: o site toca o som que a pessoa escolheu nas Notificações (ou nenhum)
    let _ = app.notification().builder().title(titulo).body(texto).silent().show();
    Ok(())
}

#[tauri::command]
fn cdg_fullscreen(window: WebviewWindow) {
    let cheia = window.is_fullscreen().unwrap_or(false);
    let _ = window.set_fullscreen(!cheia);
}

#[tauri::command]
fn cdg_devtools(window: WebviewWindow) {
    if window.is_devtools_open() {
        window.close_devtools();
    } else {
        window.open_devtools();
    }
}

/* ------------------------------------------------------------------ atualização do próprio app */

#[tauri::command]
async fn cdg_check_update(app: AppHandle, webview: Webview) -> Result<Option<String>, String> {
    so_do_site(&webview, &app.state::<Estado>())?;
    let update = updater(&app)?
        .check().await.map_err(|_| "Falha ao consultar atualizações assinadas.")?;
    Ok(update.map(|item| item.version))
}

async fn instalar_atualizacao(app: &AppHandle) -> Result<String, String> {
    let state = app.state::<Estado>();
    if state.atualizando.swap(true, SeqCst) {
        return Err("Uma atualização já está em andamento.".into());
    }
    let result = async {
        let update = updater(&app)?
            .check().await.map_err(|_| "Falha ao consultar atualizações assinadas.")?
            .ok_or_else(|| "Nenhuma atualização disponível.".to_string())?;
        if !confirmar_atualizacao(&update.version) {
            return Err("Atualização cancelada pela pessoa usuária.".into());
        }
        let progress_app = app.clone();
        let mut downloaded = 0usize;
        update.download_and_install(
            move |chunk, total| {
                downloaded = downloaded.saturating_add(chunk);
                if let Some(total) = total.filter(|size| *size > 0) {
                    let _ = progress_app.emit("cdg:update-progress", (downloaded as f64 / total as f64).min(1.0));
                }
            },
            || {},
        ).await.map_err(|_| "Falha ao verificar ou instalar a atualização assinada.")?;
        Ok("instalando".to_string())
    }.await;
    state.atualizando.store(false, SeqCst);
    if result.is_ok() {
        app.restart();
    }
    result
}

#[tauri::command]
async fn cdg_update(app: AppHandle, webview: Webview) -> Result<String, String> {
    so_do_site(&webview, &app.state::<Estado>())?;
    instalar_atualizacao(&app).await
}

/* ------------------------------------------------------------------ passar o controle */
// Quem assiste à transmissão joga no PC de quem transmite (Windows ou Linux). O site só pede e repassa os
// comandos; as travas (confirmação do sistema, só com o jogo na frente, atalho para retomar, prazo) ficam aqui.

#[derive(Default)]
struct Controle(Mutex<Option<Sessao>>);

struct Sessao {
    id: u64,
    pids: Vec<u32>,
    hwnd: isize,
    ate: std::time::Instant,
    teclas: HashSet<String>,
    botoes: HashSet<u8>,
    /// jogo fora da frente: tudo já foi solto
    fora: bool,
    pad: Option<std::sync::mpsc::Sender<controle::Pad>>,
}

static SESSAO_ID: AtomicU64 = AtomicU64::new(0);

#[cfg(any(windows, target_os = "linux"))]
fn soltar_tudo(s: &mut Sessao) {
    use controle::plat;
    for c in s.teclas.drain() {
        if let Some((sc, ext)) = controle::scancode(&c) {
            plat::tecla(sc, ext, false);
        }
    }
    for b in s.botoes.drain() {
        plat::botao(s.hwnd, b, false);
    }
    if let Some(p) = &s.pad {
        let _ = p.send(controle::Pad::default());
    }
    plat::soltar_ponteiro();
}

#[cfg(not(any(windows, target_os = "linux")))]
fn soltar_tudo(s: &mut Sessao) {
    s.teclas.clear();
    s.botoes.clear();
}

/// Desliga os atalhos de retomar que o app pegou.
fn soltar_atalhos(app: &AppHandle) {
    let atalhos = app.global_shortcut();
    for a in controle::ATALHOS_PANICO {
        if atalhos.is_registered(*a) {
            let _ = atalhos.unregister(*a);
        }
    }
}

/// É um dos atalhos de retomar?
fn e_atalho_de_retomar(atalho: &Shortcut) -> bool {
    controle::ATALHOS_PANICO.iter().any(|a| a.parse::<Shortcut>().is_ok_and(|s| s.id() == atalho.id()))
}

/// Acaba a sessão (atalho, prazo, jogo fechado, quem joga devolveu ou quem transmite parou).
fn parar_controle(app: &AppHandle, motivo: &str) {
    let tirada = app.state::<Controle>().0.lock().unwrap().take();
    let Some(mut s) = tirada else { return };
    soltar_tudo(&mut s);
    drop(s); // fecha o canal: o controle virtual é desligado
    #[cfg(any(windows, target_os = "linux"))]
    controle::plat::fechar();
    soltar_atalhos(app);
    let _ = app.emit("cdg:controle-parou", motivo);
    if motivo == "atalho" {
        avisar(app, "Você retomou o controle", "Ninguém mais mexe no seu jogo.");
    }
}

#[cfg(any(windows, target_os = "linux"))]
fn vigiar_controle(app: AppHandle, id: u64) {
    use controle::plat;
    std::thread::spawn(move || loop {
        std::thread::sleep(Duration::from_millis(400));
        let motivo = {
            let ctl = app.state::<Controle>();
            let mut g = ctl.0.lock().unwrap();
            let Some(s) = g.as_mut().filter(|s| s.id == id) else { return };
            if std::time::Instant::now() >= s.ate {
                Some("prazo")
            } else if !plat::janela_existe(s.hwnd) {
                Some("jogo-fechou")
            } else {
                if !plat::jogo_na_frente(&s.pids) && !s.fora {
                    soltar_tudo(s);
                    s.fora = true;
                }
                None
            }
        };
        if let Some(m) = motivo {
            parar_controle(&app, m);
            return;
        }
    });
}

/// A confirmação numa janela do próprio sistema (o site não consegue apertar "Sim" por ninguém).
#[cfg(windows)]
fn confirmar_controle(_app: &AppHandle, jogo: &str, quem: &str, atalho: &str) -> bool {
    controle::win::confirmar(jogo, quem, atalho)
}

#[cfg(target_os = "linux")]
fn confirmar_controle(app: &AppHandle, jogo: &str, quem: &str, atalho: &str) -> bool {
    use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
    app.dialog()
        .message(controle::texto_confirmacao(jogo, quem, atalho))
        .title("Call dos Games — passar o controle")
        .kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::OkCancelCustom("Liberar".into(), "Agora não".into()))
        .blocking_show()
}

#[derive(Serialize)]
struct Liberado {
    jogo: String,
    pad: bool,
    /// o atalho de retomar que ficou valendo ("Ctrl+Shift+F12" ou um de reserva)
    atalho: String,
}

/// Quem transmite libera o controle do jogo aberto para `quem` (com confirmação do próprio sistema).
#[tauri::command]
async fn cdg_controle_iniciar(app: AppHandle, webview: Webview, quem: String) -> Result<Liberado, String> {
    so_do_site(&webview, &app.state::<Estado>())?;
    #[cfg(not(any(windows, target_os = "linux")))]
    {
        let _ = quem;
        Err("Passar o controle só funciona no app de Windows ou de Linux.".into())
    }
    #[cfg(any(windows, target_os = "linux"))]
    {
        use controle::plat;
        if app.state::<Controle>().0.lock().unwrap().is_some() {
            return Err("O controle já está com alguém. Retome antes.".into());
        }
        let quem = controle::nome_limpo(&quem);
        // qual jogo está aberto: os que a pessoa adicionou primeiro, depois a lista pronta
        let Ok(mut sys) = System::new() else { return Err("Não deu para ver os programas abertos.".into()) };
        let abertos = nomes_abertos(&mut sys);
        let aberto = |exe: &str| abertos.iter().any(|n| controle::mesmo_programa(n, exe));
        let achado = {
            let e = app.state::<Estado>();
            let meus = e.meus.lock().unwrap();
            meus.iter().find(|(exe, _)| aberto(exe)).map(|(x, n)| (x.clone(), n.clone()))
        }
        .or_else(|| jogos::CONHECIDOS.iter().find(|(exe, _)| aberto(exe)).map(|(x, n)| (x.to_string(), n.to_string())));
        let Some((exe, jogo)) = achado else {
            return Err("Abra o jogo primeiro: o app só libera o controle de um jogo que ele reconhece.".into());
        };
        if controle::BLOQUEADOS.contains(&exe.as_str()) {
            return Err(format!("{jogo} tem anti-cheat que pode banir a conta por comando vindo de outro PC. Esse não dá."));
        }
        let pids: Vec<u32> = sys
            .processes()
            .iter()
            .filter(|(_, p)| controle::mesmo_programa(&p.name().to_string_lossy().to_lowercase(), &exe))
            .map(|(pid, _)| pid.as_u32())
            .collect();
        let Some(hwnd) = plat::janela_do_jogo(&pids) else {
            return Err(format!("Não achei a janela do {jogo}. Deixe ele aberto, sem minimizar."));
        };
        // teclado e mouse virtuais antes da confirmação: no Linux, sem acesso ao uinput, já avisa como liberar
        plat::abrir()?;
        // sem um atalho de retomar funcionando, não libera. Outro programa (gravador, overlay da placa de vídeo)
        // pode ter pegado Ctrl+Shift+F12: aí vale o próximo atalho livre, e a confirmação já diz qual.
        let atalhos = app.global_shortcut();
        let Some(atalho) = controle::ATALHOS_PANICO.iter().copied().find(|a| atalhos.is_registered(*a) || atalhos.register(*a).is_ok()) else {
            plat::fechar();
            return Err("Os atalhos de retomar (Ctrl+Shift+F12 e os de reserva) estão todos ocupados por outros programas. Feche o gravador de tela ou o overlay da placa de vídeo e tente de novo.".into());
        };
        let atalho = controle::nome_atalho(atalho);
        let (a, j, q, t) = (app.clone(), jogo.clone(), quem.clone(), atalho.clone());
        let sim = tauri::async_runtime::spawn_blocking(move || confirmar_controle(&a, &j, &q, &t)).await.unwrap_or(false);
        if !sim {
            plat::fechar();
            soltar_atalhos(&app);
            return Err("recusado".into());
        }
        let pad = if plat::tem_driver_de_controle() { plat::ligar_controle().ok() } else { None };
        let id = SESSAO_ID.fetch_add(1, SeqCst) + 1;
        let tem_pad = pad.is_some();
        {
            let ctl = app.state::<Controle>();
            let mut g = ctl.0.lock().unwrap();
            if g.is_some() {
                return Err("O controle já está com alguém.".into());
            }
            *g = Some(Sessao {
                id,
                pids,
                hwnd,
                ate: std::time::Instant::now() + controle::DURACAO_MAX,
                teclas: HashSet::new(),
                botoes: HashSet::new(),
                fora: false,
                pad,
            });
        }
        vigiar_controle(app.clone(), id);
        avisar(
            &app,
            &format!("{quem} está com o controle"),
            &format!("Deixe o jogo na frente: os comandos só chegam com ele na tela. Para retomar a qualquer hora: {atalho}."),
        );
        Ok(Liberado { jogo, pad: tem_pad, atalho })
    }
}

/// Um comando de quem está jogando. Devolve false quando não chegou no jogo (janela dele fora da frente).
#[tauri::command]
fn cdg_controle_evento(app: AppHandle, webview: Webview, ev: controle::Evento) -> Result<bool, String> {
    so_do_site(&webview, &app.state::<Estado>())?;
    #[cfg(not(any(windows, target_os = "linux")))]
    {
        let _ = ev;
        Err("sem-controle".into())
    }
    #[cfg(any(windows, target_os = "linux"))]
    {
        use controle::{plat, Evento};
        let ctl = app.state::<Controle>();
        let mut g = ctl.0.lock().unwrap();
        let Some(s) = g.as_mut() else { return Err("sem-controle".into()) };
        if !plat::jogo_na_frente(&s.pids) {
            if !s.fora {
                soltar_tudo(s);
                s.fora = true;
            }
            return Ok(false);
        }
        s.fora = false;
        match ev {
            Evento::Tecla { c, d: true } => {
                if s.teclas.len() < 16 && !s.teclas.contains(&c) && controle::permitido(&c, &s.teclas) {
                    if let Some((sc, ext)) = controle::scancode(&c) {
                        plat::tecla(sc, ext, true);
                        s.teclas.insert(c);
                    }
                }
            }
            Evento::Tecla { c, d: false } => {
                if s.teclas.remove(&c) {
                    if let Some((sc, ext)) = controle::scancode(&c) {
                        plat::tecla(sc, ext, false);
                    }
                }
            }
            Evento::Mouse { x, y } => {
                if x.is_finite() && y.is_finite() {
                    plat::mover(s.hwnd, x, y);
                }
            }
            Evento::Rel { dx, dy } => plat::mover_rel(s.hwnd, dx, dy),
            Evento::Botao { b, d } if b <= 2 => {
                if d {
                    if s.botoes.insert(b) {
                        plat::botao(s.hwnd, b, true);
                    }
                } else if s.botoes.remove(&b) {
                    plat::botao(s.hwnd, b, false);
                }
            }
            Evento::Botao { .. } => {}
            Evento::Roda { dy } => plat::roda(s.hwnd, dy),
            Evento::Pad { b, lt, rt, lx, ly, rx, ry } => {
                if let Some(p) = &s.pad {
                    let _ = p.send(controle::Pad { b, lt, rt, lx, ly, rx, ry });
                }
            }
            Evento::Solta => soltar_tudo(s),
        }
        Ok(true)
    }
}

#[tauri::command]
fn cdg_controle_parar(app: AppHandle, webview: Webview, motivo: Option<String>) -> Result<(), String> {
    so_do_site(&webview, &app.state::<Estado>())?;
    let m = match motivo.as_deref() {
        Some("devolveu") => "devolveu",
        Some("saiu") => "saiu",
        _ => "parou",
    };
    parar_controle(&app, m);
    Ok(())
}

/* ------------------------------------------------------------------ início */

fn main() {
    let site = std::env::var("CDG_URL")
        .ok()
        .and_then(|s| Url::parse(&s).ok())
        .filter(|u| matches!(u.scheme(), "http" | "https"))
        .unwrap_or_else(|| Url::parse("https://call.zapeu.net/app").expect("endereço do site"));
    let origem = site.origin().ascii_serialization();
    let pelo_windows = std::env::args().any(|a| a == "--startup");

    let builder = tauri::Builder::default()
        // abriu de novo com o app já aberto: só mostra a janela que já existe
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| mostrar(app)))
        .plugin(tauri_plugin_autostart::init(tauri_plugin_autostart::MacosLauncher::LaunchAgent, Some(vec!["--startup"])))
        .plugin(
            // Alt+Shift+C clipa o lance mesmo com o jogo na frente (o site decide se dá para clipar agora)
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, atalho, ev| {
                    if ev.state != ShortcutState::Pressed {
                        return;
                    }
                    if e_atalho_de_retomar(atalho) {
                        // retomar o controle; numa linha à parte porque desregistrar o atalho daqui de dentro trava
                        let a = app.clone();
                        std::thread::spawn(move || parar_controle(&a, "atalho"));
                    } else {
                        let _ = app.emit("cdg:clip", ());
                    }
                })
                .build(),
        )
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init());
    // O plugin de atualização só entra quando o build tem a chave pública (o do Windows tem).
    // Sem ela (Linux, build local) o plugin derrubaria o app na abertura por falta de plugins.updater.pubkey.
    let builder = if updater_ready() { builder.plugin(tauri_plugin_updater::Builder::new().build()) } else { builder };
    // a confirmação do passar o controle no Linux (no Windows é a MessageBox do próprio sistema); o site não ganha
    // permissão de usar este plugin, só o app chama
    #[cfg(target_os = "linux")]
    let builder = builder.plugin(tauri_plugin_dialog::init());
    builder
        .invoke_handler(tauri::generate_handler![
            cdg_site,
            cdg_app_prefs,
            cdg_game_now,
            cdg_music_now,
            cdg_game_candidates,
            cdg_game_custom,
            cdg_notify,
            cdg_fullscreen,
            cdg_devtools,
            cdg_update,
            cdg_check_update,
            cdg_controle_iniciar,
            cdg_controle_evento,
            cdg_controle_parar
        ])
        .on_window_event(|w, ev| {
            if w.label() != "main" {
                return;
            }
            if let WindowEvent::CloseRequested { api, .. } = ev {
                let app = w.app_handle();
                let e = app.state::<Estado>();
                if let Some(ww) = app.get_webview_window("main") {
                    guardar_janela(&ww, &e);
                }
                if e.fechando.load(SeqCst) || !e.prefs.lock().unwrap().background {
                    e.fechando.store(true, SeqCst);
                    app.exit(0);
                    return;
                }
                // o X só esconde: a call e os avisos continuam, e o app volta pelo ícone perto do relógio
                api.prevent_close();
                let _ = w.hide();
                if !e.avisou_bandeja.swap(true, SeqCst) {
                    avisar(
                        app,
                        "Call dos Games continua aberto",
                        "A call segue rolando. Para fechar de vez, clique com o botão direito no ícone perto do relógio e em “Fechar de vez”.",
                    );
                }
            }
        })
        .setup(move |app| {
            let dir = app.path().app_data_dir()?;
            fs::create_dir_all(&dir)?;
            trazer_do_app_antigo(&dir);
            let prefs: Prefs = ler(&dir.join("app.json"));
            let meus: BTreeMap<String, String> = ler(&dir.join("jogos-meus.json"));
            let escondido = pelo_windows && prefs.startup && prefs.hidden;
            app.manage(Estado {
                site: site.clone(),
                origem: origem.clone(),
                dir,
                prefs: Mutex::new(prefs.clone()),
                meus: Mutex::new(meus),
                jogo: Mutex::new(None),
                musica: Mutex::new(None),
                fechando: AtomicBool::new(false),
                avisou_bandeja: AtomicBool::new(false),
                atualizando: AtomicBool::new(false),
            });
            app.manage(Controle::default());
            // o site (de fora do app) pode chamar os comandos acima e ouvir os eventos do app
            app.add_capability(
                CapabilityBuilder::new("site")
                    .remote(format!("{origem}/*"))
                    .window("main")
                    .permission("core:event:default")
                    .permission("allow-cdg-app-prefs")
                    .permission("allow-cdg-game-now")
                    .permission("allow-cdg-music-now")
                    .permission("allow-cdg-game-candidates")
                    .permission("allow-cdg-game-custom")
                    .permission("allow-cdg-notify")
                    .permission("allow-cdg-fullscreen")
                    .permission("allow-cdg-devtools")
                    .permission("allow-cdg-update")
                    .permission("allow-cdg-check-update")
                    .permission("allow-cdg-controle-iniciar")
                    .permission("allow-cdg-controle-evento")
                    .permission("allow-cdg-controle-parar"),
            )?;
            let h = app.handle().clone();
            aplicar_inicio(&h, prefs.startup);
            criar_bandeja(&h)?;
            criar_janela(&h, !escondido)?;
            let _ = h.global_shortcut().register("alt+shift+c");
            // a sessão de mídia (o que está tocando) só existe no Windows
            #[cfg(windows)]
            vigiar_musica(h.clone());
            // tela cheia e tempo parado só existem no Windows (no resto, o site cuida sozinho)
            #[cfg(windows)]
            vigiar_atividade(h.clone());
            vigiar_jogos(h);
            if updater_ready() {
                let h = app.handle().clone();
                tauri::async_runtime::spawn(async move {
                    if let Ok(updater) = updater(&h) {
                        if let Ok(Some(update)) = updater.check().await {
                            avisar(&h, "Atualização disponível", &format!("Versão {} disponível. Use o menu da bandeja para instalar.", update.version));
                        }
                    }
                });
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("erro ao abrir o Call dos Games");
}
