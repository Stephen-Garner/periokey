#[cfg(target_os = "windows")]
mod win {
    use super::{
        build_foreground_report, elevation_from, named_vk, phrase_stopped, program_is, same_target,
        send_plan, title_fits, valid_key_shape, ElevationState, ForegroundReport, TYPING,
        WINDOWS_PATHS,
    };
    use crate::Key;
    use std::thread;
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
                WINDOWS_PATHS,
                true,
                false,
                None,
                program_match,
                false,
                self_elevated,
                ElevationState::Unknown,
                None,
            );
        }
        let (path, target) = inspect_process(front);
        let title = exam_window(front, window_match).is_some();
        build_foreground_report(
            WINDOWS_PATHS,
            true,
            true,
            path.as_deref(),
            program_match,
            title,
            self_elevated,
            target,
            None,
        )
    }

    // why: the exam window that matched, so typing can stop if another matching exam takes
    // its place inside the same outer window (INV-4).
    fn matched_exam(front: HWND, window_match: &str, program: &str) -> Option<HWND> {
        let path = program_path(front)?;
        if !program_is(WINDOWS_PATHS, &path, program) {
            return None;
        }
        exam_window(front, window_match)
    }

    fn matches(front: HWND, window_match: &str, program: &str) -> bool {
        matched_exam(front, window_match, program).is_some()
    }

    // why: a Perio Exam left open behind another Eaglesoft window must not match, so only the
    // control that has keyboard focus and the windows that contain it are checked.
    fn exam_window(front: HWND, window_match: &str) -> Option<HWND> {
        if window_match.trim().is_empty() {
            return None;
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
                return None;
            }
            if unsafe { IsIconic(hwnd) } == 0 && title_has(hwnd, window_match) {
                return Some(hwnd);
            }
            if hwnd == front {
                return None;
            }
            hwnd = unsafe { GetParent(hwnd) };
        }
        None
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
        valid_key_shape(key)?;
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
                // why: a tab, newline, or other control character would type a command, not a reading (INV-1).
                if ch <= 0x1f || ch == 0x7f {
                    return Err("unknown key".into());
                }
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
            phrase_stopped(token)
        })
    }

    // why: both the outer window and the matched exam window inside it are kept from key 0, so
    // a switch to another matching exam in the same outer window stops typing (INV-4).
    pub fn send_checked(
        keys: &[Key],
        delay_ms: u64,
        window_match: &str,
        program_match: &str,
        stopped: impl Fn() -> bool,
    ) -> String {
        send_plan(
            keys.iter().map(virtual_key).collect::<Result<Vec<_>, _>>(),
            &TYPING,
            stopped,
            || {
                let outer = unsafe { GetForegroundWindow() };
                if outer.is_null() {
                    return Err("LOST_FOCUS 0".into());
                }
                matched_exam(outer, window_match, program_match)
                    .map(|exam| (outer, exam))
                    .ok_or_else(|| "LOST_FOCUS 0".into())
            },
            |(outer, exam), sent| {
                let front = unsafe { GetForegroundWindow() };
                let now = (!front.is_null())
                    .then(|| matched_exam(front, window_match, program_match).map(|w| (front, w)))
                    .flatten();
                if !same_target(outer, exam, now, |a, b| a == b) {
                    return Some(format!("LOST_FOCUS {sent}"));
                }
                if modifier_held() {
                    return Some(format!(
                        "ERR Ctrl, Alt, Shift, or Windows key held down after {sent} keys"
                    ));
                }
                None
            },
            |_, inputs, pause| {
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
                if !pause.is_zero() {
                    thread::sleep(pause);
                }
                Ok(())
            },
            delay_ms,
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
        use super::{named_vk, self_is_elevated, virtual_key};
        use crate::Key;
        use windows_sys::Win32::Foundation::ERROR_ACCESS_DENIED;

        fn key(key: &str, mods: &[&str]) -> Key {
            Key {
                key: key.into(),
                mods: mods.iter().map(|m| m.to_string()).collect(),
            }
        }

        // why: a control character must never reach VkKeyScanW, which maps "\t" and "\r" to Tab and Enter.
        #[test]
        fn virtual_key_refuses_control_characters_unknown_keys_and_modifiers() {
            for bad in [
                "\u{0}", "\t", "\r", "\n", "\u{1f}", "\u{7f}", "", "ab", "f13", "{TAB}",
            ] {
                assert!(virtual_key(&key(bad, &[])).is_err(), "{bad:?}");
            }
            assert!(virtual_key(&key("3", &["cmd"])).is_err());
            assert!(virtual_key(&key("3", &["Ctrl"])).is_err());
            assert_eq!(virtual_key(&key("3", &[])).map(|i| i.len()), Ok(2));
            assert_eq!(virtual_key(&key("tab", &[])).map(|i| i.len()), Ok(2));
            assert_eq!(virtual_key(&key("2", &["ctrl"])).map(|i| i.len()), Ok(4));
        }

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

#[cfg(any(target_os = "windows", target_os = "macos", test))]
use std::sync::atomic::AtomicBool;
use std::sync::atomic::{AtomicU64, Ordering};
#[cfg(any(target_os = "windows", target_os = "macos", test))]
use std::time::Duration;

// why: Stop in the pill must reach a phrase that is already typing. Each phrase carries a
// number, and a phrase quits before its next key once Stop has covered its number.
static STOPPED_UP_TO: AtomicU64 = AtomicU64::new(0);

pub fn stop_typing(up_to: u64) {
    STOPPED_UP_TO.fetch_max(up_to, Ordering::SeqCst);
}

// why: Windows, macOS, and the test share this one comparison, so the test checks the rule Live typing uses.
#[cfg(any(target_os = "windows", target_os = "macos", test))]
fn phrase_stopped(token: u64) -> bool {
    token <= STOPPED_UP_TO.load(Ordering::SeqCst)
}

// why: the Settings key tester has its own run numbers, so its Cancel never stops a Live
// phrase and a Live Stop never stops a test. Cancel covers the newest run; a later run gets a
// bigger number, so an old Cancel never stops it.
struct RunStops {
    latest: AtomicU64,
    stopped_up_to: AtomicU64,
}

impl RunStops {
    const fn new() -> Self {
        Self {
            latest: AtomicU64::new(0),
            stopped_up_to: AtomicU64::new(0),
        }
    }

    fn begin(&self) -> u64 {
        self.latest.fetch_add(1, Ordering::SeqCst) + 1
    }

    fn stop(&self) {
        self.stopped_up_to
            .fetch_max(self.latest.load(Ordering::SeqCst), Ordering::SeqCst);
    }

    fn stopped(&self, run: u64) -> bool {
        run <= self.stopped_up_to.load(Ordering::SeqCst)
    }
}

static TEST_RUNS: RunStops = RunStops::new();

pub fn stop_test_typing() {
    TEST_RUNS.stop();
}

// why: Live typing and the Settings key tester must never mix keys in one chart, so only one
// native send runs at a time; another is refused before any key (INV-4).
#[cfg(any(target_os = "windows", target_os = "macos", test))]
static TYPING: AtomicBool = AtomicBool::new(false);

#[cfg(any(target_os = "windows", target_os = "macos", test))]
pub const TYPING_BUSY: &str = "ERR typing_busy";

// why: dropping the guard frees the lock even when typing panics, so a crash never blocks typing for good.
#[cfg(any(target_os = "windows", target_os = "macos", test))]
struct TypingGuard(&'static AtomicBool);

#[cfg(any(target_os = "windows", target_os = "macos", test))]
impl TypingGuard {
    fn take(flag: &'static AtomicBool) -> Option<Self> {
        flag.compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
            .ok()
            .map(|_| Self(flag))
    }
}

#[cfg(any(target_os = "windows", target_os = "macos", test))]
impl Drop for TypingGuard {
    fn drop(&mut self) {
        self.0.store(false, Ordering::SeqCst);
    }
}

// why: a huge delay would leave the chart half typed for minutes; one second is far above any real setting.
#[cfg(any(target_os = "windows", target_os = "macos", test))]
const MAX_DELAY_MS: u64 = 1000;

// why: the wait is only between keys; after the last key there is nothing left to wait for.
#[cfg(any(target_os = "windows", target_os = "macos", test))]
fn pause_after(sent: usize, count: usize, delay_ms: u64) -> Duration {
    if sent + 1 < count {
        Duration::from_millis(delay_ms.min(MAX_DELAY_MS))
    } else {
        Duration::ZERO
    }
}

// why: one order for every native send. Every key is checked before anything else, so a bad
// key types nothing (INV-1); Stop is read before the lock and before any focus or permission
// check; and only one send holds the lock. `start` checks focus and permission and returns the
// target that every later key must still match.
#[cfg(any(target_os = "windows", target_os = "macos", test))]
fn send_plan<P, T>(
    plans: Result<Vec<P>, String>,
    lock: &'static AtomicBool,
    stopped: impl Fn() -> bool,
    start: impl FnOnce() -> Result<T, String>,
    mut check: impl FnMut(&T, usize) -> Option<String>,
    mut send: impl FnMut(&T, &P, Duration) -> Result<(), String>,
    delay_ms: u64,
) -> String {
    let plans = match plans {
        Ok(plans) => plans,
        Err(message) => return format!("ERR {message}"),
    };
    if stopped() {
        return "STOPPED 0".into();
    }
    let Some(_busy) = TypingGuard::take(lock) else {
        return TYPING_BUSY.into();
    };
    let target = match start() {
        Ok(target) => target,
        Err(reply) => return reply,
    };
    let count = plans.len();
    type_each(
        count,
        &stopped,
        |sent| check(&target, sent),
        |sent| send(&target, &plans[sent], pause_after(sent, count, delay_ms)),
    )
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

// why: a macOS file name may hold a `\`, so only Windows paths split on it.
#[cfg(any(target_os = "windows", test))]
const WINDOWS_PATHS: &[char] = &['\\', '/'];
#[cfg(any(target_os = "macos", test))]
const MAC_PATHS: &[char] = &['/'];

fn file_name<'a>(separators: &[char], path: &'a str) -> &'a str {
    path.rsplit(separators).next().unwrap_or(path)
}

// why: any program can copy a window title, so the program that owns the window must match
// too, by its file name. `wanted` may list several names split by commas (chrome.exe,
// msedge.exe). An empty or comma-only list means the office has not checked it yet: no match.
fn program_is(separators: &[char], path: &str, wanted: &str) -> bool {
    let name = file_name(separators, path);
    wanted
        .split(',')
        .map(str::trim)
        .filter(|entry| !entry.is_empty())
        .any(|entry| name.eq_ignore_ascii_case(entry))
}

// why: a blank or spaces-only filter would match any title with a space, so it matches nothing.
#[cfg(any(target_os = "windows", target_os = "macos", test))]
fn title_fits(title: &str, window_match: &str) -> bool {
    let needle = window_match.trim().to_lowercase();
    !needle.is_empty() && title.to_lowercase().contains(&needle)
}

#[cfg(any(target_os = "macos", test))]
fn target_matches(
    separators: &[char],
    path: Option<&str>,
    program: &str,
    title: impl FnOnce() -> bool,
) -> bool {
    path.is_some_and(|path| program_is(separators, path, program)) && title()
}

// why: checks Stop before every key and again after the focus check, so the reply says how many keys really went out.
#[cfg(any(target_os = "windows", target_os = "macos", test))]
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
        // why: Stop may land while the focus check waits on the front program; no key after it.
        if stopped() {
            return format!("STOPPED {sent}");
        }
        if let Err(reply) = send(sent) {
            return reply;
        }
    }
    "OK".into()
}

