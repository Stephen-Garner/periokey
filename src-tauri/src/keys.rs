#[cfg(target_os = "windows")]
mod win {
    use super::{
        build_foreground_report, elevation_from, named_vk, target_matches, title_fits, type_each,
        ElevationState, ForegroundReport, STOPPED_UP_TO,
    };
    use crate::Key;
    use std::sync::atomic::Ordering;
    use std::{thread, time::Duration};
    use windows_sys::Win32::Foundation::{
        CloseHandle, GetLastError, HANDLE, HWND, LPARAM, LRESULT, WPARAM,
    };
    use windows_sys::Win32::Security::{
        GetTokenInformation, TokenElevation, TOKEN_ELEVATION, TOKEN_QUERY,
    };
    use windows_sys::Win32::System::Threading::{
        GetCurrentProcess, OpenProcess, OpenProcessToken, QueryFullProcessImageNameW,
        PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION,
    };
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
        GetAsyncKeyState, MapVirtualKeyW, SendInput, VkKeyScanW, INPUT, INPUT_0, INPUT_KEYBOARD,
        KEYBDINPUT, KEYBD_EVENT_FLAGS, KEYEVENTF_EXTENDEDKEY, KEYEVENTF_KEYUP, MAPVK_VK_TO_VSC,
        VK_CONTROL, VK_LWIN, VK_MENU, VK_RWIN, VK_SHIFT,
    };
    use windows_sys::Win32::UI::Shell::{DefSubclassProc, SetWindowSubclass};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetForegroundWindow, GetGUIThreadInfo, GetParent, GetWindowLongPtrW, GetWindowTextW,
        GetWindowThreadProcessId, IsIconic, SetWindowLongPtrW, SetWindowPos, ShowWindow,
        GUITHREADINFO, GWL_EXSTYLE, HWND_TOPMOST, MA_NOACTIVATE, SWP_FRAMECHANGED, SWP_NOACTIVATE,
        SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER, SW_HIDE, SW_SHOWNOACTIVATE, WM_MOUSEACTIVATE,
        WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW,
    };

    // why: titles hold patient names; they are compared here and never returned or logged.
    fn title_has(hwnd: HWND, window_match: &str) -> bool {
        let mut buf = [0u16; 512];
        let len = unsafe { GetWindowTextW(hwnd, buf.as_mut_ptr(), buf.len() as i32) };
        len > 0
            && title_fits(
                &String::from_utf16_lossy(&buf[..len as usize]),
                window_match,
            )
    }

    // why: the path of the program file holds no patient data; it is compared, never returned.
    fn program_path(hwnd: HWND) -> Option<String> {
        let mut pid = 0u32;
        unsafe { GetWindowThreadProcessId(hwnd, &mut pid) };
        if pid == 0 {
            return None;
        }
        let process = unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid) };
        if process.is_null() {
            return None;
        }
        let path = image_path(process);
        unsafe { CloseHandle(process) };
        path
    }

    fn image_path(process: HANDLE) -> Option<String> {
        let mut buf = [0u16; 1024];
        let mut len = buf.len() as u32;
        let ok = unsafe {
            QueryFullProcessImageNameW(process, PROCESS_NAME_WIN32, buf.as_mut_ptr(), &mut len)
        };
        (ok != 0).then(|| String::from_utf16_lossy(&buf[..len as usize]))
    }

    // why: Windows blocks keystrokes from a standard program into an admin one (UIPI), so the
    // office must learn before Live mode whether either side runs as admin. Err holds the
    // Windows error code so a refused token can be told apart from other failures.
    fn token_elevated(process: HANDLE) -> Result<bool, u32> {
        let mut token: HANDLE = std::ptr::null_mut();
        if unsafe { OpenProcessToken(process, TOKEN_QUERY, &mut token) } == 0 {
            return Err(unsafe { GetLastError() });
        }
        let mut elevation = TOKEN_ELEVATION::default();
        let mut len = 0u32;
        let ok = unsafe {
            GetTokenInformation(
                token,
                TokenElevation,
                &mut elevation as *mut TOKEN_ELEVATION as *mut core::ffi::c_void,
                size_of::<TOKEN_ELEVATION>() as u32,
                &mut len,
            )
        };
        let error = if ok == 0 {
            unsafe { GetLastError() }
        } else {
            0
        };
        unsafe { CloseHandle(token) };
        if ok == 0 {
            Err(error)
        } else {
            Ok(elevation.TokenIsElevated != 0)
        }
    }

    // why: GetCurrentProcess returns a stand-in handle that must not be closed.
    pub fn self_is_elevated() -> Option<bool> {
        token_elevated(unsafe { GetCurrentProcess() }).ok()
    }

    // why: the full path stays here; only its file name leaves, through build_foreground_report.
    fn inspect_process(hwnd: HWND) -> (Option<String>, ElevationState) {
        let mut pid = 0u32;
        unsafe { GetWindowThreadProcessId(hwnd, &mut pid) };
        if pid == 0 {
            return (None, ElevationState::Unknown);
        }
        let process = unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid) };
        if process.is_null() {
            return (None, elevation_from(Err(unsafe { GetLastError() })));
        }
        let path = image_path(process);
        let elevation = elevation_from(token_elevated(process));
        unsafe { CloseHandle(process) };
        (path, elevation)
    }

    pub fn detect_foreground(window_match: &str, program_match: &str) -> ForegroundReport {
        let self_elevated = self_is_elevated();
        let front = unsafe { GetForegroundWindow() };
        if front.is_null() {
            return build_foreground_report(
                true,
                false,
                None,
                program_match,
                false,
                self_elevated,
                ElevationState::Unknown,
            );
        }
        let (path, target) = inspect_process(front);
        let title = title_matches(front, window_match);
        build_foreground_report(
            true,
            true,
            path.as_deref(),
            program_match,
            title,
            self_elevated,
            target,
        )
    }

    fn matches(front: HWND, window_match: &str, program: &str) -> bool {
        target_matches(program_path(front).as_deref(), program, || {
            title_matches(front, window_match)
        })
    }

    // why: a Perio Exam left open behind another Eaglesoft window must not match, so only the
    // control that has keyboard focus and the windows that contain it are checked.
    fn title_matches(front: HWND, window_match: &str) -> bool {
        if window_match.trim().is_empty() {
            return false;
        }
        let mut info: GUITHREADINFO = unsafe { std::mem::zeroed() };
        info.cbSize = size_of::<GUITHREADINFO>() as u32;
        let thread = unsafe { GetWindowThreadProcessId(front, std::ptr::null_mut()) };
        let mut hwnd =
            if unsafe { GetGUIThreadInfo(thread, &mut info) } != 0 && !info.hwndFocus.is_null() {
                info.hwndFocus
            } else {
                front
            };
        for _ in 0..32 {
            if hwnd.is_null() {
                return false;
            }
            if unsafe { IsIconic(hwnd) } == 0 && title_has(hwnd, window_match) {
                return true;
            }
            if hwnd == front {
                return false;
            }
            hwnd = unsafe { GetParent(hwnd) };
        }
        false
    }

    pub fn focus_check(window_match: &str, program_match: &str) -> &'static str {
        let hwnd = unsafe { GetForegroundWindow() };
        if hwnd.is_null() {
            return "EMPTY";
        }
        let mut buf = [0u16; 2];
        if unsafe { GetWindowTextW(hwnd, buf.as_mut_ptr(), 2) } == 0 {
            return "EMPTY";
        }
        if matches(hwnd, window_match, program_match) {
            "MATCH"
        } else {
            "MISMATCH"
        }
    }

    fn input(vk: u16, flags: KEYBD_EVENT_FLAGS) -> INPUT {
        let scan = unsafe { MapVirtualKeyW(vk as u32, MAPVK_VK_TO_VSC) } as u16;
        INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 {
                ki: KEYBDINPUT {
                    wVk: vk,
                    wScan: scan,
                    dwFlags: flags,
                    time: 0,
                    dwExtraInfo: 0,
                },
            },
        }
    }

    fn virtual_key(key: &Key) -> Result<Vec<INPUT>, String> {
        let mut mods: Vec<u16> = key
            .mods
            .iter()
            .map(|m| match m.as_str() {
                "ctrl" => Ok(VK_CONTROL),
                "alt" => Ok(VK_MENU),
                "shift" => Ok(VK_SHIFT),
                _ => Err("unknown modifier".to_string()),
            })
            .collect::<Result<_, _>>()?;
        let named = named_vk(&key.key).map(|(vk, extended)| {
            let flags: KEYBD_EVENT_FLAGS = if extended { KEYEVENTF_EXTENDEDKEY } else { 0 };
            (vk, flags)
        });
        let (vk, flags) = match named {
            Some(found) => found,
            None => {
                let mut chars = key.key.encode_utf16();
                let (Some(ch), None) = (chars.next(), chars.next()) else {
                    return Err("unknown key".into());
                };
                let scan = unsafe { VkKeyScanW(ch) };
                if scan == -1 {
                    return Err("key not on this keyboard layout".into());
                }
                let shift = (scan >> 8) & 0xff;
                for (bit, vk) in [(1, VK_SHIFT), (2, VK_CONTROL), (4, VK_MENU)] {
                    if shift & bit != 0 && !mods.contains(&vk) {
                        mods.push(vk);
                    }
                }
                ((scan & 0xff) as u16, 0)
            }
        };
        let mut inputs: Vec<INPUT> = mods.iter().map(|m| input(*m, 0)).collect();
        inputs.push(input(vk, flags));
        inputs.push(input(vk, flags | KEYEVENTF_KEYUP));
        inputs.extend(mods.iter().rev().map(|m| input(*m, KEYEVENTF_KEYUP)));
        Ok(inputs)
    }

    // why: a held Ctrl turns "3" into Ctrl+3, which the dental software reads as a different command.
    fn modifier_held() -> bool {
        [VK_CONTROL, VK_MENU, VK_SHIFT, VK_LWIN, VK_RWIN]
            .iter()
            .any(|vk| unsafe { GetAsyncKeyState(*vk as i32) } as u16 & 0x8000 != 0)
    }

    pub fn send_keys(
        keys: &[Key],
        delay_ms: u64,
        window_match: &str,
        program_match: &str,
        token: u64,
    ) -> String {
        send_checked(keys, delay_ms, window_match, program_match, || {
            token <= STOPPED_UP_TO.load(Ordering::SeqCst)
        })
    }

    // why: the Settings key tester types through the same focus, program, and modifier checks
    // as the pill, but never reads the pill's Stop counter, so a test cannot stop a phrase.
    pub fn test_send_keys(
        keys: &[Key],
        delay_ms: u64,
        window_match: &str,
        program_match: &str,
    ) -> String {
        send_checked(keys, delay_ms, window_match, program_match, || false)
    }

    fn send_checked(
        keys: &[Key],
        delay_ms: u64,
        window_match: &str,
        program_match: &str,
        stopped: impl Fn() -> bool,
    ) -> String {
        let presses = match keys.iter().map(virtual_key).collect::<Result<Vec<_>, _>>() {
            Ok(presses) => presses,
            Err(message) => return format!("ERR {message}"),
        };
        let target = unsafe { GetForegroundWindow() };
        if target.is_null() || !matches(target, window_match, program_match) {
            return "LOST_FOCUS 0".into();
        }
        type_each(
            presses.len(),
            stopped,
            |sent| {
                let front = unsafe { GetForegroundWindow() };
                if front != target || !matches(front, window_match, program_match) {
                    return Some(format!("LOST_FOCUS {sent}"));
                }
                if modifier_held() {
                    return Some(format!(
                        "ERR Ctrl, Alt, Shift, or Windows key held down after {sent} keys"
                    ));
                }
                None
            },
            |sent| {
                let inputs = &presses[sent];
                let count = unsafe {
                    SendInput(
                        inputs.len() as u32,
                        inputs.as_ptr(),
                        size_of::<INPUT>() as i32,
                    )
                };
                if count as usize != inputs.len() {
                    return Err("ERR Windows blocked the keystroke".into());
                }
                thread::sleep(Duration::from_millis(delay_ms));
                Ok(())
            },
        )
    }

    unsafe extern "system" fn no_activate(
        hwnd: HWND,
        msg: u32,
        wparam: WPARAM,
        lparam: LPARAM,
        _id: usize,
        _data: usize,
    ) -> LRESULT {
        if msg == WM_MOUSEACTIVATE {
            return MA_NOACTIVATE as LRESULT;
        }
        DefSubclassProc(hwnd, msg, wparam, lparam)
    }

    pub fn show_without_focus(window: &tauri::WebviewWindow) {
        let Ok(handle) = window.hwnd() else { return };
        let hwnd = handle.0 as HWND;
        unsafe {
            let style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
            SetWindowLongPtrW(
                hwnd,
                GWL_EXSTYLE,
                style | (WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW) as isize,
            );
            SetWindowSubclass(hwnd, Some(no_activate), 1, 0);
            SetWindowPos(
                hwnd,
                std::ptr::null_mut(),
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED,
            );
            ShowWindow(hwnd, SW_SHOWNOACTIVATE);
            SetWindowPos(
                hwnd,
                HWND_TOPMOST,
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
            );
        }
    }

    // why: the pill is shown with ShowWindow, so it is hidden the same way to keep one record of it.
    pub fn hide(window: &tauri::WebviewWindow) {
        if let Ok(handle) = window.hwnd() {
            unsafe { ShowWindow(handle.0 as HWND, SW_HIDE) };
        }
    }

    #[cfg(test)]
    mod tests {
        use super::{named_vk, self_is_elevated};
        use windows_sys::Win32::Foundation::ERROR_ACCESS_DENIED;

        // why: elevation_from spells the code as a number so macOS can test it.
        #[test]
        fn access_denied_code_equals_the_windows_constant() {
            assert_eq!(super::super::ACCESS_DENIED, ERROR_ACCESS_DENIED);
        }

        #[test]
        fn this_process_can_read_its_own_admin_state() {
            assert!(self_is_elevated().is_some());
        }

        use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
            VK_BACK, VK_DELETE, VK_DOWN, VK_F1, VK_F12, VK_LEFT, VK_RETURN, VK_RIGHT, VK_SPACE,
            VK_TAB, VK_UP,
        };

        // why: named_vk spells the codes as numbers so macOS can test it; they must equal Windows' own.
        #[test]
        fn named_codes_equal_the_windows_constants() {
            for (name, vk) in [
                ("backspace", VK_BACK),
                ("delete", VK_DELETE),
                ("left", VK_LEFT),
                ("right", VK_RIGHT),
                ("up", VK_UP),
                ("down", VK_DOWN),
                ("tab", VK_TAB),
                ("enter", VK_RETURN),
                ("space", VK_SPACE),
                ("f1", VK_F1),
                ("f12", VK_F12),
            ] {
                assert_eq!(named_vk(name).map(|(code, _)| code), Some(vk), "{name}");
            }
        }
    }
}

