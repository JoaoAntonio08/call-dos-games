//! Passar o controle: quem assiste à transmissão joga no PC de quem transmite.
//!
//! Travas (o site não decide nada disso, é tudo aqui no app):
//! - quem transmite confirma numa janela do próprio Windows, com o nome do jogo que o app detectou;
//! - os comandos só chegam ao jogo quando a janela dele está na frente; fora dela, tudo é solto;
//! - o mouse fica preso na janela do jogo e as teclas de sistema (Win, Alt+Tab, Alt+F4...) não passam;
//! - jogos com anti-cheat que bane comando simulado nem chegam a liberar;
//! - Ctrl+Shift+F12 (ou um atalho de reserva, se outro programa já usa esse) retoma na hora, e a sessão acaba sozinha em 30 minutos.
#![cfg_attr(not(windows), allow(dead_code))]

use serde::Deserialize;
use std::collections::HashSet;
use std::time::Duration;

/// Tempo máximo de uma sessão; depois disso o controle volta sozinho.
pub const DURACAO_MAX: Duration = Duration::from_secs(30 * 60);

/// Atalhos que retomam o controle na hora, em ordem (Ctrl+Shift+Esc é o Gerenciador de Tarefas, por isso F12).
/// Programa de gravação ou overlay da placa de vídeo às vezes já pegou o primeiro: vale o próximo livre.
/// Ctrl+Alt+F* fica de fora no Linux, onde troca de terminal.
#[cfg(windows)]
pub const ATALHOS_PANICO: &[&str] = &["ctrl+shift+f12", "ctrl+alt+f12", "ctrl+shift+f11", "alt+shift+f12"];
#[cfg(not(windows))]
pub const ATALHOS_PANICO: &[&str] = &["ctrl+shift+f12", "ctrl+shift+f11", "alt+shift+f12"];

/// "ctrl+shift+f12" → "Ctrl+Shift+F12", para mostrar para a pessoa.
pub fn nome_atalho(atalho: &str) -> String {
    atalho
        .split('+')
        .map(|p| match p {
            "ctrl" => "Ctrl".to_string(),
            "shift" => "Shift".to_string(),
            "alt" => "Alt".to_string(),
            outro => outro.to_uppercase(),
        })
        .collect::<Vec<_>>()
        .join("+")
}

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
        "Delete" | "End" | "Backspace" if ctrl && alt => false,
        // Ctrl+Alt+F1..F12 troca de terminal no Linux (sai da sessão gráfica)
        c if ctrl && alt && c.starts_with('F') => false,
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

/// Estado inteiro do controle, no formato do XInput (o mesmo que o site manda).
#[derive(Clone, Copy, Default, Debug, PartialEq)]
pub struct Pad {
    pub b: u16,
    pub lt: u8,
    pub rt: u8,
    pub lx: i16,
    pub ly: i16,
    pub rx: i16,
    pub ry: i16,
}

/// Sem o botão Guide (0x0400) e o bit sem uso (0x0800): o Guide abre a Game Bar do Windows ou o Steam.
pub const BOTOES_PERMITIDOS: u16 = !0x0C00;

/// Texto da confirmação (igual nos dois sistemas).
pub fn texto_confirmacao(jogo: &str, quem: &str, atalho: &str) -> String {
    format!(
        "Liberar o controle de {jogo} para {quem}?\n\n\
         {quem} vai mexer só no jogo, e só enquanto a janela dele estiver na frente: teclado, mouse e controle.\n\n\
         Para retomar a qualquer hora: {atalho}. A liberação acaba sozinha em 30 minutos."
    )
}

/// Scancode (o mesmo de `scancode`) → código de tecla do Linux (evdev). No bloco principal os dois são iguais;
/// as teclas "estendidas" (setas, Home, Ctrl/Alt da direita...) têm código próprio.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
pub fn tecla_linux(sc: u16, estendida: bool) -> Option<u16> {
    if !estendida {
        return match sc {
            0x01..=0x58 => Some(sc),
            0x73 => Some(89), // KEY_RO (ABNT /?)
            _ => None,
        };
    }
    match sc {
        0x1C => Some(96),  // KEY_KPENTER
        0x1D => Some(97),  // KEY_RIGHTCTRL
        0x35 => Some(98),  // KEY_KPSLASH
        0x38 => Some(100), // KEY_RIGHTALT
        0x47 => Some(102), // KEY_HOME
        0x48 => Some(103), // KEY_UP
        0x49 => Some(104), // KEY_PAGEUP
        0x4B => Some(105), // KEY_LEFT
        0x4D => Some(106), // KEY_RIGHT
        0x4F => Some(107), // KEY_END
        0x50 => Some(108), // KEY_DOWN
        0x51 => Some(109), // KEY_PAGEDOWN
        0x52 => Some(110), // KEY_INSERT
        0x53 => Some(111), // KEY_DELETE
        _ => None,
    }
}

