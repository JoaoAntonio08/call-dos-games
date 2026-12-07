// Jogo de loja (Steam ou Epic) reconhecido pela pasta de onde o programa roda, sem precisar estar na lista
// pronta: tudo o que roda de "steamapps/common/<pasta>" é um jogo da Steam, e o nome certo vem do arquivo
// de instalação da própria Steam (appmanifest_*.acf); na Epic, dos manifestos do launcher.
// Só serve para o "jogando agora"; passar o controle continua só com jogos conhecidos (anti-cheat).

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

/// Coisas que a Steam/Epic instala mas não são jogo (ou ficam abertas o dia todo).
const NAO_SAO_JOGOS: &[&str] = &[
    "wallpaper engine", "wallpaper_engine", "steamvr", "steamworks shared", "steamworks common redistributables", "lossless scaling",
    "soundpad", "obs studio", "blender", "aseprite", "bongo cat", "vtube studio", "voicemod", "displayfusion", "fps monitor",
    "krita", "steam linux runtime", "spacewar", "rpg maker", "game maker", "gamemaker", "msi afterburner", "rivatuner",
    "launcher", "epic online services", "unreal engine", "desktop mate", "mouse jiggler", "duet display", "spacedesk",
];

fn nao_e_jogo(nome: &str) -> bool {
    let n = nome.to_lowercase();
    NAO_SAO_JOGOS.iter().any(|x| n.contains(x)) || n.starts_with("proton")
}

/// Valor de uma chave num arquivo .acf da Steam: `"name"  "Bombanana"`.
fn valor_acf(texto: &str, chave: &str) -> Option<String> {
    let alvo = format!("\"{chave}\"");
    texto.lines().find_map(|l| {
        let l = l.trim();
        let resto = l.strip_prefix(&alvo)?.trim();
        Some(resto.strip_prefix('"')?.strip_suffix('"')?.to_string())
    })
}

/// pasta de instalação (minúscula) → nome do jogo, para uma pasta steamapps
fn ler_steamapps(dir: &Path) -> BTreeMap<String, String> {
    let mut out = BTreeMap::new();
    let Ok(itens) = fs::read_dir(dir) else { return out };
    for it in itens.flatten() {
        let nome = it.file_name().to_string_lossy().to_lowercase();
        if !(nome.starts_with("appmanifest_") && nome.ends_with(".acf")) {
            continue;
        }
        if let Ok(txt) = fs::read_to_string(it.path()) {
            if let (Some(pasta), Some(jogo)) = (valor_acf(&txt, "installdir"), valor_acf(&txt, "name")) {
                out.insert(pasta.to_lowercase(), jogo);
            }
        }
    }
    out
}

static STEAM: Mutex<BTreeMap<PathBuf, BTreeMap<String, String>>> = Mutex::new(BTreeMap::new());

/// "…/steamapps/common/<pasta>/…" → (pasta steamapps, pasta do jogo)
pub fn pasta_steam(exe: &Path) -> Option<(PathBuf, String)> {
    let partes: Vec<_> = exe.components().collect();
    let i = partes.windows(2).position(|w| {
        w[0].as_os_str().to_string_lossy().eq_ignore_ascii_case("steamapps") && w[1].as_os_str().to_string_lossy().eq_ignore_ascii_case("common")
    })?;
    let pasta = partes.get(i + 2)?.as_os_str().to_string_lossy().to_string();
    let steamapps: PathBuf = partes[..=i].iter().collect();
    Some((steamapps, pasta))
}

fn jogo_steam(exe: &Path) -> Option<String> {
    let (steamapps, pasta) = pasta_steam(exe)?;
    if nao_e_jogo(&pasta) {
        return None;
    }
    let chave = pasta.to_lowercase();
    let mut cache = STEAM.lock().ok()?;
    // jogo instalado depois da última leitura: lê de novo
    if !cache.get(&steamapps).is_some_and(|m| m.contains_key(&chave)) {
        cache.insert(steamapps.clone(), ler_steamapps(&steamapps));
    }
    let nome = cache.get(&steamapps).and_then(|m| m.get(&chave)).cloned().unwrap_or(pasta);
    (!nao_e_jogo(&nome)).then_some(nome)
}