use std::sync::atomic::{AtomicU64, Ordering};

// why: Stop in the pill must reach a phrase that is already typing. Each phrase carries a
// number, and a phrase quits before its next key once Stop has covered its number.
static STOPPED_UP_TO: AtomicU64 = AtomicU64::new(0);

pub fn stop_typing(up_to: u64) {
    STOPPED_UP_TO.fetch_max(up_to, Ordering::SeqCst);
}

// why: virtual-key codes are written as numbers, not windows-sys names, so this table runs and
// is tested on every OS. The bool says the key needs the extended-key flag.
#[cfg(any(target_os = "windows", test))]
fn named_vk(key: &str) -> Option<(u16, bool)> {
    let found = match key {
        "backspace" => (0x08, false),
        "delete" => (0x2E, true),
        "left" => (0x25, true),
        "right" => (0x27, true),
        "up" => (0x26, true),
        "down" => (0x28, true),
        "tab" => (0x09, false),
        "enter" => (0x0D, false),
        "space" => (0x20, false),
        "f1" => (0x70, false),
        "f2" => (0x71, false),
        "f3" => (0x72, false),
        "f4" => (0x73, false),
        "f5" => (0x74, false),
        "f6" => (0x75, false),
        "f7" => (0x76, false),
        "f8" => (0x77, false),
        "f9" => (0x78, false),
        "f10" => (0x79, false),
        "f11" => (0x7A, false),
        "f12" => (0x7B, false),
        _ => return None,
    };
    Some(found)
}

