//! Passar o controle: quem assiste à transmissão joga no PC de quem transmite.
//!
//! Travas (o site não decide nada disso, é tudo aqui no app):
//! - quem transmite confirma numa janela do próprio Windows, com o nome do jogo que o app detectou;
//! - os comandos só chegam ao jogo quando a janela dele está na frente; fora dela, tudo é solto;
//! - o mouse fica preso na janela do jogo e as teclas de sistema (Win, Alt+Tab, Alt+F4...) não passam;
//! - jogos com anti-cheat que bane comando simulado nem chegam a liberar;
//! - Ctrl+Shift+F12 retoma na hora, e a sessão acaba sozinha em 30 minutos.
#![cfg_attr(not(windows), allow(dead_code))]

use serde::Deserialize;
use std::collections::HashSet;
use std::time::Duration;

/// Tempo máximo de uma sessão; depois disso o controle volta sozinho.
pub const DURACAO_MAX: Duration = Duration::from_secs(30 * 60);

/// Atalho que retoma o controle na hora (Ctrl+Shift+Esc é o Gerenciador de Tarefas, por isso F12).
pub const ATALHO_PANICO: &str = "ctrl+shift+f12";

/// Jogos com anti-cheat que trata comando de outro PC como trapaça (pode dar ban): o controle não é liberado.
pub const BLOQUEADOS: &[&str] = &[
    "valorant-win64-shipping.exe",
    "league of legends.exe",
    "cs2.exe",
    "fortniteclient-win64-shipping.exe",
    "r5apex.exe",
    "r5apex_dx12.exe",
    "overwatch.exe",
    "tslgame.exe",
    "rainbowsix.exe",
    "rainbowsix_vulkan.exe",
    "rainbowsix_be.exe",
    "eldenring.exe",
    "rustclient.exe",
    "destiny2.exe",
    "escapefromtarkov.exe",
    "cod.exe",
    "bf2042.exe",
    "deadbydaylight-win64-shipping.exe",
    "marvel-win64-shipping.exe",
    "thefinals.exe",
    "deadlock.exe",
    "gta5.exe",
    "gta5_enhanced.exe",
    "fc24.exe",
    "fc25.exe",
    "fc26.exe",
    "narakabladepoint.exe",
    "lostark.exe",
    "pointblank.exe",
    "crossfire.exe",
    "helldivers2.exe",
    "genshinimpact.exe",
    "yuanshen.exe",
    "starrail.exe",
    "zenlesszonezero.exe",
    "polaris-win64-shipping.exe",
    "mk12.exe",
    "streetfighter6.exe",
];

/// O que o site manda enquanto a pessoa joga (o mesmo formato do lib/controle.ts).
#[derive(Deserialize, Debug, Clone, PartialEq)]
#[serde(tag = "t")]
pub enum Evento {
    /// tecla (código físico do navegador, ex. "KeyW"), apertada ou solta
    #[serde(rename = "k")]
    Tecla { c: String, d: bool },
    /// mouse em posição absoluta dentro do vídeo (0 a 1)
    #[serde(rename = "m")]
    Mouse { x: f64, y: f64 },
    /// mouse relativo (modo mira, com o ponteiro travado no navegador)
    #[serde(rename = "r")]
    Rel { dx: i32, dy: i32 },
    /// botão do mouse: 0 esquerdo, 1 do meio, 2 direito
    #[serde(rename = "b")]
    Botao { b: u8, d: bool },
    /// rodinha: positivo para cima
    #[serde(rename = "w")]
    Roda { dy: i32 },
    /// estado inteiro do controle (botões no formato do XInput)
    #[serde(rename = "g")]
    Pad { b: u16, lt: u8, rt: u8, lx: i16, ly: i16, rx: i16, ry: i16 },
    /// quem joga saiu da janela: solta tudo
    #[serde(rename = "solta")]
    Solta,
}