/// "…/Epic Games/<pasta>/…" → nome do jogo (manifesto do launcher, ou o nome da pasta)
fn jogo_epic(exe: &Path) -> Option<String> {
    let partes: Vec<_> = exe.components().collect();
    let i = partes.iter().position(|c| c.as_os_str().to_string_lossy().eq_ignore_ascii_case("epic games"))?;
    let pasta = partes.get(i + 1)?.as_os_str().to_string_lossy().to_string();
    if nao_e_jogo(&pasta) || i + 2 >= partes.len() {
        return None;
    }
    let raiz: PathBuf = partes[..=i + 1].iter().collect();
    let nome = nome_epic(&raiz).unwrap_or(pasta);
    (!nao_e_jogo(&nome)).then_some(nome)
}

#[cfg(windows)]
fn nome_epic(raiz: &Path) -> Option<String> {
    let base = std::env::var_os("ProgramData").map(PathBuf::from).unwrap_or_else(|| PathBuf::from(r"C:\ProgramData"));
    let dir = base.join(r"Epic\EpicGamesLauncher\Data\Manifests");
    let alvo = raiz.to_string_lossy().trim_end_matches(['\\', '/']).to_lowercase();
    for it in fs::read_dir(dir).ok()?.flatten() {
        if !it.file_name().to_string_lossy().to_lowercase().ends_with(".item") {
            continue;
        }
        let Ok(txt) = fs::read_to_string(it.path()) else { continue };
        let Ok(v) = serde_json::from_str::<serde_json::Value>(&txt) else { continue };
        let lugar = v["InstallLocation"].as_str().unwrap_or("").trim_end_matches(['\\', '/']).to_lowercase();
        if lugar == alvo {
            return v["DisplayName"].as_str().map(str::to_string);
        }
    }
    None
}

#[cfg(not(windows))]
fn nome_epic(_raiz: &Path) -> Option<String> {
    None
}

/// O jogo de loja aberto agora, olhando de onde cada programa roda.
pub fn jogo_aberto<'a>(mut exes: impl Iterator<Item = &'a Path>) -> Option<String> {
    exes.find_map(|exe| jogo_steam(exe).or_else(|| jogo_epic(exe)))
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn le_o_manifesto_da_steam() {
        let acf = "\"AppState\"\n{\n\t\"appid\"\t\t\"123\"\n\t\"name\"\t\t\"Bombanana\"\n\t\"installdir\"\t\t\"Bombanana\"\n}\n";
        assert_eq!(valor_acf(acf, "name").as_deref(), Some("Bombanana"));
        assert_eq!(valor_acf(acf, "installdir").as_deref(), Some("Bombanana"));
        assert_eq!(valor_acf(acf, "nada"), None);
    }

    /// Caminho no formato do sistema que roda o teste (no Linux, "C:\..." seria um nome só, sem pastas).
    fn caminho(partes: &[&str]) -> PathBuf {
        let mut p = PathBuf::from(if cfg!(windows) { r"C:\" } else { "/" });
        p.extend(partes);
        p
    }

    #[test]
    fn acha_a_pasta_do_jogo_na_steam() {
        let p = caminho(&["SteamLibrary", "steamapps", "common", "Bombanana", "Bombanana.exe"]);
        let (dir, pasta) = pasta_steam(&p).unwrap();
        assert_eq!(pasta, "Bombanana");
        assert!(dir.ends_with("steamapps"));
        assert!(pasta_steam(&caminho(&["Program Files (x86)", "Steam", "steam.exe"])).is_none());
    }

    #[test]
    fn programas_que_nao_sao_jogo_ficam_de_fora() {
        assert!(nao_e_jogo("wallpaper_engine"));
        assert!(nao_e_jogo("Bongo Cat"));
        assert!(nao_e_jogo("Proton 9.0"));
        assert!(!nao_e_jogo("Bombanana"));
        assert_eq!(jogo_steam(&caminho(&["x", "steamapps", "common", "wallpaper_engine", "wallpaper32.exe"])), None);
        // sem manifesto, fica o nome da pasta
        assert_eq!(jogo_steam(&caminho(&["nao-existe", "steamapps", "common", "Bombanana", "Bombanana.exe"])).as_deref(), Some("Bombanana"));
    }
}