// why: the outer program and the exact window that matched at key 0 must both still be the
// ones in front, so a second matching exam (another patient) never gets the rest of a phrase.
#[cfg(any(target_os = "windows", target_os = "macos", test))]
fn same_target<A: PartialEq, W>(
    outer: &A,
    window: &W,
    now: Option<(A, W)>,
    same_window: impl Fn(&W, &W) -> bool,
) -> bool {
    now.is_some_and(|(now_outer, now_window)| {
        now_outer == *outer && same_window(window, &now_window)
    })
}

// why: the key shape every OS accepts: only ctrl, alt, and shift, each once, on a named key or
// one printable character. Checked for every key before any key is sent (INV-1).
#[cfg(any(target_os = "windows", test))]
fn valid_key_shape(key: &crate::Key) -> Result<(), String> {
    let mut seen: Vec<&str> = Vec::new();
    for name in &key.mods {
        if !matches!(name.as_str(), "ctrl" | "alt" | "shift") || seen.contains(&name.as_str()) {
            return Err("unknown modifier".into());
        }
        seen.push(name);
    }
    if named_vk(&key.key).is_some() {
        return Ok(());
    }
    let mut units = key.key.encode_utf16();
    match (units.next(), units.next()) {
        (Some(ch), None) if ch > 0x1f && ch != 0x7f => Ok(()),
        _ => Err("unknown key".into()),
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "snake_case")]
// why: only Windows can tell a program's admin state; macOS always reports Unknown.
pub enum ElevationState {
    #[cfg(any(target_os = "windows", test))]
    Standard,
    #[cfg(any(target_os = "windows", test))]
    Elevated,
    #[cfg(any(target_os = "windows", test))]
    AccessDenied,
    Unknown,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "snake_case")]
pub enum UipiStatus {
    #[cfg(any(target_os = "windows", test))]
    Ok,
    #[cfg(any(target_os = "windows", test))]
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
    // why: macOS types only after the office turns on Accessibility for PerioKey; None off macOS.
    pub accessibility_granted: Option<bool>,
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

pub fn program_file_name(separators: &[char], path: &str) -> Option<String> {
    Some(file_name(separators, path))
        .filter(|name| !name.is_empty())
        .map(str::to_string)
}

// why: a token Windows refuses to open from a standard program almost always belongs to an
// admin program, and admin programs drop a standard program's keystrokes (UIPI).
pub fn classify_uipi(self_elevated: Option<bool>, target: ElevationState) -> UipiStatus {
    match (self_elevated, target) {
        #[cfg(any(target_os = "windows", test))]
        (Some(false), ElevationState::Elevated | ElevationState::AccessDenied) => {
            UipiStatus::Blocked
        }
        #[cfg(any(target_os = "windows", test))]
        (Some(false), ElevationState::Standard)
        | (Some(true), ElevationState::Standard | ElevationState::Elevated) => UipiStatus::Ok,
        _ => UipiStatus::Unknown,
    }
}

pub fn build_foreground_report(
    separators: &[char],
    supported: bool,
    has_window: bool,
    program_path: Option<&str>,
    program_match: &str,
    title_matches: bool,
    self_elevated: Option<bool>,
    target: ElevationState,
    accessibility_granted: Option<bool>,
) -> ForegroundReport {
    let self_elevated = if supported { self_elevated } else { None };
    let accessibility_granted = if supported {
        accessibility_granted
    } else {
        None
    };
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
            accessibility_granted,
        };
    }
    ForegroundReport {
        supported,
        has_window,
        program_name: program_path.and_then(|path| program_file_name(separators, path)),
        title_matches,
        program_matches: program_path
            .is_some_and(|path| program_is(separators, path, program_match)),
        self_elevated,
        target_elevation: target,
        uipi_status: classify_uipi(self_elevated, target),
        accessibility_granted,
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

// why: a key test waits for a worker thread before it types. Its run number is taken before
// it waits, so a Cancel pressed while it waits still stops it before the first key.
fn queue_run<R>(
    runs: &'static RunStops,
    spawn: impl FnOnce(Box<dyn FnOnce() -> String + Send>) -> R,
    send: impl FnOnce(&dyn Fn() -> bool) -> String + Send + 'static,
) -> R {
    let run = runs.begin();
    spawn(Box::new(move || send(&|| runs.stopped(run))))
}

// why: `spawn` puts the typing on a worker thread; the run number is already taken when it does.
pub fn queue_test_send<R>(
    keys: Vec<crate::Key>,
    delay_ms: u64,
    window_match: String,
    program_match: String,
    spawn: impl FnOnce(Box<dyn FnOnce() -> String + Send>) -> R,
) -> R {
    queue_run(&TEST_RUNS, spawn, move |stopped| {
        if let Some(refusal) = test_keys_refusal(keys.len()) {
            return refusal;
        }
        send_checked(&keys, delay_ms, &window_match, &program_match, stopped)
    })
}

#[cfg(test)]
fn test_send_keys(
    keys: &[crate::Key],
    delay_ms: u64,
    window_match: &str,
    program_match: &str,
) -> String {
    let keys = keys
        .iter()
        .map(|k| crate::Key {
            key: k.key.clone(),
            mods: k.mods.clone(),
        })
        .collect();
    queue_test_send(
        keys,
        delay_ms,
        window_match.into(),
        program_match.into(),
        |job| job(),
    )
}

#[cfg(target_os = "windows")]
use win::send_checked;

#[cfg(target_os = "macos")]
use mac::send_checked;

#[cfg(not(any(target_os = "windows", target_os = "macos")))]
fn send_checked(
    _keys: &[crate::Key],
    _delay_ms: u64,
    _window_match: &str,
    _program_match: &str,
    _stopped: impl Fn() -> bool,
) -> String {
    "ERR live typing needs Windows or macOS".into()
}

#[cfg(target_os = "windows")]
pub use win::{detect_foreground, focus_check, hide, send_keys, show_without_focus};

#[cfg(target_os = "macos")]
pub use mac::{detect_foreground, focus_check, send_keys};

#[cfg(not(any(target_os = "windows", target_os = "macos")))]
pub fn detect_foreground(_window_match: &str, _program_match: &str) -> ForegroundReport {
    build_foreground_report(
        &['/'],
        false,
        false,
        None,
        "",
        false,
        None,
        ElevationState::Unknown,
        None,
    )
}

#[cfg(not(any(target_os = "windows", target_os = "macos")))]
pub fn send_keys(
    _keys: &[crate::Key],
    _delay_ms: u64,
    _window_match: &str,
    _program_match: &str,
    _token: u64,
) -> String {
    "ERR live typing needs Windows or macOS".into()
}

#[cfg(not(any(target_os = "windows", target_os = "macos")))]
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

// why: CGEventFlags bits from CoreGraphics' CGEventTypes.h, written as numbers so the key
// plan is built and tested on every OS.
#[cfg(any(target_os = "macos", test))]
const MAC_SHIFT: u64 = 0x0002_0000;
#[cfg(any(target_os = "macos", test))]
const MAC_CONTROL: u64 = 0x0004_0000;
#[cfg(any(target_os = "macos", test))]
const MAC_OPTION: u64 = 0x0008_0000;
#[cfg(any(target_os = "macos", test))]
const MAC_COMMAND: u64 = 0x0010_0000;

// why: one key press for macOS, worked out before any key is typed so a bad key in a phrase
// types nothing at all (INV-1). `unicode` is the character itself, sent along with the key
// code so a non-US keyboard layout still types the right character.
#[cfg(any(target_os = "macos", test))]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct MacKeyPlan {
    code: u16,
    flags: u64,
    unicode: Option<u16>,
}

