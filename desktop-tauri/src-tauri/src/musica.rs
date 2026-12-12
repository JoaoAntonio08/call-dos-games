// Música tocando no PC, pela sessão de mídia do Windows (a mesma do controle de volume da barra de tarefas).
// Vale para Spotify, Deezer, Apple Music, TIDAL, Amazon Music e música no navegador (YouTube Music, SoundCloud).
// Nada sai do PC além do título, do artista e do nome do app; o site só manda se a pessoa deixar ligado.

use serde::Serialize;

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Tocando {
    pub title: String,
    pub artist: String,
    pub app: String,
}

/// Nome do app que está tocando, a partir do id que o Windows dá (ex.: "Spotify.exe",
/// "AppleInc.AppleMusicWin_...!App"). Navegador e players sem nome conhecido ficam com "".
pub fn app_de(id: &str) -> String {
    let l = id.to_lowercase();
    let nome = [
        ("spotify", "Spotify"),
        ("deezer", "Deezer"),
        ("applemusic", "Apple Music"),
        ("itunes", "Apple Music"),
        ("tidal", "TIDAL"),
        ("amazon", "Amazon Music"),
        ("ytmusic", "YouTube Music"),
        ("youtube music", "YouTube Music"),
        ("soundcloud", "SoundCloud"),
        ("zunemusic", "Media Player"),
    ]
    .iter()
    .find(|(k, _)| l.contains(k))
    .map(|(_, n)| *n)
    .unwrap_or("");
    nome.to_string()
}

fn navegador(id: &str) -> bool {
    let l = id.to_lowercase();
    ["chrome", "msedge", "firefox", "opera", "brave", "vivaldi"].iter().any(|b| l.contains(b))
}

/// O que está tocando agora (None se nada toca ou está pausado).
#[cfg(windows)]
pub fn agora() -> Option<Tocando> {
    use windows::Media::Control::{
        GlobalSystemMediaTransportControlsSessionManager as Gerente, GlobalSystemMediaTransportControlsSessionPlaybackStatus as Estado,
    };
    let gerente = Gerente::RequestAsync().ok()?.join().ok()?;
    let sessao = gerente.GetCurrentSession().ok()?;
    if sessao.GetPlaybackInfo().ok()?.PlaybackStatus().ok()? != Estado::Playing {
        return None;
    }
    let id = sessao.SourceAppUserModelId().map(|h| h.to_string()).unwrap_or_default();
    let props = sessao.TryGetMediaPropertiesAsync().ok()?.join().ok()?;
    let title = props.Title().map(|h| h.to_string()).unwrap_or_default().trim().to_string();
    let artist = props.Artist().map(|h| h.to_string()).unwrap_or_default().trim().to_string();
    // vídeo qualquer no navegador não é música: lá só conta quando vem com artista
    if title.is_empty() || (navegador(&id) && artist.is_empty()) {
        return None;
    }
    let mut app = app_de(&id);
    if app.is_empty() && navegador(&id) {
        // YouTube Music e SoundCloud no navegador costumam pôr o site no fim do artista
        let a = artist.to_lowercase();
        if a.contains("youtube music") {
            app = "YouTube Music".into();
        }
    }
    Some(Tocando { title, artist, app })
}

#[cfg(not(windows))]
pub fn agora() -> Option<Tocando> {
    None
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn reconhece_os_apps_de_musica() {
        assert_eq!(app_de("Spotify.exe"), "Spotify");
        assert_eq!(app_de("SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify"), "Spotify");
        assert_eq!(app_de("AppleInc.AppleMusicWin_nzyj5cx40ttqa!App"), "Apple Music");
        assert_eq!(app_de("Deezer.62021768415AF_q7m17pa7q8kj0!Deezer.Music"), "Deezer");
        assert_eq!(app_de("Microsoft.ZuneMusic_8wekyb3d8bbwe!Microsoft.ZuneMusic"), "Media Player");
        assert_eq!(app_de("chrome.exe"), "");
        assert!(navegador("msedge.exe") && navegador("Opera.exe") && !navegador("Spotify.exe"));
    }
}