/// Código físico do navegador → scancode do teclado (e se é tecla "estendida", com o prefixo E0).
/// Jogos leem scancode, então é isso que vai, e não a letra.
pub fn scancode(code: &str) -> Option<(u16, bool)> {
    let s = |c: u16| Some((c, false));
    let e = |c: u16| Some((c, true));
    if let Some(l) = code.strip_prefix("Key") {
        const LETRAS: &[(char, u16)] = &[
            ('A', 0x1E), ('B', 0x30), ('C', 0x2E), ('D', 0x20), ('E', 0x12), ('F', 0x21), ('G', 0x22), ('H', 0x23), ('I', 0x17),
            ('J', 0x24), ('K', 0x25), ('L', 0x26), ('M', 0x32), ('N', 0x31), ('O', 0x18), ('P', 0x19), ('Q', 0x10), ('R', 0x13),
            ('S', 0x1F), ('T', 0x14), ('U', 0x16), ('V', 0x2F), ('W', 0x11), ('X', 0x2D), ('Y', 0x15), ('Z', 0x2C),
        ];
        let mut ch = l.chars();
        let (Some(c), None) = (ch.next(), ch.next()) else { return None };
        return LETRAS.iter().find(|(x, _)| *x == c).map(|(_, v)| (*v, false));
    }
    if let Some(d) = code.strip_prefix("Digit") {
        return match d {
            "1" => s(0x02), "2" => s(0x03), "3" => s(0x04), "4" => s(0x05), "5" => s(0x06),
            "6" => s(0x07), "7" => s(0x08), "8" => s(0x09), "9" => s(0x0A), "0" => s(0x0B),
            _ => None,
        };
    }
    // só a grafia exata do navegador: "F04", "f4" ou "F4 " não podem virar F4 e escapar do corte de Alt+F4
    match code {
        "F1" => s(0x3B), "F2" => s(0x3C), "F3" => s(0x3D), "F4" => s(0x3E), "F5" => s(0x3F), "F6" => s(0x40),
        "F7" => s(0x41), "F8" => s(0x42), "F9" => s(0x43), "F10" => s(0x44), "F11" => s(0x57), "F12" => s(0x58),
        "Escape" => s(0x01), "Minus" => s(0x0C), "Equal" => s(0x0D), "Backspace" => s(0x0E), "Tab" => s(0x0F),
        "BracketLeft" => s(0x1A), "BracketRight" => s(0x1B), "Enter" => s(0x1C), "ControlLeft" => s(0x1D),
        "Semicolon" => s(0x27), "Quote" => s(0x28), "Backquote" => s(0x29), "ShiftLeft" => s(0x2A), "Backslash" => s(0x2B),
        "Comma" => s(0x33), "Period" => s(0x34), "Slash" => s(0x35), "ShiftRight" => s(0x36), "NumpadMultiply" => s(0x37),
        "AltLeft" => s(0x38), "Space" => s(0x39), "CapsLock" => s(0x3A), "NumLock" => s(0x45),
        "Numpad7" => s(0x47), "Numpad8" => s(0x48), "Numpad9" => s(0x49), "NumpadSubtract" => s(0x4A),
        "Numpad4" => s(0x4B), "Numpad5" => s(0x4C), "Numpad6" => s(0x4D), "NumpadAdd" => s(0x4E),
        "Numpad1" => s(0x4F), "Numpad2" => s(0x50), "Numpad3" => s(0x51), "Numpad0" => s(0x52), "NumpadDecimal" => s(0x53),
        "IntlBackslash" => s(0x56), "IntlRo" => s(0x73),
        "NumpadEnter" => e(0x1C), "ControlRight" => e(0x1D), "NumpadDivide" => e(0x35), "AltRight" => e(0x38),
        "Home" => e(0x47), "ArrowUp" => e(0x48), "PageUp" => e(0x49), "ArrowLeft" => e(0x4B), "ArrowRight" => e(0x4D),
        "End" => e(0x4F), "ArrowDown" => e(0x50), "PageDown" => e(0x51), "Insert" => e(0x52), "Delete" => e(0x53),
        // Win, menu, Print Screen, Pause: nunca (abrem coisa fora do jogo)
        _ => None,
    }
}