// why: HIToolbox kVK_* key codes, written as numbers so the table runs and is tested on every OS.
#[cfg(any(target_os = "macos", test))]
fn mac_named_code(key: &str) -> Option<u16> {
    let code = match key {
        "backspace" => 0x33,
        "delete" => 0x75,
        "left" => 0x7B,
        "right" => 0x7C,
        "down" => 0x7D,
        "up" => 0x7E,
        "tab" => 0x30,
        "enter" => 0x24,
        "space" => 0x31,
        "f1" => 0x7A,
        "f2" => 0x78,
        "f3" => 0x63,
        "f4" => 0x76,
        "f5" => 0x60,
        "f6" => 0x61,
        "f7" => 0x62,
        "f8" => 0x64,
        "f9" => 0x65,
        "f10" => 0x6D,
        "f11" => 0x67,
        "f12" => 0x6F,
        _ => return None,
    };
    Some(code)
}

// why: ANSI (US) kVK_* key codes for printable ASCII; the bool says Shift is needed.
#[cfg(any(target_os = "macos", test))]
fn mac_char_code(ch: char) -> Option<(u16, bool)> {
    let lower = ch.to_ascii_lowercase();
    let letter = match lower {
        'a' => Some(0x00),
        's' => Some(0x01),
        'd' => Some(0x02),
        'f' => Some(0x03),
        'h' => Some(0x04),
        'g' => Some(0x05),
        'z' => Some(0x06),
        'x' => Some(0x07),
        'c' => Some(0x08),
        'v' => Some(0x09),
        'b' => Some(0x0B),
        'q' => Some(0x0C),
        'w' => Some(0x0D),
        'e' => Some(0x0E),
        'r' => Some(0x0F),
        'y' => Some(0x10),
        't' => Some(0x11),
        'o' => Some(0x1F),
        'u' => Some(0x20),
        'i' => Some(0x22),
        'p' => Some(0x23),
        'l' => Some(0x25),
        'j' => Some(0x26),
        'k' => Some(0x28),
        'n' => Some(0x2D),
        'm' => Some(0x2E),
        _ => None,
    };
    if let Some(code) = letter {
        return Some((code, ch.is_ascii_uppercase()));
    }
    let found = match ch {
        '1' => (0x12, false),
        '2' => (0x13, false),
        '3' => (0x14, false),
        '4' => (0x15, false),
        '5' => (0x17, false),
        '6' => (0x16, false),
        '7' => (0x1A, false),
        '8' => (0x1C, false),
        '9' => (0x19, false),
        '0' => (0x1D, false),
        '!' => (0x12, true),
        '@' => (0x13, true),
        '#' => (0x14, true),
        '$' => (0x15, true),
        '%' => (0x17, true),
        '^' => (0x16, true),
        '&' => (0x1A, true),
        '*' => (0x1C, true),
        '(' => (0x19, true),
        ')' => (0x1D, true),
        '-' => (0x1B, false),
        '_' => (0x1B, true),
        '=' => (0x18, false),
        '+' => (0x18, true),
        '[' => (0x21, false),
        '{' => (0x21, true),
        ']' => (0x1E, false),
        '}' => (0x1E, true),
        '\\' => (0x2A, false),
        '|' => (0x2A, true),
        ';' => (0x29, false),
        ':' => (0x29, true),
        '\'' => (0x27, false),
        '"' => (0x27, true),
        ',' => (0x2B, false),
        '<' => (0x2B, true),
        '.' => (0x2F, false),
        '>' => (0x2F, true),
        '/' => (0x2C, false),
        '?' => (0x2C, true),
        '`' => (0x32, false),
        '~' => (0x32, true),
        ' ' => (0x31, false),
        _ => return None,
    };
    Some(found)
}

#[cfg(any(target_os = "macos", test))]
fn mac_key_plan(key: &crate::Key) -> Result<MacKeyPlan, String> {
    let mut flags = 0u64;
    for name in &key.mods {
        flags |= match name.as_str() {
            "ctrl" => MAC_CONTROL,
            "alt" => MAC_OPTION,
            "shift" => MAC_SHIFT,
            _ => return Err("unknown modifier".into()),
        };
    }
    if let Some(code) = mac_named_code(&key.key) {
        return Ok(MacKeyPlan {
            code,
            flags,
            unicode: None,
        });
    }
    let mut chars = key.key.chars();
    let (Some(ch), None) = (chars.next(), chars.next()) else {
        return Err("unknown key".into());
    };
    let Some((code, shifted)) = mac_char_code(ch) else {
        return Err("key not on a US keyboard".into());
    };
    if shifted {
        flags |= MAC_SHIFT;
    }
    // why: with Ctrl or Option held the program reads the key code as a command; a typed
    // character would replace it, so the character is only sent for plain typing. An added
    // Shift on an unshifted character ("shift" + "1") must type "!", so macOS translates it.
    let added_shift = !shifted && flags & MAC_SHIFT != 0;
    let plain = flags & (MAC_CONTROL | MAC_OPTION) == 0 && !added_shift;
    let unicode = plain.then_some(ch as u16);
    Ok(MacKeyPlan {
        code,
        flags,
        unicode,
    })
}

// why: both events are made before either is sent, so a failure never leaves a key held down.
#[cfg(any(target_os = "macos", test))]
fn post_pair<E>(
    mut make: impl FnMut(bool) -> Option<E>,
    mut send: impl FnMut(E),
) -> Result<(), String> {
    let (Some(down), Some(up)) = (make(true), make(false)) else {
        return Err("ERR macOS refused to make the keystroke".into());
    };
    send(down);
    send(up);
    Ok(())
}