// why: any program can copy a window title, so the program that owns the window must match
// too, by its file name. `wanted` may list several names split by commas (chrome.exe,
// msedge.exe). An empty or comma-only list means the office has not checked it yet: no match.
fn program_is(path: &str, wanted: &str) -> bool {
    let Some(name) = path.rsplit(['\\', '/']).next() else {
        return false;
    };
    wanted
        .split(',')
        .map(str::trim)
        .filter(|entry| !entry.is_empty())
        .any(|entry| name.eq_ignore_ascii_case(entry))
}

// why: a blank or spaces-only filter would match any title with a space, so it matches nothing.
#[cfg(any(target_os = "windows", test))]
fn title_fits(title: &str, window_match: &str) -> bool {
    let needle = window_match.trim().to_lowercase();
    !needle.is_empty() && title.to_lowercase().contains(&needle)
}

#[cfg(any(target_os = "windows", test))]
fn target_matches(path: Option<&str>, program: &str, title: impl FnOnce() -> bool) -> bool {
    path.is_some_and(|path| program_is(path, program)) && title()
}

// why: checks Stop before every key, so the reply says how many keys really went out.
#[cfg(any(target_os = "windows", test))]
fn type_each(
    count: usize,
    stopped: impl Fn() -> bool,
    mut check: impl FnMut(usize) -> Option<String>,
    mut send: impl FnMut(usize) -> Result<(), String>,
) -> String {
    for sent in 0..count {
        if stopped() {
            return format!("STOPPED {sent}");
        }
        if let Some(reply) = check(sent) {
            return reply;
        }
        if let Err(reply) = send(sent) {
            return reply;
        }
    }
    "OK".into()
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ElevationState {
    Standard,
    Elevated,
    AccessDenied,
    Unknown,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "snake_case")]