/// A tecla pode passar, dado o que já está apertado? Corta os atalhos que saem do jogo.
pub fn permitido(code: &str, apertadas: &HashSet<String>) -> bool {
    let alt = apertadas.contains("AltLeft") || apertadas.contains("AltRight");
    let ctrl = apertadas.contains("ControlLeft") || apertadas.contains("ControlRight");
    match code {
        "Tab" | "F4" | "Escape" | "Space" if alt => false,
        "Escape" if ctrl => false,
        "Delete" | "End" if ctrl && alt => false,
        _ => scancode(code).is_some(),
    }
}

/// Nome de quem pediu, para a janela de confirmação: sem caractere de controle e curto.
pub fn nome_limpo(raw: &str) -> String {
    let limpo: String = raw.chars().filter(|c| !c.is_control()).take(40).collect();
    let limpo = limpo.trim();
    if limpo.is_empty() { "Alguém".into() } else { limpo.into() }
}

/// Converte a posição (0 a 1) dentro da área do jogo para coordenada absoluta do SendInput (0 a 65535 na área de trabalho inteira).
pub fn absoluto(x: f64, y: f64, janela: (i32, i32, i32, i32), area: (i32, i32, i32, i32)) -> (i32, i32) {
    let (jx, jy, jw, jh) = janela;
    let (ax, ay, aw, ah) = area;
    let px = jx as f64 + x.clamp(0.0, 1.0) * (jw.max(1) - 1) as f64;
    let py = jy as f64 + y.clamp(0.0, 1.0) * (jh.max(1) - 1) as f64;
    let nx = ((px - ax as f64) * 65535.0 / (aw.max(2) - 1) as f64).round() as i32;
    let ny = ((py - ay as f64) * 65535.0 / (ah.max(2) - 1) as f64).round() as i32;
    (nx.clamp(0, 65535), ny.clamp(0, 65535))
}

/* ------------------------------------------------------------------ Windows */