// why: the title is read once and that same title is both checked and matched, so a title
// that changes between two reads can never pass on one read and fail on the other.
#[cfg(any(target_os = "macos", test))]
fn focus_state(
    program_path: impl FnOnce() -> Option<String>,
    mut read_title: impl FnMut() -> Option<String>,
    window_match: &str,
    program_match: &str,
) -> &'static str {
    let Some(title) = read_title().filter(|title| !title.is_empty()) else {
        return "EMPTY";
    };
    let path = program_path();
    if target_matches(MAC_PATHS, path.as_deref(), program_match, || {
        title_fits(&title, window_match)
    }) {
        "MATCH"
    } else {
        "MISMATCH"
    }
}

#[cfg(target_os = "macos")]
mod mac {
    use super::{
        build_foreground_report, focus_state, mac_key_plan, phrase_stopped, post_pair, same_target,
        send_plan, target_matches, title_fits, ElevationState, ForegroundReport, MacKeyPlan,
        MAC_COMMAND, MAC_CONTROL, MAC_OPTION, MAC_PATHS, MAC_SHIFT, TYPING,
    };
    use crate::Key;
    use std::ffi::c_void;
    use std::thread;

    type CFTypeRef = *const c_void;
    type CFIndex = isize;
    type CFTypeID = usize;
    type AXError = i32;
    type Pid = i32;

    #[repr(C)]
    struct CFRange {
        location: CFIndex,
        length: CFIndex,
    }

    const UTF8: u32 = 0x0800_0100;
    const AX_SUCCESS: AXError = 0;
    // why: kCGEventSourceStatePrivate gives PerioKey its own source, so the key events carry
    // only the flags set here, never a modifier someone else is holding.
    const SOURCE_PRIVATE: i32 = -1;
    // why: kCGEventSourceStateHIDSystemState reads the keyboard itself, not other programs' events.
    const SOURCE_HARDWARE: i32 = 1;
    const PATH_MAX: usize = 4096;
    const TITLE_MAX: CFIndex = 1024;

    #[link(name = "CoreFoundation", kind = "framework")]
    extern "C" {
        fn CFRelease(cf: CFTypeRef);
        fn CFEqual(a: CFTypeRef, b: CFTypeRef) -> u8;
        fn CFGetTypeID(cf: CFTypeRef) -> CFTypeID;
        fn CFStringGetTypeID() -> CFTypeID;
        fn CFStringCreateWithBytes(
            alloc: CFTypeRef,
            bytes: *const u8,
            len: CFIndex,
            encoding: u32,
            external: u8,
        ) -> CFTypeRef;
        fn CFStringGetLength(text: CFTypeRef) -> CFIndex;
        fn CFStringGetCharacters(text: CFTypeRef, range: CFRange, buffer: *mut u16);
    }

    #[link(name = "ApplicationServices", kind = "framework")]
    extern "C" {
        fn AXIsProcessTrusted() -> u8;
        fn AXUIElementCreateSystemWide() -> CFTypeRef;
        fn AXUIElementCopyAttributeValue(
            element: CFTypeRef,
            attribute: CFTypeRef,
            value: *mut CFTypeRef,
        ) -> AXError;
        fn AXUIElementGetPid(element: CFTypeRef, pid: *mut Pid) -> AXError;
    }

    #[link(name = "CoreGraphics", kind = "framework")]
    extern "C" {
        fn CGEventSourceCreate(state: i32) -> CFTypeRef;
        fn CGEventSourceFlagsState(state: i32) -> u64;
        fn CGEventCreateKeyboardEvent(source: CFTypeRef, code: u16, down: bool) -> CFTypeRef;
        fn CGEventSetFlags(event: CFTypeRef, flags: u64);
        fn CGEventKeyboardSetUnicodeString(event: CFTypeRef, len: usize, text: *const u16);
        fn CGEventPostToPid(pid: Pid, event: CFTypeRef);
    }

    extern "C" {
        fn proc_pidpath(pid: Pid, buffer: *mut c_void, size: u32) -> i32;
    }

    // why: every Core Foundation object PerioKey creates or copies is released exactly once.
    struct CfRef(CFTypeRef);

    impl CfRef {
        fn new(ptr: CFTypeRef) -> Option<Self> {
            // why: then_some would build Self(null) first and drop it, calling CFRelease(NULL), which crashes.
            if ptr.is_null() {
                None
            } else {
                Some(Self(ptr))
            }
        }
    }

    impl Drop for CfRef {
        fn drop(&mut self) {
            unsafe { CFRelease(self.0) };
        }
    }

    fn cf_string(text: &str) -> Option<CfRef> {
        CfRef::new(unsafe {
            CFStringCreateWithBytes(
                std::ptr::null(),
                text.as_ptr(),
                text.len() as CFIndex,
                UTF8,
                0,
            )
        })
    }

    fn attribute(element: &CfRef, name: &str) -> Option<CfRef> {
        let name = cf_string(name)?;
        let mut value: CFTypeRef = std::ptr::null();
        let error = unsafe { AXUIElementCopyAttributeValue(element.0, name.0, &mut value) };
        if error != AX_SUCCESS {
            if !value.is_null() {
                unsafe { CFRelease(value) };
            }
            return None;
        }
        CfRef::new(value)
    }

    // why: the value is checked to be a string before it is read as one.
    fn text_of(value: &CfRef) -> Option<String> {
        if unsafe { CFGetTypeID(value.0) != CFStringGetTypeID() } {
            return None;
        }
        let len = unsafe { CFStringGetLength(value.0) }.clamp(0, TITLE_MAX);
        let mut buf = vec![0u16; len as usize];
        unsafe {
            CFStringGetCharacters(
                value.0,
                CFRange {
                    location: 0,
                    length: len,
                },
                buf.as_mut_ptr(),
            )
        };
        Some(String::from_utf16_lossy(&buf))
    }

    pub fn is_trusted() -> bool {
        unsafe { AXIsProcessTrusted() != 0 }
    }

    // why: the frontmost program and its focused window, as Accessibility sees them.
    struct Front {
        pid: Pid,
        window: Option<CfRef>,
    }

    fn front() -> Option<Front> {
        let system = CfRef::new(unsafe { AXUIElementCreateSystemWide() })?;
        let app = attribute(&system, "AXFocusedApplication")?;
        let mut pid: Pid = 0;
        if unsafe { AXUIElementGetPid(app.0, &mut pid) } != AX_SUCCESS || pid <= 0 {
            return None;
        }
        let window = attribute(&app, "AXFocusedWindow");
        Some(Front { pid, window })
    }

    // why: titles hold patient names; the title is read, compared here, and dropped, never
    // returned or logged (INV-3).
    fn title(front: &Front) -> Option<String> {
        let window = front.window.as_ref()?;
        text_of(&attribute(window, "AXTitle")?)
    }

    fn title_matches(front: &Front, window_match: &str) -> bool {
        title(front).is_some_and(|title| title_fits(&title, window_match))
    }

    // why: the full path stays here; only its file name leaves, through build_foreground_report.
    fn program_path(pid: Pid) -> Option<String> {
        let mut buf = vec![0u8; PATH_MAX];
        let len = unsafe { proc_pidpath(pid, buf.as_mut_ptr().cast(), PATH_MAX as u32) };
        if len <= 0 {
            return None;
        }
        buf.truncate(len as usize);
        String::from_utf8(buf).ok()
    }

    fn matches(front: &Front, window_match: &str, program_match: &str) -> bool {
        target_matches(
            MAC_PATHS,
            program_path(front.pid).as_deref(),
            program_match,
            || title_matches(front, window_match),
        )
    }

    pub fn detect_foreground(window_match: &str, program_match: &str) -> ForegroundReport {
        let report = |has_window, path: Option<&str>, title, granted| {
            build_foreground_report(
                MAC_PATHS,
                true,
                has_window,
                path,
                program_match,
                title,
                None,
                ElevationState::Unknown,
                Some(granted),
            )
        };
        if !is_trusted() {
            return report(false, None, false, false);
        }
        let Some(front) = front().filter(|front| front.window.is_some()) else {
            return report(false, None, false, true);
        };
        let path = program_path(front.pid);
        report(
            true,
            path.as_deref(),
            title_matches(&front, window_match),
            true,
        )
    }

