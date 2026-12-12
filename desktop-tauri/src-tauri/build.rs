// Declara os comandos do app para poder liberar cada um só para quem precisa
// (a tela de abertura e o site da turma).
const COMANDOS: &[&str] = &[
    "cdg_site",
    "cdg_app_prefs",
    "cdg_game_now",
    "cdg_game_candidates",
    "cdg_game_custom",
    "cdg_music_now",
    "cdg_notify",
    "cdg_fullscreen",
    "cdg_devtools",
    "cdg_update",
    "cdg_check_update",
    "cdg_controle_iniciar",
    "cdg_controle_evento",
    "cdg_controle_parar",
];

/// O plugin de atualização lê plugins.updater.pubkey do config ao abrir e derruba o app se faltar.
/// Ele só é registrado quando o build tem CDG_UPDATER_PUBKEY, então os dois precisam vir juntos:
/// com a chave no ambiente e sem ela no config, o build para aqui em vez de gerar um app que não abre.
fn conferir_chave_do_atualizador() {
    println!("cargo:rerun-if-env-changed=CDG_UPDATER_PUBKEY");
    println!("cargo:rerun-if-env-changed=TAURI_CONFIG");
    println!("cargo:rerun-if-changed=tauri.conf.json");
    let chave = std::env::var("CDG_UPDATER_PUBKEY").unwrap_or_default();
    if chave.trim().is_empty() {
        return;
    }
    let no_config = |texto: &str| -> Option<String> {
        let v: serde_json::Value = serde_json::from_str(texto).ok()?;
        v.pointer("/plugins/updater/pubkey")?.as_str().map(|s| s.trim().to_string()).filter(|s| !s.is_empty())
    };
    // --config do tauri build chega como TAURI_CONFIG e vale por cima do tauri.conf.json
    let achada = std::env::var("TAURI_CONFIG").ok().and_then(|t| no_config(&t)).or_else(|| std::fs::read_to_string("tauri.conf.json").ok().and_then(|t| no_config(&t)));
    match achada {
        Some(k) if k == chave.trim() => {}
        // o app confere a assinatura com a chave do ambiente; a do config só precisa existir
        Some(_) => println!("cargo:warning=CDG_UPDATER_PUBKEY é diferente de plugins.updater.pubkey no config; o app usa a do ambiente."),
        None => panic!("CDG_UPDATER_PUBKEY definida, mas falta plugins.updater.pubkey no config. Passe --config com {{\"plugins\":{{\"updater\":{{\"pubkey\":\"...\"}}}}}} (como o workflow do Windows faz) ou tire a variável."),
    }
}

fn main() {
    conferir_chave_do_atualizador();
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(COMANDOS)))
        .expect("falha ao preparar o app");
}