/// O nome do processo bate com o executável do jogo? No Linux o nome vem cortado em 15 letras
/// ("eldenring-win64" para "eldenring-win64-shipping.exe"), então vale o começo.
pub fn mesmo_programa(processo: &str, exe: &str) -> bool {
    processo == exe || (processo.chars().count() == 15 && exe.starts_with(processo))
}

/// O controle no formato do Linux (evdev, como o driver xpad do controle de Xbox): (tipo, código, valor).
/// Tipo 1 = botão, 3 = eixo. O Y dos analógicos é invertido (no XInput, para cima é positivo).
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
pub fn pad_linux(p: &Pad) -> Vec<(u16, u16, i32)> {
    const BOTOES: [(u16, u16); 10] = [
        (0x1000, 0x130), // A → BTN_SOUTH
        (0x2000, 0x131), // B → BTN_EAST
        (0x4000, 0x133), // X → BTN_NORTH (como o xpad)
        (0x8000, 0x134), // Y → BTN_WEST
        (0x0100, 0x136), // LB → BTN_TL
        (0x0200, 0x137), // RB → BTN_TR
        (0x0020, 0x13a), // Back → BTN_SELECT
        (0x0010, 0x13b), // Start → BTN_START
        (0x0040, 0x13d), // L3 → BTN_THUMBL
        (0x0080, 0x13e), // R3 → BTN_THUMBR
    ];
    let b = p.b & BOTOES_PERMITIDOS;
    let mut v: Vec<(u16, u16, i32)> = BOTOES.iter().map(|(bit, code)| (1, *code, i32::from(b & bit != 0))).collect();
    let inv = |y: i16| (-(y as i32)).clamp(-32768, 32767);
    let hat = |menos: u16, mais: u16| i32::from(b & mais != 0) - i32::from(b & menos != 0);
    v.extend([
        (3, 0x00, p.lx as i32),         // ABS_X
        (3, 0x01, inv(p.ly)),           // ABS_Y
        (3, 0x03, p.rx as i32),         // ABS_RX
        (3, 0x04, inv(p.ry)),           // ABS_RY
        (3, 0x02, p.lt as i32),         // ABS_Z (gatilho esquerdo)
        (3, 0x05, p.rt as i32),         // ABS_RZ (gatilho direito)
        (3, 0x10, hat(0x0004, 0x0008)), // ABS_HAT0X: esquerda -1, direita 1
        (3, 0x11, hat(0x0001, 0x0002)), // ABS_HAT0Y: cima -1, baixo 1
    ]);
    v
}

/// Quanto mexer o mouse (relativo) para chegar no ponto: o Linux não tem "mover para", então o app vê onde
/// o ponteiro está e anda a diferença (até 400 por vez; o próximo movimento corrige o resto).
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
pub fn passo_ate(alvo: (i32, i32), agora: (i32, i32)) -> (i32, i32) {
    ((alvo.0 - agora.0).clamp(-400, 400), (alvo.1 - agora.1).clamp(-400, 400))
}

/// O ponto (0 a 1) dentro da área do jogo, em pixels da tela.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
pub fn ponto_na_area(x: f64, y: f64, area: (i32, i32, i32, i32)) -> (i32, i32) {
    let (ax, ay, w, h) = area;
    (
        ax + (x.clamp(0.0, 1.0) * (w.max(1) - 1) as f64).round() as i32,
        ay + (y.clamp(0.0, 1.0) * (h.max(1) - 1) as f64).round() as i32,
    )
}