    pub fn focus_check(window_match: &str, program_match: &str) -> &'static str {
        if !is_trusted() {
            return "EMPTY";
        }
        let Some(front) = front() else {
            return "EMPTY";
        };
        focus_state(
            || program_path(front.pid),
            || title(&front),
            window_match,
            program_match,
        )
    }

    // why: the program in front and its focused window, if they match.
    fn matching_window(window_match: &str, program_match: &str) -> Option<(Pid, CfRef)> {
        let front = front().filter(|front| matches(front, window_match, program_match))?;
        Some((front.pid, front.window?))
    }

    // why: a held Ctrl turns "3" into Ctrl+3, which the dental software reads as a different command.
    fn modifier_held() -> bool {
        let held = unsafe { CGEventSourceFlagsState(SOURCE_HARDWARE) };
        held & (MAC_SHIFT | MAC_CONTROL | MAC_OPTION | MAC_COMMAND) != 0
    }

    // why: the key goes only to the checked program's process, never to whatever is in front (INV-4).
    fn post(source: &CfRef, pid: Pid, plan: &MacKeyPlan) -> Result<(), String> {
        let make = |down| {
            let event =
                CfRef::new(unsafe { CGEventCreateKeyboardEvent(source.0, plan.code, down) })?;
            unsafe { CGEventSetFlags(event.0, plan.flags) };
            if let Some(ch) = plan.unicode {
                unsafe { CGEventKeyboardSetUnicodeString(event.0, 1, &ch) };
            }
            Some(event)
        };
        post_pair(make, |event| unsafe { CGEventPostToPid(pid, event.0) })
    }

    pub const ACCESSIBILITY_OFF: &str = "ERR Accessibility permission is off. Allow PerioKey in System Settings > Privacy & Security > Accessibility.";

    pub fn send_keys(
        keys: &[Key],
        delay_ms: u64,
        window_match: &str,
        program_match: &str,
        token: u64,
    ) -> String {
        send_checked(keys, delay_ms, window_match, program_match, || {
            phrase_stopped(token)
        })
    }

    // why: the focused window is kept from key 0 and compared with CFEqual before every key,
    // so a switch to another matching exam window in the same program stops typing (INV-4).
    pub fn send_checked(
        keys: &[Key],
        delay_ms: u64,
        window_match: &str,
        program_match: &str,
        stopped: impl Fn() -> bool,
    ) -> String {
        send_plan(
            keys.iter().map(mac_key_plan).collect::<Result<Vec<_>, _>>(),
            &TYPING,
            stopped,
            || {
                if !is_trusted() {
                    return Err(ACCESSIBILITY_OFF.into());
                }
                let (pid, window) = matching_window(window_match, program_match)
                    .ok_or_else(|| "LOST_FOCUS 0".to_string())?;
                let source = CfRef::new(unsafe { CGEventSourceCreate(SOURCE_PRIVATE) })
                    .ok_or_else(|| "ERR macOS refused to make the keystroke".to_string())?;
                Ok((pid, window, source))
            },
            |(pid, window, _), sent| {
                let now = matching_window(window_match, program_match);
                if !same_target(pid, window, now, |a, b| unsafe { CFEqual(a.0, b.0) } != 0) {
                    return Some(format!("LOST_FOCUS {sent}"));
                }
                if modifier_held() {
                    return Some(format!(
                        "ERR Ctrl, Alt, Shift, or Command key held down after {sent} keys"
                    ));
                }
                None
            },
            |(pid, _, source), plan, pause| {
                post(source, *pid, plan)?;
                if !pause.is_zero() {
                    thread::sleep(pause);
                }
                Ok(())
            },
            delay_ms,
        )
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        // why: no test may type into the machine running it, so these only reach the checks
        // that refuse before a key is sent.
        #[test]
        fn a_bad_key_is_refused_before_any_permission_or_window_check() {
            let keys = [
                Key {
                    key: "3".into(),
                    mods: vec![],
                },
                Key {
                    key: "é".into(),
                    mods: vec![],
                },
            ];
            assert_eq!(
                send_keys(&keys, 0, "Perio Exam", "Eaglesoft", 1),
                "ERR key not on a US keyboard"
            );
        }

        // why: CFRelease(NULL) crashes, so a null pointer must never be wrapped.
        #[test]
        fn a_null_core_foundation_pointer_is_never_wrapped_or_released() {
            assert!(CfRef::new(std::ptr::null()).is_none());
        }

        #[test]
        fn a_blank_window_filter_never_types() {
            let keys = [Key {
                key: "3".into(),
                mods: vec![],
            }];
            let reply = super::super::test_send_keys(&keys, 0, "", "Google Chrome");
            assert!(
                reply == "LOST_FOCUS 0" || reply == ACCESSIBILITY_OFF,
                "{reply}"
            );
        }

        #[test]
        fn detect_foreground_reports_the_accessibility_state() {
            let report = detect_foreground("Perio Exam", "Google Chrome");
            assert!(report.supported);
            assert_eq!(report.accessibility_granted, Some(is_trusted()));
            assert!(report.self_elevated.is_none());
            if !is_trusted() {
                assert!(!report.has_window && report.program_name.is_none());
            }
        }

        #[test]
        fn a_string_check_reads_only_strings() {
            let text = cf_string("Perio Exam").unwrap();
            assert_eq!(text_of(&text).as_deref(), Some("Perio Exam"));
            let system = CfRef::new(unsafe { AXUIElementCreateSystemWide() }).unwrap();
            assert_eq!(text_of(&system), None);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::{Cell, RefCell};

    #[test]
    fn program_must_match_by_file_name() {
        let path = r"C:\EagleSoft\Shared Files\Eaglesoft.exe";
        assert!(program_is(WINDOWS_PATHS, path, "eaglesoft.exe"));
        assert!(!program_is(WINDOWS_PATHS, path, ""));
        assert!(!program_is(WINDOWS_PATHS, path, "soft.exe"));
        assert!(!program_is(
            WINDOWS_PATHS,
            r"C:\Tools\notepad.exe",
            "eaglesoft.exe"
        ));
    }

    #[test]
    fn program_may_list_several_file_names_split_by_commas() {
        let chrome = r"C:\Program Files\Google\Chrome\Application\chrome.exe";
        let edge = r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe";
        assert!(program_is(WINDOWS_PATHS, chrome, "chrome.exe, msedge.exe"));
        assert!(program_is(WINDOWS_PATHS, edge, "chrome.exe, msedge.exe"));
        assert!(program_is(WINDOWS_PATHS, edge, " , MSEDGE.EXE ,"));
        assert!(!program_is(
            WINDOWS_PATHS,
            r"C:\Tools\notepad.exe",
            "chrome.exe, msedge.exe"
        ));
        assert!(!program_is(WINDOWS_PATHS, chrome, "chrome, msedge.exe"));
        assert!(!program_is(WINDOWS_PATHS, chrome, "chrome.exe msedge.exe"));
        assert!(!program_is(WINDOWS_PATHS, chrome, ","));
        assert!(!program_is(WINDOWS_PATHS, chrome, " , , "));
    }

    #[test]
    fn several_programs_still_need_the_title_to_match() {
        let edge = Some(r"C:\Edge\msedge.exe");
        assert!(target_matches(
            WINDOWS_PATHS,
            edge,
            "chrome.exe,msedge.exe",
            || true
        ));
        assert!(!target_matches(
            WINDOWS_PATHS,
            edge,
            "chrome.exe,msedge.exe",
            || false
        ));
        assert!(!target_matches(WINDOWS_PATHS, edge, ",", || true));
        assert!(!target_matches(
            WINDOWS_PATHS,
            None,
            "chrome.exe,msedge.exe",
            || true
        ));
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
        assert!(!target_matches(
            WINDOWS_PATHS,
            notepad,
            "Eaglesoft.exe",
            || true
        ));
        assert!(!target_matches(
            WINDOWS_PATHS,
            None,
            "Eaglesoft.exe",
            || true
        ));
        assert!(!target_matches(WINDOWS_PATHS, eaglesoft, "", || true));
        assert!(!target_matches(
            WINDOWS_PATHS,
            eaglesoft,
            "Eaglesoft.exe",
            || false
        ));
        assert!(target_matches(
            WINDOWS_PATHS,
            eaglesoft,
            "Eaglesoft.exe",
            || true
        ));
    }

    #[test]
    fn a_blank_window_filter_matches_no_title_even_in_the_right_program() {
        let eaglesoft = Some(r"C:\EagleSoft\Eaglesoft.exe");
        let ledger = "Patient Ledger - Eaglesoft";
        for blank in ["", " ", "   ", "\t"] {
            assert!(!title_fits(ledger, blank), "{blank:?} matched");
            assert!(!target_matches(
                WINDOWS_PATHS,
                eaglesoft,
                "Eaglesoft.exe",
                || title_fits(ledger, blank)
            ));
        }
        assert!(target_matches(
            WINDOWS_PATHS,
            eaglesoft,
            "Eaglesoft.exe",
            || title_fits("Perio Exam - Eaglesoft", " PERIO exam ")
        ));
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
    fn stop_during_the_focus_check_sends_no_key() {
        let stop = Cell::new(false);
        let sent = Cell::new(0);
        let reply = type_each(
            3,
            || stop.get(),
            |_| {
                stop.set(true);
                None
            },
            |_| {
                sent.set(sent.get() + 1);
                Ok(())
            },
        );
        assert_eq!(reply, "STOPPED 0");
        assert_eq!(sent.get(), 0);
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
        assert!(phrase_stopped(7));
        assert!(phrase_stopped(5));
        assert!(!phrase_stopped(8));
    }

    #[test]
    fn program_file_name_keeps_only_the_file_name() {
        assert_eq!(
            program_file_name(WINDOWS_PATHS, r"C:\Users\Jane Doe\EagleSoft\Eaglesoft.exe")
                .as_deref(),
            Some("Eaglesoft.exe")
        );
        assert_eq!(
            program_file_name(WINDOWS_PATHS, "/opt/apps/chrome").as_deref(),
            Some("chrome")
        );
        assert_eq!(
            program_file_name(WINDOWS_PATHS, "notepad.exe").as_deref(),
            Some("notepad.exe")
        );
        assert_eq!(program_file_name(WINDOWS_PATHS, ""), None);
        assert_eq!(program_file_name(WINDOWS_PATHS, r"C:\Tools\"), None);
        assert_eq!(program_file_name(WINDOWS_PATHS, "/opt/apps/"), None);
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
            WINDOWS_PATHS,
            true,
            true,
            Some(path),
            "chrome.exe, eaglesoft.exe",
            true,
            Some(false),
            ElevationState::Elevated,
            None,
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
                accessibility_granted: None,
            }
        );
        let json = serde_json::to_string(&report).unwrap();
        assert!(!json.contains("Jane") && !json.contains('\\'));
        assert!(json.contains(r#""programName":"Eaglesoft.exe""#));
        assert!(json.contains(r#""uipiStatus":"blocked""#));
        assert!(json.contains(r#""targetElevation":"elevated""#));
        assert!(json.contains(r#""accessibilityGranted":null"#));
        let other = build_foreground_report(
            WINDOWS_PATHS,
            true,
            true,
            Some(r"C:\Windows\notepad.exe"),
            "eaglesoft.exe",
            false,
            Some(false),
            ElevationState::AccessDenied,
            None,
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
            WINDOWS_PATHS,
            true,
            false,
            path,
            "eaglesoft.exe",
            true,
            Some(false),
            ElevationState::Elevated,
            None,
        );
        assert_eq!(no_window.program_name, None);
        assert!(!no_window.has_window && !no_window.title_matches && !no_window.program_matches);
        assert_eq!(no_window.target_elevation, ElevationState::Unknown);
        assert_eq!(no_window.uipi_status, UipiStatus::Unknown);
        assert_eq!(no_window.self_elevated, Some(false));
        let unsupported = build_foreground_report(
            WINDOWS_PATHS,
            false,
            true,
            path,
            "eaglesoft.exe",
            true,
            Some(true),
            ElevationState::Standard,
            Some(true),
        );
        assert!(!unsupported.supported && !unsupported.has_window);
        assert_eq!(unsupported.program_name, None);
        assert_eq!(unsupported.self_elevated, None);
        assert_eq!(unsupported.uipi_status, UipiStatus::Unknown);
        assert_eq!(unsupported.accessibility_granted, None);
    }

    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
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

    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    #[test]
    fn a_key_test_off_windows_types_nothing() {
        assert_eq!(
            test_send_keys(&keys(3), 0, "Perio Exam", "Eaglesoft.exe"),
            "ERR live typing needs Windows or macOS"
        );
    }

    fn key(key: &str, mods: &[&str]) -> crate::Key {
        crate::Key {
            key: key.into(),
            mods: mods.iter().map(|m| m.to_string()).collect(),
        }
    }

    fn plan(code: u16, flags: u64, unicode: Option<char>) -> Result<MacKeyPlan, String> {
        Ok(MacKeyPlan {
            code,
            flags,
            unicode: unicode.map(|ch| ch as u16),
        })
    }

    #[test]
    fn mac_named_keys_map_to_hitoolbox_key_codes() {
        for (name, code) in [
            ("backspace", 0x33),
            ("delete", 0x75),
            ("left", 0x7B),
            ("right", 0x7C),
            ("down", 0x7D),
            ("up", 0x7E),
            ("tab", 0x30),
            ("enter", 0x24),
            ("space", 0x31),
        ] {
            assert_eq!(mac_key_plan(&key(name, &[])), plan(code, 0, None), "{name}");
        }
        let f_keys: Vec<_> = (1..=12)
            .map(|n| mac_key_plan(&key(&format!("f{n}"), &[])).map(|p| p.code))
            .collect();
        let expected: Vec<Result<u16, String>> = [
            0x7A, 0x78, 0x63, 0x76, 0x60, 0x61, 0x62, 0x64, 0x65, 0x6D, 0x67, 0x6F,
        ]
        .into_iter()
        .map(Ok)
        .collect();
        assert_eq!(f_keys, expected);
        assert!(mac_key_plan(&key("f13", &[])).is_err());
        assert!(mac_key_plan(&key("F1", &[])).is_err());
    }

    #[test]
    fn mac_characters_map_to_ansi_key_codes_with_shift_when_needed() {
        assert_eq!(mac_key_plan(&key("3", &[])), plan(0x14, 0, Some('3')));
        assert_eq!(mac_key_plan(&key("0", &[])), plan(0x1D, 0, Some('0')));
        assert_eq!(mac_key_plan(&key("b", &[])), plan(0x0B, 0, Some('b')));
        assert_eq!(
            mac_key_plan(&key("B", &[])),
            plan(0x0B, MAC_SHIFT, Some('B'))
        );
        assert_eq!(
            mac_key_plan(&key("+", &[])),
            plan(0x18, MAC_SHIFT, Some('+'))
        );
        assert_eq!(mac_key_plan(&key("-", &[])), plan(0x1B, 0, Some('-')));
        assert_eq!(mac_key_plan(&key("=", &[])), plan(0x18, 0, Some('=')));
        assert_eq!(
            mac_key_plan(&key("?", &[])),
            plan(0x2C, MAC_SHIFT, Some('?'))
        );
        assert_eq!(mac_key_plan(&key("\\", &[])), plan(0x2A, 0, Some('\\')));
        let digits: Vec<_> = "1234567890"
            .chars()
            .map(|ch| mac_key_plan(&key(&ch.to_string(), &[])).unwrap().code)
            .collect();
        assert_eq!(
            digits,
            [0x12, 0x13, 0x14, 0x15, 0x17, 0x16, 0x1A, 0x1C, 0x19, 0x1D]
        );
        for ch in ('a'..='z').chain('A'..='Z') {
            let found = mac_key_plan(&key(&ch.to_string(), &[])).unwrap();
            assert_eq!(found.flags == MAC_SHIFT, ch.is_ascii_uppercase(), "{ch}");
            assert_eq!(found.unicode, Some(ch as u16));
        }
    }

    #[test]
    fn mac_modifiers_set_flags_and_ctrl_or_alt_drop_the_typed_character() {
        assert_eq!(
            mac_key_plan(&key("z", &["ctrl"])),
            plan(0x06, MAC_CONTROL, None)
        );
        assert_eq!(
            mac_key_plan(&key("z", &["alt", "shift"])),
            plan(0x06, MAC_OPTION | MAC_SHIFT, None)
        );
        assert_eq!(
            mac_key_plan(&key("z", &["shift"])),
            plan(0x06, MAC_SHIFT, None)
        );
        assert_eq!(
            mac_key_plan(&key("left", &["ctrl", "shift"])),
            plan(0x7B, MAC_CONTROL | MAC_SHIFT, None)
        );
        assert_eq!(
            mac_key_plan(&key("3", &["cmd"])),
            Err("unknown modifier".into())
        );
        assert_eq!(
            mac_key_plan(&key("3", &["Ctrl"])),
            Err("unknown modifier".into())
        );
    }

    // why: a typed '1' would override macOS's Shift translation, so the program would get '1'
    // instead of '!' (the "shift_digit" ten-to-fifteen style).
    #[test]
    fn mac_added_shift_on_an_unshifted_character_lets_macos_translate_it() {
        assert_eq!(
            mac_key_plan(&key("1", &["shift"])),
            plan(0x12, MAC_SHIFT, None)
        );
        assert_eq!(
            mac_key_plan(&key("a", &["shift"])),
            plan(0x00, MAC_SHIFT, None)
        );
        assert_eq!(
            mac_key_plan(&key("!", &[])),
            plan(0x12, MAC_SHIFT, Some('!'))
        );
        assert_eq!(
            mac_key_plan(&key("!", &["shift"])),
            plan(0x12, MAC_SHIFT, Some('!'))
        );
        assert_eq!(
            mac_key_plan(&key("A", &[])),
            plan(0x00, MAC_SHIFT, Some('A'))
        );
    }

    #[test]
    fn mac_rejects_empty_long_control_and_non_us_keys() {
        for bad in ["", "33", "ab", "enter "] {
            assert_eq!(
                mac_key_plan(&key(bad, &[])),
                Err("unknown key".into()),
                "{bad:?}"
            );
        }
        for bad in ["\n", "\t", "\u{7f}", "\u{0}", "é", "€", "😀"] {
            assert_eq!(
                mac_key_plan(&key(bad, &[])),
                Err("key not on a US keyboard".into()),
                "{bad:?}"
            );
        }
    }

    #[test]
    fn mac_report_keeps_accessibility_but_no_program_without_a_window() {
        let path = "/Users/Jane Doe/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
        let off = build_foreground_report(
            MAC_PATHS,
            true,
            false,
            Some(path),
            "Google Chrome",
            true,
            None,
            ElevationState::Unknown,
            Some(false),
        );
        assert_eq!(
            off,
            ForegroundReport {
                supported: true,
                has_window: false,
                program_name: None,
                title_matches: false,
                program_matches: false,
                self_elevated: None,
                target_elevation: ElevationState::Unknown,
                uipi_status: UipiStatus::Unknown,
                accessibility_granted: Some(false),
            }
        );
        let json = serde_json::to_string(&off).unwrap();
        assert!(json.contains(r#""accessibilityGranted":false"#));
        let on = build_foreground_report(
            MAC_PATHS,
            true,
            true,
            Some(path),
            "Google Chrome",
            true,
            None,
            ElevationState::Unknown,
            Some(true),
        );
        assert_eq!(on.program_name.as_deref(), Some("Google Chrome"));
        assert!(on.program_matches && on.title_matches);
        assert_eq!(on.uipi_status, UipiStatus::Unknown);
        let json = serde_json::to_string(&on).unwrap();
        assert!(json.contains(r#""accessibilityGranted":true"#));
        assert!(json.contains(r#""programName":"Google Chrome""#));
        assert!(!json.contains("Jane") && !json.contains('/') && !json.contains(".app"));
    }

    #[test]
    fn a_mac_program_path_matches_by_its_file_name_only() {
        let chrome = Some("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome");
        assert!(target_matches(MAC_PATHS, chrome, "Google Chrome", || true));
        assert!(target_matches(
            MAC_PATHS,
            chrome,
            "Safari, google chrome",
            || true
        ));
        assert!(!target_matches(MAC_PATHS, chrome, "Google Chrome", || {
            false
        }));
        assert!(!target_matches(
            MAC_PATHS,
            chrome,
            "Google Chrome.app",
            || true
        ));
        assert!(!target_matches(MAC_PATHS, chrome, "Chrome", || true));
        assert!(!target_matches(
            MAC_PATHS,
            Some("/Applications/Safari.app/Contents/MacOS/Safari"),
            "Google Chrome",
            || true
        ));
    }

    // why: `\` is a legal macOS file name character, not a folder break.
    #[test]
    fn a_mac_file_name_may_hold_a_backslash() {
        let path = r"/Applications/Other\Chart";
        assert!(!target_matches(MAC_PATHS, Some(path), "Chart", || true));
        assert!(target_matches(
            MAC_PATHS,
            Some(path),
            r"Other\Chart",
            || true
        ));
        assert_eq!(
            program_file_name(MAC_PATHS, path).as_deref(),
            Some(r"Other\Chart")
        );
        assert_eq!(
            program_file_name(WINDOWS_PATHS, path).as_deref(),
            Some("Chart")
        );
    }

    // why: R1.6. If the key-up event cannot be made, the key-down must not be sent either,
    // or the key would stay held down in the dental software.
    #[test]
    fn a_failed_key_up_sends_no_key_at_all() {
        let sent = RefCell::new(Vec::new());
        let made = Cell::new(0);
        let result = post_pair(
            |down| {
                made.set(made.get() + 1);
                down.then_some("down")
            },
            |event| sent.borrow_mut().push(event),
        );
        assert_eq!(
            result,
            Err("ERR macOS refused to make the keystroke".to_string())
        );
        assert_eq!(made.get(), 2);
        assert!(sent.borrow().is_empty());
    }

    #[test]
    fn a_made_key_pair_sends_down_then_up() {
        let sent = RefCell::new(Vec::new());
        let result = post_pair(
            |down| Some(if down { "down" } else { "up" }),
            |event| sent.borrow_mut().push(event),
        );
        assert_eq!(result, Ok(()));
        assert_eq!(*sent.borrow(), ["down", "up"]);
    }

    // why: R1.5. The title is read once per focus check, so the title checked for empty is
    // the same title matched.
    #[test]
    fn a_focus_check_reads_the_title_once() {
        let path = || Some("/Applications/Eaglesoft.app/Contents/MacOS/Eaglesoft".to_string());
        let cases = [
            (Some("Perio Exam - Smith"), "MATCH"),
            (Some("Billing"), "MISMATCH"),
            (Some(""), "EMPTY"),
            (None, "EMPTY"),
        ];
        for (title, want) in cases {
            let reads = Cell::new(0);
            let state = focus_state(
                path,
                || {
                    reads.set(reads.get() + 1);
                    title.map(str::to_string)
                },
                "Perio Exam",
                "Eaglesoft",
            );
            assert_eq!(state, want, "title {title:?}");
            assert_eq!(reads.get(), 1, "title {title:?}");
        }
    }

    // why: a second read that returns another title must not change the answer.
    #[test]
    fn a_title_that_changes_after_the_first_read_does_not_match() {
        let reads = Cell::new(0);
        let state = focus_state(
            || Some("/Applications/Eaglesoft.app/Contents/MacOS/Eaglesoft".to_string()),
            || {
                reads.set(reads.get() + 1);
                Some(
                    if reads.get() == 1 {
                        "Billing"
                    } else {
                        "Perio Exam"
                    }
                    .to_string(),
                )
            },
            "Perio Exam",
            "Eaglesoft",
        );
        assert_eq!(state, "MISMATCH");
    }

    fn three() -> Result<Vec<u8>, String> {
        Ok(vec![1, 2, 3])
    }

    #[test]
    fn a_key_shape_allows_only_known_modifiers_named_keys_and_one_printable_character() {
        for good in ["3", "b", "+", "{", " ", "tab", "enter", "f12", "é"] {
            assert_eq!(valid_key_shape(&key(good, &[])), Ok(()), "{good:?}");
        }
        assert_eq!(
            valid_key_shape(&key("3", &["ctrl", "alt", "shift"])),
            Ok(())
        );
        for bad in [
            "", "ab", "33", "f13", "F1", "{TAB}", "\u{0}", "\t", "\r", "\n", "\u{1f}", "\u{7f}",
            "😀",
        ] {
            assert_eq!(
                valid_key_shape(&key(bad, &[])),
                Err("unknown key".into()),
                "{bad:?}"
            );
        }
        for mods in [&["cmd"][..], &["Ctrl"], &["ctrl", "ctrl"], &[""]] {
            assert_eq!(
                valid_key_shape(&key("3", mods)),
                Err("unknown modifier".into()),
                "{mods:?}"
            );
        }
    }

    // why: [valid, invalid] must type nothing, and must not even look at the front window.
    #[test]
    fn a_bad_key_anywhere_refuses_the_phrase_before_stop_lock_focus_or_any_key() {
        static LOCK: AtomicBool = AtomicBool::new(false);
        let started = Cell::new(false);
        let sent = Cell::new(0);
        let plans: Result<Vec<u8>, String> = [key("3", &[]), key("\t", &[])]
            .iter()
            .map(|k| valid_key_shape(k).map(|()| 0u8))
            .collect();
        let reply = send_plan(
            plans,
            &LOCK,
            || true,
            || {
                started.set(true);
                Ok(())
            },
            |_, _| None,
            |_, _, _| {
                sent.set(sent.get() + 1);
                Ok(())
            },
            0,
        );
        assert_eq!(reply, "ERR unknown key");
        assert!(!started.get());
        assert_eq!(sent.get(), 0);
        assert!(!LOCK.load(Ordering::SeqCst));
    }

    #[test]
    fn stop_is_read_before_the_lock_and_before_any_focus_or_permission_check() {
        static LOCK: AtomicBool = AtomicBool::new(false);
        let started = Cell::new(false);
        let reply = send_plan(
            three(),
            &LOCK,
            || true,
            || {
                started.set(true);
                Err::<(), _>("ERR Accessibility permission is off".to_string())
            },
            |_, _| None,
            |_, _, _| Ok(()),
            0,
        );
        assert_eq!(reply, "STOPPED 0");
        assert!(!started.get());
    }

    #[test]
    fn a_second_send_while_one_is_typing_is_refused_with_no_key_and_no_focus_check() {
        static LOCK: AtomicBool = AtomicBool::new(false);
        let held = TypingGuard::take(&LOCK).unwrap();
        let started = Cell::new(false);
        let sent = Cell::new(0);
        let attempt = || {
            send_plan(
                three(),
                &LOCK,
                || false,
                || {
                    started.set(true);
                    Ok(())
                },
                |_, _| None,
                |_, _, _| {
                    sent.set(sent.get() + 1);
                    Ok(())
                },
                0,
            )
        };
        assert_eq!(attempt(), TYPING_BUSY);
        assert!(!started.get());
        assert_eq!(sent.get(), 0);
        drop(held);
        assert_eq!(attempt(), "OK");
        assert_eq!(sent.get(), 3);
        assert!(!LOCK.load(Ordering::SeqCst));
    }

    #[test]
    fn a_send_inside_another_send_is_refused_so_keys_never_interleave() {
        static LOCK: AtomicBool = AtomicBool::new(false);
        let inner = RefCell::new(Vec::new());
        let reply = send_plan(
            three(),
            &LOCK,
            || false,
            || Ok(()),
            |_, _| None,
            |_, _, _| {
                let nested = send_plan(
                    three(),
                    &LOCK,
                    || false,
                    || Ok(()),
                    |_, _| None,
                    |_, _, _| Ok(()),
                    0,
                );
                inner.borrow_mut().push(nested);
                Ok(())
            },
            0,
        );
        assert_eq!(reply, "OK");
        assert_eq!(*inner.borrow(), [TYPING_BUSY; 3]);
    }

    #[test]
    fn a_panic_while_typing_still_frees_the_typing_lock() {
        static LOCK: AtomicBool = AtomicBool::new(false);
        let crashed = std::panic::catch_unwind(|| {
            send_plan(
                three(),
                &LOCK,
                || false,
                || Ok(()),
                |_, _| None,
                |_, _, _| panic!("typing failed"),
                0,
            )
        });
        assert!(crashed.is_err());
        assert!(!LOCK.load(Ordering::SeqCst));
        assert!(TypingGuard::take(&LOCK).is_some());
    }

    #[test]
    fn a_key_test_cancel_stops_the_running_test_between_keys() {
        static LOCK: AtomicBool = AtomicBool::new(false);
        let runs = RunStops::new();
        let run = runs.begin();
        let sent = Cell::new(0);
        let reply = send_plan(
            three(),
            &LOCK,
            || runs.stopped(run),
            || Ok(()),
            |_, _| None,
            |_, _, _| {
                sent.set(sent.get() + 1);
                if sent.get() == 2 {
                    runs.stop();
                }
                Ok(())
            },
            0,
        );
        assert_eq!(reply, "STOPPED 2");
        assert_eq!(sent.get(), 2);
    }

    #[test]
    fn an_old_key_test_cancel_never_stops_a_later_test() {
        let runs = RunStops::new();
        runs.stop();
        let first = runs.begin();
        assert!(!runs.stopped(first));
        runs.stop();
        assert!(runs.stopped(first));
        let second = runs.begin();
        assert!(!runs.stopped(second));
    }

    // why: Cancel pressed while a key test still waits for its worker thread must stop it
    // before the first key, so the run number is taken before the wait.
    #[test]
    fn a_key_test_cancelled_while_it_waits_for_its_worker_types_nothing() {
        static LOCK: AtomicBool = AtomicBool::new(false);
        static RUNS: RunStops = RunStops::new();
        let (release, held) = std::sync::mpsc::channel::<()>();
        let sent = std::sync::Arc::new(AtomicU64::new(0));
        let counted = sent.clone();
        let worker = queue_run(
            &RUNS,
            |job| {
                std::thread::spawn(move || {
                    held.recv().unwrap();
                    job()
                })
            },
            move |stopped| {
                send_plan(
                    three(),
                    &LOCK,
                    stopped,
                    || Ok(()),
                    |_, _| None,
                    |_, _, _| {
                        counted.fetch_add(1, Ordering::SeqCst);
                        Ok(())
                    },
                    0,
                )
            },
        );
        RUNS.stop();
        release.send(()).unwrap();
        assert_eq!(worker.join().unwrap(), "STOPPED 0");
        assert_eq!(sent.load(Ordering::SeqCst), 0);
    }

    #[test]
    fn the_wait_between_keys_is_capped_at_one_second_and_skipped_after_the_last_key() {
        for (delay, want) in [(5_000, 1_000), (40, 40), (0, 0)] {
            static LOCK: AtomicBool = AtomicBool::new(false);
            let pauses = RefCell::new(Vec::new());
            let reply = send_plan(
                three(),
                &LOCK,
                || false,
                || Ok(()),
                |_, _| None,
                |_, _, pause: Duration| {
                    pauses.borrow_mut().push(pause.as_millis() as u64);
                    Ok(())
                },
                delay,
            );
            assert_eq!(reply, "OK");
            assert_eq!(*pauses.borrow(), [want, want, 0], "delay {delay}");
        }
        assert_eq!(pause_after(0, 1, 50), Duration::ZERO);
    }

    #[test]
    fn only_the_same_outer_window_and_the_same_exam_window_pass() {
        let eq = |a: &u32, b: &u32| a == b;
        assert!(same_target(&1, &10, Some((1, 10)), eq));
        assert!(!same_target(&1, &10, Some((1, 11)), eq));
        assert!(!same_target(&1, &10, Some((2, 10)), eq));
        assert!(!same_target(&1, &10, None, eq));
    }

    // why: two exams for two patients can sit in one Eaglesoft window; a switch must stop typing.
    #[test]
    fn a_switch_to_another_matching_exam_in_the_same_window_stops_typing() {
        static LOCK: AtomicBool = AtomicBool::new(false);
        let front = Cell::new((1u32, 10u32));
        let sent = Cell::new(0);
        let reply = send_plan(
            three(),
            &LOCK,
            || false,
            || Ok(front.get()),
            |(outer, exam), sent| {
                (!same_target(outer, exam, Some(front.get()), |a, b| a == b))
                    .then(|| format!("LOST_FOCUS {sent}"))
            },
            |_, _, _| {
                sent.set(sent.get() + 1);
                front.set((1, 11));
                Ok(())
            },
            0,
        );
        assert_eq!(reply, "LOST_FOCUS 1");
        assert_eq!(sent.get(), 1);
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