pub enum UipiStatus {
    Ok,
    Blocked,
    Unknown,
}

// why: Settings shows this to the office, so it holds no window title and no folder path,
// only the program's file name, which carries no patient data (INV-3).
#[derive(Debug, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ForegroundReport {
    pub supported: bool,
    pub has_window: bool,
    pub program_name: Option<String>,
    pub title_matches: bool,
    pub program_matches: bool,
    pub self_elevated: Option<bool>,
    pub target_elevation: ElevationState,
    pub uipi_status: UipiStatus,
}

// why: Windows error 5 (ERROR_ACCESS_DENIED), written as a number so the mapping is tested on every OS.
#[cfg(any(target_os = "windows", test))]
const ACCESS_DENIED: u32 = 5;

// why: Err holds the Windows error code from opening the program's token; only a refusal says
// "probably admin", any other failure stays unknown.
#[cfg(any(target_os = "windows", test))]
fn elevation_from(token: Result<bool, u32>) -> ElevationState {
    match token {
        Ok(true) => ElevationState::Elevated,
        Ok(false) => ElevationState::Standard,
        Err(ACCESS_DENIED) => ElevationState::AccessDenied,
        Err(_) => ElevationState::Unknown,
    }
}

pub fn program_file_name(path: &str) -> Option<String> {
    path.rsplit(['\\', '/'])
        .next()
        .filter(|name| !name.is_empty())
        .map(str::to_string)
}