#[cfg(windows)]
pub mod win {
    use std::sync::mpsc::{self, Sender};
    use windows_sys::Win32::Foundation::{HWND, LPARAM, POINT, RECT};
    use windows_sys::Win32::Graphics::Gdi::ClientToScreen;
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
        SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, INPUT_MOUSE, KEYBDINPUT, KEYEVENTF_EXTENDEDKEY, KEYEVENTF_KEYUP, KEYEVENTF_SCANCODE,
        MOUSEEVENTF_ABSOLUTE, MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP, MOUSEEVENTF_MIDDLEDOWN, MOUSEEVENTF_MIDDLEUP, MOUSEEVENTF_MOVE,
        MOUSEEVENTF_RIGHTDOWN, MOUSEEVENTF_RIGHTUP, MOUSEEVENTF_VIRTUALDESK, MOUSEEVENTF_WHEEL, MOUSEINPUT,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        ClipCursor, EnumWindows, GetClientRect, GetForegroundWindow, GetSystemMetrics, GetWindowThreadProcessId, IsIconic, IsWindow,
        IsWindowVisible, MessageBoxW, IDYES, MB_DEFBUTTON2, MB_ICONWARNING, MB_SETFOREGROUND, MB_TOPMOST, MB_YESNO, SM_CXVIRTUALSCREEN,
        SM_CYVIRTUALSCREEN, SM_XVIRTUALSCREEN, SM_YVIRTUALSCREEN,
    };

    fn enviar(inputs: &[INPUT]) {
        unsafe {
            SendInput(inputs.len() as u32, inputs.as_ptr(), std::mem::size_of::<INPUT>() as i32);
        }
    }

    pub fn tecla(sc: u16, estendida: bool, apertar: bool) {
        let mut flags = KEYEVENTF_SCANCODE;
        if estendida {
            flags |= KEYEVENTF_EXTENDEDKEY;
        }
        if !apertar {
            flags |= KEYEVENTF_KEYUP;
        }
        enviar(&[INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 { ki: KEYBDINPUT { wVk: 0, wScan: sc, dwFlags: flags, time: 0, dwExtraInfo: 0 } },
        }]);
    }

    fn mouse(dx: i32, dy: i32, data: u32, flags: u32) {
        enviar(&[INPUT {
            r#type: INPUT_MOUSE,
            Anonymous: INPUT_0 { mi: MOUSEINPUT { dx, dy, mouseData: data, dwFlags: flags, time: 0, dwExtraInfo: 0 } },
        }]);
    }

    /// Área do jogo na tela (x, y, largura, altura), sem a borda da janela.
    pub fn area_do_jogo(hwnd: isize) -> Option<(i32, i32, i32, i32)> {
        let h = hwnd as HWND;
        let mut r = RECT { left: 0, top: 0, right: 0, bottom: 0 };
        let mut p = POINT { x: 0, y: 0 };
        unsafe {
            if IsWindow(h) == 0 || IsIconic(h) != 0 || GetClientRect(h, &mut r) == 0 || ClientToScreen(h, &mut p) == 0 {
                return None;
            }
        }
        Some((p.x, p.y, r.right - r.left, r.bottom - r.top))
    }

    fn area_de_trabalho() -> (i32, i32, i32, i32) {
        unsafe {
            (
                GetSystemMetrics(SM_XVIRTUALSCREEN),
                GetSystemMetrics(SM_YVIRTUALSCREEN),
                GetSystemMetrics(SM_CXVIRTUALSCREEN),
                GetSystemMetrics(SM_CYVIRTUALSCREEN),
            )
        }
    }

    /// Prende o ponteiro na área do jogo (o jogo às vezes solta; por isso é refeito a cada comando de mouse).
    pub fn prender(hwnd: isize) {
        if let Some((x, y, w, h)) = area_do_jogo(hwnd) {
            let r = RECT { left: x, top: y, right: x + w, bottom: y + h };
            unsafe {
                ClipCursor(&r);
            }
        }
    }

    pub fn soltar_ponteiro() {
        unsafe {
            ClipCursor(std::ptr::null());
        }
    }

    pub fn mover(hwnd: isize, x: f64, y: f64) {
        let Some(j) = area_do_jogo(hwnd) else { return };
        prender(hwnd);
        let (nx, ny) = super::absoluto(x, y, j, area_de_trabalho());
        mouse(nx, ny, 0, MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK);
    }

    pub fn mover_rel(hwnd: isize, dx: i32, dy: i32) {
        prender(hwnd);
        mouse(dx.clamp(-400, 400), dy.clamp(-400, 400), 0, MOUSEEVENTF_MOVE);
    }

    pub fn botao(b: u8, apertar: bool) {
        let f = match (b, apertar) {
            (0, true) => MOUSEEVENTF_LEFTDOWN,
            (0, false) => MOUSEEVENTF_LEFTUP,
            (1, true) => MOUSEEVENTF_MIDDLEDOWN,
            (1, false) => MOUSEEVENTF_MIDDLEUP,
            (2, true) => MOUSEEVENTF_RIGHTDOWN,
            (2, false) => MOUSEEVENTF_RIGHTUP,
            _ => return,
        };
        mouse(0, 0, 0, f);
    }

    pub fn roda(dy: i32) {
        let passos = dy.clamp(-5, 5) * 120;
        mouse(0, 0, passos as u32, MOUSEEVENTF_WHEEL);
    }

    /// A janela da frente é do jogo?
    pub fn jogo_na_frente(pids: &[u32]) -> bool {
        unsafe {
            let h = GetForegroundWindow();
            if h.is_null() {
                return false;
            }
            let mut pid = 0u32;
            GetWindowThreadProcessId(h, &mut pid);
            pids.contains(&pid)
        }
    }

    pub fn janela_existe(hwnd: isize) -> bool {
        unsafe { IsWindow(hwnd as HWND) != 0 }
    }

    /// A maior janela visível dos processos do jogo.
    pub fn janela_do_jogo(pids: &[u32]) -> Option<isize> {
        struct Busca<'a> {
            pids: &'a [u32],
            melhor: Option<(isize, i64)>,
        }
        unsafe extern "system" fn cada(h: HWND, l: LPARAM) -> i32 {
            let b = unsafe { &mut *(l as *mut Busca) };
            unsafe {
                if IsWindowVisible(h) == 0 {
                    return 1;
                }
                let mut pid = 0u32;
                GetWindowThreadProcessId(h, &mut pid);
                if !b.pids.contains(&pid) {
                    return 1;
                }
                let mut r = RECT { left: 0, top: 0, right: 0, bottom: 0 };
                if GetClientRect(h, &mut r) == 0 {
                    return 1;
                }
                let area = (r.right - r.left) as i64 * (r.bottom - r.top) as i64;
                if area > 0 && b.melhor.is_none_or(|(_, a)| area > a) {
                    b.melhor = Some((h as isize, area));
                }
            }
            1
        }
        let mut b = Busca { pids, melhor: None };
        unsafe {
            EnumWindows(Some(cada), &mut b as *mut _ as LPARAM);
        }
        b.melhor.map(|(h, _)| h)
    }

    /// Confirmação no próprio Windows (o site não consegue apertar "Sim" por ninguém).
    pub fn confirmar(jogo: &str, quem: &str) -> bool {
        let titulo: Vec<u16> = "Call dos Games — passar o controle\0".encode_utf16().collect();
        let texto: Vec<u16> = format!(
            "Liberar o controle de {jogo} para {quem}?\n\n\
             {quem} vai mexer só no jogo, e só enquanto a janela dele estiver na frente: teclado, mouse e controle. \
             O mouse fica preso na janela do jogo.\n\n\
             Para retomar a qualquer hora: Ctrl+Shift+F12. A liberação acaba sozinha em 30 minutos.\0"
        )
        .encode_utf16()
        .collect();
        unsafe {
            MessageBoxW(
                std::ptr::null_mut(),
                texto.as_ptr(),
                titulo.as_ptr(),
                MB_YESNO | MB_ICONWARNING | MB_DEFBUTTON2 | MB_TOPMOST | MB_SETFOREGROUND,
            ) == IDYES
        }
    }

    /// O driver ViGEmBus está instalado?
    pub fn tem_driver_de_controle() -> bool {
        vigem_client::Client::connect().is_ok()
    }

    /// Controle de Xbox virtual numa linha só dele: recebe o estado; quando o canal fecha, o controle é desligado.
    pub fn ligar_controle() -> Result<Sender<vigem_client::XGamepad>, String> {
        let (tx, rx) = mpsc::channel::<vigem_client::XGamepad>();
        let (pronto_tx, pronto_rx) = mpsc::channel::<Result<(), String>>();
        std::thread::spawn(move || {
            let cliente = match vigem_client::Client::connect() {
                Ok(c) => c,
                Err(_) => {
                    let _ = pronto_tx.send(Err("sem-driver".into()));
                    return;
                }
            };
            let mut alvo = vigem_client::Xbox360Wired::new(cliente, vigem_client::TargetId::XBOX360_WIRED);
            if alvo.plugin().is_err() || alvo.wait_ready().is_err() {
                let _ = pronto_tx.send(Err("O controle virtual não ligou.".into()));
                return;
            }
            let _ = pronto_tx.send(Ok(()));
            while let Ok(estado) = rx.recv() {
                if alvo.update(&estado).is_err() {
                    break;
                }
            }
            // solta tudo antes de desligar, para o jogo não ficar com botão "apertado"
            let _ = alvo.update(&vigem_client::XGamepad::default());
            let _ = alvo.unplug();
        });
        match pronto_rx.recv_timeout(std::time::Duration::from_secs(5)) {
            Ok(Ok(())) => Ok(tx),
            Ok(Err(e)) => Err(e),
            Err(_) => Err("O controle virtual demorou para ligar.".into()),
        }
    }
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn teclas_viram_scancode_e_as_de_sistema_nao_passam() {
        assert_eq!(scancode("KeyW"), Some((0x11, false)));
        assert_eq!(scancode("Digit0"), Some((0x0B, false)));
        assert_eq!(scancode("F1"), Some((0x3B, false)));
        assert_eq!(scancode("F10"), Some((0x44, false)));
        assert_eq!(scancode("F12"), Some((0x58, false)));
        for apelido in ["F04", "f4", "F4 ", "F+4", "F13", "Digit00", "keyW", "Keyw"] {
            assert_eq!(scancode(apelido), None, "{apelido}");
        }
        assert_eq!(scancode("ArrowUp"), Some((0x48, true)));
        assert_eq!(scancode("ControlRight"), Some((0x1D, true)));
        assert_eq!(scancode("MetaLeft"), None);
        assert_eq!(scancode("ContextMenu"), None);
        assert_eq!(scancode("PrintScreen"), None);
        assert_eq!(scancode("KeyWW"), None);
    }

    #[test]
    fn atalhos_que_saem_do_jogo_sao_cortados() {
        let nada = HashSet::new();
        assert!(permitido("Tab", &nada));
        assert!(permitido("Escape", &nada));
        let alt: HashSet<String> = ["AltLeft".to_string()].into();
        assert!(!permitido("Tab", &alt));
        assert!(!permitido("F4", &alt));
        assert!(!permitido("F04", &alt), "apelido de F4 não escapa do corte");
        assert!(permitido("KeyW", &alt));
        let ctrl: HashSet<String> = ["ControlLeft".to_string()].into();
        assert!(!permitido("Escape", &ctrl));
        let ctrl_alt: HashSet<String> = ["ControlLeft".to_string(), "AltRight".to_string()].into();
        assert!(!permitido("Delete", &ctrl_alt));
        assert!(!permitido("MetaLeft", &nada));
    }

    #[test]
    fn eventos_do_site_no_formato_combinado() {
        let e: Evento = serde_json::from_str(r#"{"t":"k","c":"KeyW","d":true}"#).unwrap();
        assert_eq!(e, Evento::Tecla { c: "KeyW".into(), d: true });
        let g: Evento = serde_json::from_str(r#"{"t":"g","b":4096,"lt":0,"rt":255,"lx":-32768,"ly":0,"rx":0,"ry":32767}"#).unwrap();
        assert!(matches!(g, Evento::Pad { b: 4096, rt: 255, lx: -32768, .. }));
        assert!(serde_json::from_str::<Evento>(r#"{"t":"x"}"#).is_err());
    }

    #[test]
    fn posicao_cai_dentro_da_janela_do_jogo() {
        // tela única 1920x1080, jogo em (100, 50) com 800x600
        let (x, y) = absoluto(0.0, 0.0, (100, 50, 800, 600), (0, 0, 1920, 1080));
        assert_eq!((x, y), ((100.0 * 65535.0 / 1919.0_f64).round() as i32, (50.0 * 65535.0 / 1079.0_f64).round() as i32));
        let (x, _) = absoluto(5.0, 0.5, (100, 50, 800, 600), (0, 0, 1920, 1080));
        assert_eq!(x, (899.0 * 65535.0 / 1919.0_f64).round() as i32, "fora de 0..1 fica na borda");
    }

    #[test]
    fn nome_vai_limpo_para_a_confirmacao() {
        assert_eq!(nome_limpo("  Pedro\n\u{7}  "), "Pedro");
        assert_eq!(nome_limpo(""), "Alguém");
        assert_eq!(nome_limpo(&"a".repeat(80)).len(), 40);
    }

    #[test]
    fn jogos_com_anti_cheat_ficam_de_fora() {
        assert!(BLOQUEADOS.contains(&"valorant-win64-shipping.exe"));
        assert!(BLOQUEADOS.iter().all(|e| *e == e.to_lowercase()));
    }
}