#[cfg(windows)]
pub use win as plat;
#[cfg(target_os = "linux")]
pub use lin as plat;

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

    /// Nada a preparar no Windows (o SendInput já existe); no Linux é aqui que nascem os dispositivos virtuais.
    pub fn abrir() -> Result<(), String> {
        Ok(())
    }

    pub fn fechar() {}

    pub fn botao(hwnd: isize, b: u8, apertar: bool) {
        prender(hwnd);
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

    /// O ponteiro já fica preso na janela do jogo (ClipCursor), então a roda só chega nele.
    pub fn roda(_h: isize, dy: i32) {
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
    pub fn confirmar(jogo: &str, quem: &str, atalho: &str) -> bool {
        let titulo: Vec<u16> = "Call dos Games — passar o controle\0".encode_utf16().collect();
        let texto: Vec<u16> = format!("{}\0", super::texto_confirmacao(jogo, quem, atalho)).encode_utf16().collect();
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
    pub fn ligar_controle() -> Result<Sender<super::Pad>, String> {
        let (tx, rx) = mpsc::channel::<super::Pad>();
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
            while let Ok(p) = rx.recv() {
                let estado = vigem_client::XGamepad {
                    buttons: vigem_client::XButtons { raw: p.b & super::BOTOES_PERMITIDOS },
                    left_trigger: p.lt,
                    right_trigger: p.rt,
                    thumb_lx: p.lx,
                    thumb_ly: p.ly,
                    thumb_rx: p.rx,
                    thumb_ry: p.ry,
                };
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


/* ------------------------------------------------------------------ Linux */
// Teclado, mouse e controle virtuais pelo uinput do kernel (vale no X11 e no Wayland, como o Steam faz).
// "Jogo na frente" e a área dele vêm do X11; no Wayland, pelo XWayland, onde rodam os jogos do Proton/Wine.
// Jogo nativo de Wayland nunca conta como "na frente", então ali o controle não chega (de propósito).

#[cfg(target_os = "linux")]
pub mod lin {
    use super::Pad;
    use evdev::uinput::VirtualDevice;
    use evdev::{AbsInfo, AbsoluteAxisCode, AttributeSet, BusType, InputEvent, InputId, KeyCode, RelativeAxisCode, UinputAbsSetup};
    use std::sync::mpsc::{self, Sender};
    use std::sync::Mutex;
    use x11rb::connection::Connection;
    use x11rb::protocol::xproto::{AtomEnum, ConnectionExt, Window};
    use x11rb::rust_connection::RustConnection;

    pub const SEM_UINPUT: &str = "No Linux, o app precisa de acesso ao /dev/uinput para passar o controle (o mesmo que o Steam usa para controles). \
Rode uma vez no terminal e tente de novo: echo 'KERNEL==\"uinput\", SUBSYSTEM==\"misc\", TAG+=\"uaccess\", OPTIONS+=\"static_node=uinput\"' | \
sudo tee /etc/udev/rules.d/60-calldosgames-uinput.rules && sudo modprobe uinput && sudo udevadm control --reload && sudo udevadm trigger";

    struct X {
        c: RustConnection,
        raiz: Window,
        ativa: u32,
        pid: u32,
        lista: u32,
    }

    struct Disp {
        teclado: VirtualDevice,
        mouse: VirtualDevice,
    }

    static XC: Mutex<Option<X>> = Mutex::new(None);
    static DISP: Mutex<Option<Disp>> = Mutex::new(None);

    fn conectar() -> Option<X> {
        let (c, n) = x11rb::connect(None).ok()?;
        let raiz = c.setup().roots.get(n)?.root;
        let atomo = |nome: &[u8]| -> Option<u32> { Some(c.intern_atom(false, nome).ok()?.reply().ok()?.atom) };
        let ativa = atomo(b"_NET_ACTIVE_WINDOW")?;
        let pid = atomo(b"_NET_WM_PID")?;
        let lista = atomo(b"_NET_CLIENT_LIST")?;
        Some(X { c, raiz, ativa, pid, lista })
    }

    fn com_x<T>(f: impl FnOnce(&X) -> Option<T>) -> Option<T> {
        let mut g = XC.lock().unwrap_or_else(|e| e.into_inner());
        if g.is_none() {
            *g = conectar();
        }
        let r = g.as_ref().and_then(f);
        if r.is_none() {
            // a conexão pode ter caído (XWayland reiniciou): na próxima tenta de novo
            *g = None;
        }
        r
    }

    fn prop32(x: &X, w: Window, atomo: u32, tipo: AtomEnum, n: u32) -> Vec<u32> {
        x.c.get_property(false, w, atomo, tipo, 0, n)
            .ok()
            .and_then(|r| r.reply().ok())
            .and_then(|r| r.value32().map(|v| v.collect()))
            .unwrap_or_default()
    }

    fn pid_da(x: &X, w: Window) -> Option<u32> {
        prop32(x, w, x.pid, AtomEnum::CARDINAL, 1).first().copied()
    }

    pub fn jogo_na_frente(pids: &[u32]) -> bool {
        com_x(|x| {
            let w = prop32(x, x.raiz, x.ativa, AtomEnum::WINDOW, 1).first().copied().unwrap_or(0);
            Some(w != 0 && pid_da(x, w).is_some_and(|p| pids.contains(&p)))
        })
        .unwrap_or(false)
    }

    pub fn janela_do_jogo(pids: &[u32]) -> Option<isize> {
        com_x(|x| {
            let mut melhor: Option<(Window, i64)> = None;
            for w in prop32(x, x.raiz, x.lista, AtomEnum::WINDOW, 4096) {
                if !pid_da(x, w).is_some_and(|p| pids.contains(&p)) {
                    continue;
                }
                let Some(g) = x.c.get_geometry(w).ok().and_then(|r| r.reply().ok()) else { continue };
                let area = g.width as i64 * g.height as i64;
                if area > 0 && melhor.is_none_or(|(_, a)| area > a) {
                    melhor = Some((w, area));
                }
            }
            Some(melhor.map(|(w, _)| w as isize))
        })
        .flatten()
    }

    pub fn janela_existe(h: isize) -> bool {
        com_x(|x| Some(x.c.get_geometry(h as Window).ok()?.reply().is_ok())).unwrap_or(false)
    }

    /// Área do jogo na tela (x, y, largura, altura).
    pub fn area_do_jogo(h: isize) -> Option<(i32, i32, i32, i32)> {
        com_x(|x| {
            let w = h as Window;
            let g = x.c.get_geometry(w).ok()?.reply().ok()?;
            let t = x.c.translate_coordinates(w, x.raiz, 0, 0).ok()?.reply().ok()?;
            Some((t.dst_x as i32, t.dst_y as i32, g.width as i32, g.height as i32))
        })
    }

    fn ponteiro() -> Option<(i32, i32)> {
        com_x(|x| {
            let p = x.c.query_pointer(x.raiz).ok()?.reply().ok()?;
            Some((p.root_x as i32, p.root_y as i32))
        })
    }

    fn dentro(h: isize) -> bool {
        match (area_do_jogo(h), ponteiro()) {
            (Some((ax, ay, w, hh)), Some((px, py))) => px >= ax && py >= ay && px < ax + w && py < ay + hh,
            _ => false,
        }
    }

    fn erro(e: std::io::Error) -> String {
        match e.kind() {
            std::io::ErrorKind::PermissionDenied | std::io::ErrorKind::NotFound => SEM_UINPUT.to_string(),
            _ => format!("Não deu para criar o teclado virtual: {e}"),
        }
    }

    /// Cria o teclado e o mouse virtuais (somem no `fechar`, e o kernel solta tudo o que estava apertado).
    pub fn abrir() -> Result<(), String> {
        let mut g = DISP.lock().unwrap_or_else(|e| e.into_inner());
        if g.is_some() {
            return Ok(());
        }
        let mut teclas = AttributeSet::<KeyCode>::new();
        for c in 1..=111u16 {
            teclas.insert(KeyCode(c));
        }
        let teclado = VirtualDevice::builder().map_err(erro)?.name("Call dos Games - teclado").with_keys(&teclas).map_err(erro)?.build().map_err(erro)?;
        let mut botoes = AttributeSet::<KeyCode>::new();
        for b in [KeyCode::BTN_LEFT, KeyCode::BTN_RIGHT, KeyCode::BTN_MIDDLE] {
            botoes.insert(b);
        }
        let mut eixos = AttributeSet::<RelativeAxisCode>::new();
        for e in [RelativeAxisCode::REL_X, RelativeAxisCode::REL_Y, RelativeAxisCode::REL_WHEEL] {
            eixos.insert(e);
        }
        let mouse = VirtualDevice::builder()
            .map_err(erro)?
            .name("Call dos Games - mouse")
            .with_keys(&botoes)
            .map_err(erro)?
            .with_relative_axes(&eixos)
            .map_err(erro)?
            .build()
            .map_err(erro)?;
        *g = Some(Disp { teclado, mouse });
        Ok(())
    }

    pub fn fechar() {
        DISP.lock().unwrap_or_else(|e| e.into_inner()).take();
    }

    fn emitir(mouse: bool, ev: &[InputEvent]) {
        if let Some(d) = DISP.lock().unwrap_or_else(|e| e.into_inner()).as_mut() {
            let _ = if mouse { d.mouse.emit(ev) } else { d.teclado.emit(ev) };
        }
    }

    pub fn tecla(sc: u16, estendida: bool, apertar: bool) {
        if let Some(k) = super::tecla_linux(sc, estendida) {
            emitir(false, &[InputEvent::new(1, k, i32::from(apertar))]);
        }
    }

    fn rel(dx: i32, dy: i32) {
        let mut ev = Vec::with_capacity(2);
        if dx != 0 {
            ev.push(InputEvent::new(2, RelativeAxisCode::REL_X.0, dx));
        }
        if dy != 0 {
            ev.push(InputEvent::new(2, RelativeAxisCode::REL_Y.0, dy));
        }
        if !ev.is_empty() {
            emitir(true, &ev);
        }
    }

    pub fn mover(h: isize, x: f64, y: f64) {
        let (Some(area), Some(agora)) = (area_do_jogo(h), ponteiro()) else { return };
        let (dx, dy) = super::passo_ate(super::ponto_na_area(x, y, area), agora);
        rel(dx, dy);
    }

    pub fn mover_rel(_h: isize, dx: i32, dy: i32) {
        rel(dx.clamp(-400, 400), dy.clamp(-400, 400));
    }

    /// Sem como prender o ponteiro no Wayland: o clique só sai com o ponteiro em cima do jogo.
    pub fn botao(h: isize, b: u8, apertar: bool) {
        if apertar && !dentro(h) {
            return;
        }
        let code = match b {
            0 => KeyCode::BTN_LEFT,
            1 => KeyCode::BTN_MIDDLE,
            2 => KeyCode::BTN_RIGHT,
            _ => return,
        };
        emitir(true, &[InputEvent::new(1, code.0, i32::from(apertar))]);
    }

    /// Igual ao clique: a roda só sai com o ponteiro em cima do jogo (senão rolaria a janela de baixo dele).
    pub fn roda(h: isize, dy: i32) {
        if !dentro(h) {
            return;
        }
        emitir(true, &[InputEvent::new(2, RelativeAxisCode::REL_WHEEL.0, dy.clamp(-5, 5))]);
    }

    pub fn prender(_h: isize) {}

    pub fn soltar_ponteiro() {}

    /// No Linux o controle virtual não precisa de driver: se o teclado nasceu, o controle também nasce.
    pub fn tem_driver_de_controle() -> bool {
        true
    }

    /// Controle de Xbox virtual (mesmo fabricante e modelo, para o Steam/SDL reconhecerem os botões).
    pub fn ligar_controle() -> Result<Sender<Pad>, String> {
        let mut botoes = AttributeSet::<KeyCode>::new();
        for (_, code, _) in super::pad_linux(&Pad::default()).iter().filter(|(t, _, _)| *t == 1) {
            botoes.insert(KeyCode(*code));
        }
        let eixo = |code: AbsoluteAxisCode, min: i32, max: i32, fuzz: i32, flat: i32| UinputAbsSetup::new(code, AbsInfo::new(0, min, max, fuzz, flat, 0));
        let mut dev = VirtualDevice::builder()
            .map_err(erro)?
            .name("Microsoft X-Box 360 pad (Call dos Games)")
            .input_id(InputId::new(BusType::BUS_USB, 0x045e, 0x028e, 0x0110))
            .with_keys(&botoes)
            .map_err(erro)?
            .with_absolute_axis(&eixo(AbsoluteAxisCode::ABS_X, -32768, 32767, 16, 128))
            .map_err(erro)?
            .with_absolute_axis(&eixo(AbsoluteAxisCode::ABS_Y, -32768, 32767, 16, 128))
            .map_err(erro)?
            .with_absolute_axis(&eixo(AbsoluteAxisCode::ABS_RX, -32768, 32767, 16, 128))
            .map_err(erro)?
            .with_absolute_axis(&eixo(AbsoluteAxisCode::ABS_RY, -32768, 32767, 16, 128))
            .map_err(erro)?
            .with_absolute_axis(&eixo(AbsoluteAxisCode::ABS_Z, 0, 255, 0, 0))
            .map_err(erro)?
            .with_absolute_axis(&eixo(AbsoluteAxisCode::ABS_RZ, 0, 255, 0, 0))
            .map_err(erro)?
            .with_absolute_axis(&eixo(AbsoluteAxisCode::ABS_HAT0X, -1, 1, 0, 0))
            .map_err(erro)?
            .with_absolute_axis(&eixo(AbsoluteAxisCode::ABS_HAT0Y, -1, 1, 0, 0))
            .map_err(erro)?
            .build()
            .map_err(erro)?;
        let (tx, rx) = mpsc::channel::<Pad>();
        std::thread::spawn(move || {
            let ev = |p: &Pad| super::pad_linux(p).into_iter().map(|(t, c, v)| InputEvent::new(t, c, v)).collect::<Vec<_>>();
            while let Ok(mut p) = rx.recv() {
                // só o estado mais recente importa: a fila nunca cresce, nem atrasa o "soltar tudo"
                while let Ok(depois) = rx.try_recv() {
                    p = depois;
                }
                if dev.emit(&ev(&p)).is_err() {
                    break;
                }
            }
            // solta tudo antes de o controle sumir
            let _ = dev.emit(&ev(&Pad::default()));
        });
        Ok(tx)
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
    fn linux_teclas_controle_e_nome_de_processo() {
        assert_eq!(tecla_linux(0x1E, false), Some(30), "A");
        assert_eq!(tecla_linux(0x58, false), Some(88), "F12");
        assert_eq!(tecla_linux(0x48, true), Some(103), "seta para cima");
        assert_eq!(tecla_linux(0x1D, true), Some(97), "Ctrl da direita");
        assert_eq!(tecla_linux(0x5B, true), None, "Windows/Super nunca");
        // toda tecla que o site manda tem código no Linux
        for c in ["KeyQ", "Digit5", "F11", "Space", "ArrowLeft", "NumpadEnter", "Delete", "IntlRo", "ShiftRight"] {
            let (sc, ext) = scancode(c).unwrap();
            assert!(tecla_linux(sc, ext).is_some(), "{c}");
        }
        let ctrl_alt: HashSet<String> = ["ControlLeft".to_string(), "AltLeft".to_string()].into();
        assert!(!permitido("F2", &ctrl_alt), "Ctrl+Alt+F2 troca de terminal");
        assert!(!permitido("Backspace", &ctrl_alt));
        assert!(permitido("KeyW", &ctrl_alt));

        assert!(mesmo_programa("eldenring.exe", "eldenring.exe"));
        assert!(mesmo_programa("hollow_knight.e", "hollow_knight.exe"), "cortado em 15 letras");
        assert!(!mesmo_programa("hollow", "hollow_knight.exe"), "começo curto não vale");

        let p = Pad { b: 0x1000 | 0x0001 | 0x0400, lt: 255, ly: 32767, ry: -32768, ..Pad::default() };
        let v = pad_linux(&p);
        assert!(v.contains(&(1, 0x130, 1)), "A");
        assert!(v.contains(&(3, 0x11, -1)), "cruz para cima");
        assert!(v.contains(&(3, 0x01, -32767)), "analógico para cima vira negativo");
        assert!(v.contains(&(3, 0x04, 32767)), "sem estourar o i16");
        assert!(v.contains(&(3, 0x02, 255)), "gatilho");
        assert!(!v.iter().any(|(t, c, _)| *t == 1 && *c == 0x13c), "Guide nunca");

        assert_eq!(ponto_na_area(0.5, 1.0, (100, 50, 801, 601)), (500, 650));
        assert_eq!(passo_ate((1000, 10), (0, 0)), (400, 10));
    }

    #[test]
    fn jogos_com_anti_cheat_ficam_de_fora() {
        assert!(BLOQUEADOS.contains(&"valorant-win64-shipping.exe"));
        assert!(BLOQUEADOS.iter().all(|e| *e == e.to_lowercase()));
    }

    #[test]
    fn atalhos_de_retomar() {
        assert_eq!(nome_atalho("ctrl+shift+f12"), "Ctrl+Shift+F12");
        assert_eq!(ATALHOS_PANICO[0], "ctrl+shift+f12");
        // nenhum atalho de reserva pode ser algo que quem joga consegue mandar sem querer como Alt+F4/Tab
        assert!(ATALHOS_PANICO.iter().all(|a| a.ends_with("f12") || a.ends_with("f11")));
        assert!(texto_confirmacao("X", "Y", "Ctrl+Alt+F12").contains("Ctrl+Alt+F12"));
    }
}