// why: a token Windows refuses to open from a standard program almost always belongs to an
// admin program, and admin programs drop a standard program's keystrokes (UIPI).
pub fn classify_uipi(self_elevated: Option<bool>, target: ElevationState) -> UipiStatus {
    match (self_elevated, target) {
        (Some(false), ElevationState::Elevated | ElevationState::AccessDenied) => {
            UipiStatus::Blocked
        }
        (Some(false), ElevationState::Standard)
        | (Some(true), ElevationState::Standard | ElevationState::Elevated) => UipiStatus::Ok,
        _ => UipiStatus::Unknown,
    }
}

pub fn build_foreground_report(
    supported: bool,
    has_window: bool,
    program_path: Option<&str>,
    program_match: &str,
    title_matches: bool,
    self_elevated: Option<bool>,
    target: ElevationState,
) -> ForegroundReport {
    let self_elevated = if supported { self_elevated } else { None };
    if !supported || !has_window {
        return ForegroundReport {
            supported,
            has_window: false,
            program_name: None,
            title_matches: false,
            program_matches: false,
            self_elevated,
            target_elevation: ElevationState::Unknown,
            uipi_status: UipiStatus::Unknown,
        };
    }
    ForegroundReport {
        supported,
        has_window,
        program_name: program_path.and_then(program_file_name),
        title_matches,
        program_matches: program_path.is_some_and(|path| program_is(path, program_match)),
        self_elevated,
        target_elevation: target,
        uipi_status: classify_uipi(self_elevated, target),
    }
}

pub const TEST_KEYS_MAX: usize = 8;

// why: the Settings tester types a few keys by hand; a long list could fill a chart by mistake.
fn test_keys_refusal(count: usize) -> Option<String> {
    if count == 0 {
        Some("ERR no keys to test".into())
    } else if count > TEST_KEYS_MAX {
        Some(format!("ERR a key test sends at most {TEST_KEYS_MAX} keys"))
    } else {
        None
    }
}

pub fn test_send_keys(
    keys: &[crate::Key],
    delay_ms: u64,
    window_match: &str,
    program_match: &str,
) -> String {
    if let Some(refusal) = test_keys_refusal(keys.len()) {
        return refusal;
    }
    test_send_checked(keys, delay_ms, window_match, program_match)
}

#[cfg(target_os = "windows")]
use win::test_send_keys as test_send_checked;

#[cfg(not(target_os = "windows"))]
fn test_send_checked(
    _keys: &[crate::Key],
    _delay_ms: u64,
    _window_match: &str,
    _program_match: &str,
) -> String {
    "ERR live typing needs Windows".into()
}

#[cfg(target_os = "windows")]
pub use win::{detect_foreground, focus_check, hide, send_keys, show_without_focus};

#[cfg(not(target_os = "windows"))]
pub fn detect_foreground(_window_match: &str, _program_match: &str) -> ForegroundReport {
    build_foreground_report(false, false, None, "", false, None, ElevationState::Unknown)
}

#[cfg(not(target_os = "windows"))]
pub fn send_keys(
    _keys: &[crate::Key],
    _delay_ms: u64,
    _window_match: &str,
    _program_match: &str,
    _token: u64,
) -> String {
    "ERR live typing needs Windows".into()
}

#[cfg(not(target_os = "windows"))]
pub fn focus_check(_window_match: &str, _program_match: &str) -> &'static str {
    "EMPTY"
}

#[cfg(not(target_os = "windows"))]
pub fn show_without_focus(window: &tauri::WebviewWindow) {
    let _ = window.show();
}

#[cfg(not(target_os = "windows"))]
pub fn hide(window: &tauri::WebviewWindow) {
    let _ = window.hide();
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::Cell;

    #[test]
    fn program_must_match_by_file_name() {
        let path = r"C:\EagleSoft\Shared Files\Eaglesoft.exe";
        assert!(program_is(path, "eaglesoft.exe"));
        assert!(!program_is(path, ""));
        assert!(!program_is(path, "soft.exe"));
        assert!(!program_is(r"C:\Tools\notepad.exe", "eaglesoft.exe"));
    }

    #[test]
    fn program_may_list_several_file_names_split_by_commas() {
        let chrome = r"C:\Program Files\Google\Chrome\Application\chrome.exe";
        let edge = r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe";
        assert!(program_is(chrome, "chrome.exe, msedge.exe"));
        assert!(program_is(edge, "chrome.exe, msedge.exe"));
        assert!(program_is(edge, " , MSEDGE.EXE ,"));
        assert!(!program_is(
            r"C:\Tools\notepad.exe",
            "chrome.exe, msedge.exe"
        ));
        assert!(!program_is(chrome, "chrome, msedge.exe"));
        assert!(!program_is(chrome, "chrome.exe msedge.exe"));
        assert!(!program_is(chrome, ","));
        assert!(!program_is(chrome, " , , "));
    }

    #[test]
    fn several_programs_still_need_the_title_to_match() {
        let edge = Some(r"C:\Edge\msedge.exe");
        assert!(target_matches(edge, "chrome.exe,msedge.exe", || true));
        assert!(!target_matches(edge, "chrome.exe,msedge.exe", || false));
        assert!(!target_matches(edge, ",", || true));
        assert!(!target_matches(None, "chrome.exe,msedge.exe", || true));
    }

    #[test]
    fn named_keys_map_to_windows_virtual_key_codes() {
        assert_eq!(named_vk("backspace"), Some((0x08, false)));
        assert_eq!(named_vk("left"), Some((0x25, true)));
        assert_eq!(named_vk("delete"), Some((0x2E, true)));
        assert_eq!(named_vk("enter"), Some((0x0D, false)));
        let f_keys: Vec<_> = (1..=12).map(|n| named_vk(&format!("f{n}"))).collect();
        let expected: Vec<_> = (0x70u16..=0x7B).map(|vk| Some((vk, false))).collect();
        assert_eq!(f_keys, expected);
        assert_eq!(named_vk("f13"), None);
        assert_eq!(named_vk("F1"), None);
        assert_eq!(named_vk("g"), None);
    }

    #[test]
    fn a_matching_title_in_another_program_does_not_pass() {
        let notepad = Some(r"C:\Windows\notepad.exe");
        let eaglesoft = Some(r"C:\EagleSoft\Eaglesoft.exe");
        assert!(!target_matches(notepad, "Eaglesoft.exe", || true));
        assert!(!target_matches(None, "Eaglesoft.exe", || true));
        assert!(!target_matches(eaglesoft, "", || true));
        assert!(!target_matches(eaglesoft, "Eaglesoft.exe", || false));
        assert!(target_matches(eaglesoft, "Eaglesoft.exe", || true));
    }

    #[test]
    fn a_blank_window_filter_matches_no_title_even_in_the_right_program() {
        let eaglesoft = Some(r"C:\EagleSoft\Eaglesoft.exe");
        let ledger = "Patient Ledger - Eaglesoft";
        for blank in ["", " ", "   ", "\t"] {
            assert!(!title_fits(ledger, blank), "{blank:?} matched");
            assert!(!target_matches(eaglesoft, "Eaglesoft.exe", || title_fits(
                ledger, blank
            )));
        }
        assert!(target_matches(eaglesoft, "Eaglesoft.exe", || title_fits(
            "Perio Exam - Eaglesoft",
            " PERIO exam "
        )));
        assert!(!title_fits(ledger, "perio"));
    }

    #[test]
    fn stop_during_typing_halts_before_the_next_key_and_reports_keys_sent() {
        let sent = Cell::new(0);
        let reply = type_each(
            5,
            || sent.get() >= 2,
            |_| None,
            |_| {
                sent.set(sent.get() + 1);
                Ok(())
            },
        );
        assert_eq!(reply, "STOPPED 2");
        assert_eq!(sent.get(), 2);
    }

    #[test]
    fn typing_runs_every_key_when_not_stopped() {
        let sent = Cell::new(0);
        let reply = type_each(
            3,
            || false,
            |_| None,
            |_| {
                sent.set(sent.get() + 1);
                Ok(())
            },
        );
        assert_eq!(reply, "OK");
        assert_eq!(sent.get(), 3);
    }

    #[test]
    fn stop_covers_every_phrase_at_or_below_its_number() {
        stop_typing(7);
        stop_typing(3);
        let stopped = |token: u64| token <= STOPPED_UP_TO.load(Ordering::SeqCst);
        assert!(stopped(7));
        assert!(stopped(5));
        assert!(!stopped(8));
    }

    #[test]
    fn program_file_name_keeps_only_the_file_name() {
        assert_eq!(
            program_file_name(r"C:\Users\Jane Doe\EagleSoft\Eaglesoft.exe").as_deref(),
            Some("Eaglesoft.exe")
        );
        assert_eq!(
            program_file_name("/opt/apps/chrome").as_deref(),
            Some("chrome")
        );
        assert_eq!(
            program_file_name("notepad.exe").as_deref(),
            Some("notepad.exe")
        );
        assert_eq!(program_file_name(""), None);
        assert_eq!(program_file_name(r"C:\Tools\"), None);
        assert_eq!(program_file_name("/opt/apps/"), None);
    }

    #[test]
    fn a_refused_token_reads_as_access_denied_and_other_errors_as_unknown() {
        assert_eq!(elevation_from(Ok(true)), ElevationState::Elevated);
        assert_eq!(elevation_from(Ok(false)), ElevationState::Standard);
        assert_eq!(elevation_from(Err(5)), ElevationState::AccessDenied);
        assert_eq!(elevation_from(Err(6)), ElevationState::Unknown);
        assert_eq!(elevation_from(Err(0)), ElevationState::Unknown);
    }

    #[test]
    fn a_standard_program_cannot_type_into_an_admin_one() {
        use ElevationState::*;
        assert_eq!(classify_uipi(Some(false), Elevated), UipiStatus::Blocked);
        assert_eq!(
            classify_uipi(Some(false), AccessDenied),
            UipiStatus::Blocked
        );
        assert_eq!(classify_uipi(Some(false), Standard), UipiStatus::Ok);
        assert_eq!(classify_uipi(Some(true), Standard), UipiStatus::Ok);
        assert_eq!(classify_uipi(Some(true), Elevated), UipiStatus::Ok);
        assert_eq!(classify_uipi(Some(true), AccessDenied), UipiStatus::Unknown);
        assert_eq!(classify_uipi(Some(false), Unknown), UipiStatus::Unknown);
        assert_eq!(classify_uipi(None, Elevated), UipiStatus::Unknown);
        assert_eq!(classify_uipi(None, Standard), UipiStatus::Unknown);
    }

    #[test]
    fn the_foreground_report_names_only_the_program_file() {
        let path = r"C:\Users\Jane Doe\EagleSoft\Eaglesoft.exe";
        let report = build_foreground_report(
            true,
            true,
            Some(path),
            "chrome.exe, eaglesoft.exe",
            true,
            Some(false),
            ElevationState::Elevated,
        );
        assert_eq!(
            report,
            ForegroundReport {
                supported: true,
                has_window: true,
                program_name: Some("Eaglesoft.exe".into()),
                title_matches: true,
                program_matches: true,
                self_elevated: Some(false),
                target_elevation: ElevationState::Elevated,
                uipi_status: UipiStatus::Blocked,
            }
        );
        let json = serde_json::to_string(&report).unwrap();
        assert!(!json.contains("Jane") && !json.contains('\\'));
        assert!(json.contains(r#""programName":"Eaglesoft.exe""#));
        assert!(json.contains(r#""uipiStatus":"blocked""#));
        assert!(json.contains(r#""targetElevation":"elevated""#));
        let other = build_foreground_report(
            true,
            true,
            Some(r"C:\Windows\notepad.exe"),
            "eaglesoft.exe",
            false,
            Some(false),
            ElevationState::AccessDenied,
        );
        assert!(!other.program_matches && !other.title_matches);
        assert_eq!(
            serde_json::to_value(other.target_elevation).unwrap(),
            "access_denied"
        );
    }

    #[test]
    fn no_window_or_no_windows_support_reports_nothing_about_a_program() {
        let path = Some(r"C:\EagleSoft\Eaglesoft.exe");
        let no_window = build_foreground_report(
            true,
            false,
            path,
            "eaglesoft.exe",
            true,
            Some(false),
            ElevationState::Elevated,
        );
        assert_eq!(no_window.program_name, None);
        assert!(!no_window.has_window && !no_window.title_matches && !no_window.program_matches);
        assert_eq!(no_window.target_elevation, ElevationState::Unknown);
        assert_eq!(no_window.uipi_status, UipiStatus::Unknown);
        assert_eq!(no_window.self_elevated, Some(false));
        let unsupported = build_foreground_report(
            false,
            true,
            path,
            "eaglesoft.exe",
            true,
            Some(true),
            ElevationState::Standard,
        );
        assert!(!unsupported.supported && !unsupported.has_window);
        assert_eq!(unsupported.program_name, None);
        assert_eq!(unsupported.self_elevated, None);
        assert_eq!(unsupported.uipi_status, UipiStatus::Unknown);
    }

    #[cfg(not(target_os = "windows"))]
    #[test]
    fn detect_foreground_off_windows_says_unsupported() {
        let report = detect_foreground("Perio Exam", "Eaglesoft.exe");
        assert!(!report.supported && !report.has_window);
        assert_eq!(report.program_name, None);
        assert_eq!(report.uipi_status, UipiStatus::Unknown);
    }

    fn keys(count: usize) -> Vec<crate::Key> {
        (0..count)
            .map(|_| crate::Key {
                key: "3".into(),
                mods: vec![],
            })
            .collect()
    }

    #[test]
    fn a_key_test_sends_one_to_eight_keys() {
        assert_eq!(
            test_send_keys(&keys(0), 0, "Perio Exam", "Eaglesoft.exe"),
            "ERR no keys to test"
        );
        assert_eq!(
            test_send_keys(&keys(9), 0, "Perio Exam", "Eaglesoft.exe"),
            "ERR a key test sends at most 8 keys"
        );
        assert_eq!(test_keys_refusal(1), None);
        assert_eq!(test_keys_refusal(TEST_KEYS_MAX), None);
    }

    #[cfg(not(target_os = "windows"))]
    #[test]
    fn a_key_test_off_windows_types_nothing() {
        assert_eq!(
            test_send_keys(&keys(3), 0, "Perio Exam", "Eaglesoft.exe"),
            "ERR live typing needs Windows"
        );
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn a_key_test_with_no_window_name_types_nothing() {
        assert_eq!(
            test_send_keys(&keys(3), 0, "", "Eaglesoft.exe"),
            "LOST_FOCUS 0"
        );
    }
}
