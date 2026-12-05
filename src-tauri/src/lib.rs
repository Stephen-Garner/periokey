mod keys;
mod secrets;

use std::collections::BTreeMap;
use std::fs;
use std::sync::Mutex;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Emitter, Manager, Window, WindowEvent};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};
use tauri_plugin_updater::UpdaterExt;

#[derive(serde::Deserialize)]
pub struct Key {
    pub key: String,
    pub mods: Vec<String>,
}

// why: every command names the windows that may call it, checked before any key, hotkey,
// credential, or file is touched. Unknown commands and unknown windows get nothing.
fn may_call(command: &str, label: &str) -> bool {
    match command {
        "send_keys" | "stop_typing" | "focus_check" | "set_hotkey" | "read_api_keys"
        | "show_settings" | "hide_pill" => label == "pill",
        "save_settings" | "test_send_keys" | "stop_test_typing" | "set_api_key"
        | "clear_api_keys" => label == "settings",
        "load_settings" | "api_key_status" | "detect_foreground" => {
            matches!(label, "settings" | "pill")
        }
        _ => false,
    }
}

// why: the error names the command, never its arguments, which may hold keys or titles.
fn gated<T>(label: &str, command: &str, run: impl FnOnce() -> T) -> Result<T, String> {
    if may_call(command, label) {
        Ok(run())
    } else {
        Err(format!("this window may not call {command}"))
    }
}

#[tauri::command]
async fn send_keys(
    window: Window,
    keys: Vec<Key>,
    delay_ms: u64,
    window_match: String,
    program_match: String,
    token: u64,
) -> String {
    if !may_call("send_keys", window.label()) {
        return "ERR typing runs only from the pill".into();
    }
    tauri::async_runtime::spawn_blocking(move || {
        keys::send_keys(&keys, delay_ms, &window_match, &program_match, token)
    })
    .await
    .unwrap_or_else(|_| "ERR typing thread stopped".into())
}

// why: the pill checks the window before Live mode and Settings runs the office check; no other window may look.
fn may_detect_foreground(label: &str) -> bool {
    may_call("detect_foreground", label)
}

// why: only the Settings key tester, run by a person at the chart, may send test keys.
fn may_test_send_keys(label: &str) -> bool {
    may_call("test_send_keys", label)
}

#[tauri::command]
fn detect_foreground(
    window: Window,
    window_match: String,
    program_match: String,
) -> Result<keys::ForegroundReport, String> {
    if !may_detect_foreground(window.label()) {
        return Err("this window may not check the active program".into());
    }
    Ok(keys::detect_foreground(&window_match, &program_match))
}

#[tauri::command]
async fn test_send_keys(
    window: Window,
    keys: Vec<Key>,
    delay_ms: u64,
    window_match: String,
    program_match: String,
) -> String {
    if !may_test_send_keys(window.label()) {
        return "ERR key tests run only from Settings".into();
    }
    keys::queue_test_send(
        keys,
        delay_ms,
        window_match,
        program_match,
        tauri::async_runtime::spawn_blocking,
    )
    .await
    .unwrap_or_else(|_| "ERR typing thread stopped".into())
}

#[tauri::command]
fn stop_typing(window: Window, up_to: u64) -> Result<(), String> {
    gated(window.label(), "stop_typing", || keys::stop_typing(up_to))
}

// why: Cancel in the Settings key tester stops a test that is typing, between keys.
#[tauri::command]
fn stop_test_typing(window: Window) -> Result<(), String> {
    gated(window.label(), "stop_test_typing", keys::stop_test_typing)
}

#[tauri::command]
fn focus_check(
    window: Window,
    window_match: String,
    program_match: String,
) -> Result<&'static str, String> {
    gated(window.label(), "focus_check", || {
        keys::focus_check(&window_match, &program_match)
    })
}

fn settings_path(app: &AppHandle) -> Result<std::path::PathBuf, String> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    Ok(dir.join("settings.json"))
}

// why: write a whole new file, then swap it in, so a crash mid-save never leaves half a file.
fn write_settings(path: &std::path::Path, json: &str) -> Result<(), String> {
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir).map_err(|_| "could not create the settings folder")?;
    }
    let temp = path.with_extension("json.tmp");
    fs::write(&temp, json).map_err(|_| "could not save settings")?;
    fs::rename(&temp, path).map_err(|_| "could not save settings".to_string())
}

// why: an older build saved keys in settings.json; each moves to the credential store first,
// and the file is rewritten without keys only once every move worked, so no key is lost.
fn load_settings_at(path: &std::path::Path, store: &dyn secrets::Store) -> Result<String, String> {
    // why: only a missing file is a first launch. A file that exists but is empty or blank
    // was damaged, so it fails like other damaged JSON instead of silently resetting settings.
    let Some(raw) = read_existing(path)? else {
        return Ok(String::new());
    };
    if raw.trim().is_empty() {
        return Err("the saved settings file is empty or damaged".into());
    }
    match secrets::strip_keys(&raw) {
        Ok((cleaned, true)) => {
            // why: a failed move leaves the old file as it was, and a failed rewrite leaves it
            // too (the keys are already in the store); the next load tries again. Either way a
            // key is still in plain text on disk, so the reply says so and Live mode waits.
            let moved =
                secrets::move_old_keys(&raw, store).and_then(|()| write_settings(path, &cleaned));
            match moved {
                Ok(()) => Ok(cleaned),
                Err(_) => flag_plaintext_key(&cleaned),
            }
        }
        Ok((cleaned, false)) => Ok(cleaned),
        Err(e) => Err(e.into()),
    }
}

pub const MIGRATION_ERROR: &str = "Could not finish moving an older API key out of settings.json. Fix permissions or credential storage, then reload Settings before using Live mode.";

// why: fixed text only, never a key or the file, so the windows can warn without seeing a secret (INV-5).
fn flag_plaintext_key(cleaned: &str) -> Result<String, String> {
    let mut value: serde_json::Value =
        serde_json::from_str(cleaned).map_err(|_| MIGRATION_ERROR.to_string())?;
    let root = value
        .as_object_mut()
        .ok_or_else(|| MIGRATION_ERROR.to_string())?;
    root.insert(secrets::PLAINTEXT_KEY_REMAINING.into(), true.into());
    root.insert(
        secrets::MIGRATION_ERROR_FIELD.into(),
        MIGRATION_ERROR.into(),
    );
    serde_json::to_string(&value).map_err(|_| MIGRATION_ERROR.to_string())
}

// why: only a missing file is None; any other read error stops a write, so an unreadable
// file that may hold old keys is never replaced. The error never quotes the file.
fn read_existing(path: &std::path::Path) -> Result<Option<String>, String> {
    match fs::read_to_string(path) {
        Ok(text) => Ok(Some(text)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(_) => Err("could not read the saved settings file".into()),
    }
}

// why: errors name the step, never the contents; keys are stripped so they never reach disk.
// A file that still holds old keys is only replaced once they are in the credential store.
fn save_settings_at(
    path: &std::path::Path,
    json: &str,
    store: &dyn secrets::Store,
) -> Result<(), String> {
    let (cleaned, _) = secrets::strip_keys(json)?;
    // why: a damaged nonblank file may still hold a key a person could recover by hand,
    // so the save fails without writing; a blank file holds nothing and is replaced.
    if let Some(old) = read_existing(path)? {
        if !old.trim().is_empty() && secrets::strip_keys(&old)?.1 {
            secrets::move_old_keys(&old, store)?;
        }
    }
    write_settings(path, &cleaned)
}

// why: a key an older build left in settings.json would move back into the store on the next
// launch, so clearing removes it from the store and from the file; only then is it cleared.
fn clear_api_keys_at(
    label: &str,
    path: &std::path::Path,
    store: &dyn secrets::Store,
    names: &[&str],
) -> Result<(), String> {
    secrets::clear_for(label, store, names)?;
    // why: a missing or blank file holds no old keys to strip; damaged JSON still errors.
    let Some(old) = read_existing(path)? else {
        return Ok(());
    };
    if old.trim().is_empty() {
        return Ok(());
    }
    if let Some(cleaned) = secrets::strip_named(&old, names)? {
        write_settings(path, &cleaned)?;
    }
    Ok(())
}

#[tauri::command]
fn load_settings(app: AppHandle, window: Window) -> Result<String, String> {
    gated(window.label(), "load_settings", || {
        load_settings_at(&settings_path(&app)?, &secrets::OsStore)
    })?
}

#[tauri::command]
fn save_settings(app: AppHandle, window: Window, json: String) -> Result<(), String> {
    gated(window.label(), "save_settings", || {
        save_settings_at(&settings_path(&app)?, &json, &secrets::OsStore)
    })?
}

#[tauri::command]
fn read_api_keys(window: Window) -> Result<BTreeMap<String, String>, String> {
    gated(window.label(), "read_api_keys", || {
        secrets::read_for(window.label(), &secrets::OsStore)
    })?
}

#[tauri::command]
fn api_key_status(window: Window) -> Result<secrets::KeyStatus, String> {
    gated(window.label(), "api_key_status", || {
        secrets::status(&secrets::OsStore)
    })?
}

#[tauri::command]
fn set_api_key(window: Window, name: String, value: String) -> Result<(), String> {
    gated(window.label(), "set_api_key", || {
        secrets::set_for(window.label(), &secrets::OsStore, &name, &value)
    })?
}

#[tauri::command]
fn clear_api_keys(app: AppHandle, window: Window) -> Result<(), String> {
    gated(window.label(), "clear_api_keys", || {
        let path = settings_path(&app)?;
        clear_api_keys_at(
            window.label(),
            &path,
            &secrets::OsStore,
            &secrets::KEY_NAMES,
        )
    })?
}

#[derive(Default)]
struct Hotkey(Mutex<Option<String>>);

#[tauri::command]
fn set_hotkey(
    app: AppHandle,
    window: Window,
    state: tauri::State<Hotkey>,
    hotkey: String,
) -> Result<(), String> {
    gated(window.label(), "set_hotkey", || ())?;
    let shortcuts = app.global_shortcut();
    let mut current = state.0.lock().map_err(|_| "hotkey state is broken")?;
    change_hotkey(
        &mut current,
        &hotkey,
        || shortcuts.unregister_all().map_err(|e| e.to_string()),
        |key| shortcuts.register(key).map_err(|e| e.to_string()),
    )
}

/// Moves the global shortcut from `current` to `hotkey`, keeping `current` true to what is registered.
fn change_hotkey(
    current: &mut Option<String>,
    hotkey: &str,
    mut unregister_all: impl FnMut() -> Result<(), String>,
    mut register: impl FnMut(&str) -> Result<(), String>,
) -> Result<(), String> {
    if current.as_deref() == Some(hotkey) {
        return Ok(());
    }
    unregister_all()?;
    match register(hotkey) {
        Ok(()) => {
            *current = Some(hotkey.to_string());
            Ok(())
        }
        Err(e) => {
            // why: if the old hotkey cannot come back, nothing is registered, so forget it;
            // otherwise a later set_hotkey(old) would return early without registering it.
            if let Some(old) = current.as_deref() {
                if register(old).is_err() {
                    *current = None;
                }
            }
            Err(e)
        }
    }
}

/// The pill hears "hotkey" when the key or pedal goes down and "hotkey-release" when it comes up,
/// so hold mode can listen only while a foot pedal is held.
fn hotkey_event_name(state: ShortcutState) -> &'static str {
    match state {
        ShortcutState::Pressed => "hotkey",
        ShortcutState::Released => "hotkey-release",
    }
}

// why: the tray calls open_settings directly in Rust; over IPC only the pill may open Settings.
#[tauri::command]
fn show_settings(app: AppHandle, window: Window) -> Result<(), String> {
    gated(window.label(), "show_settings", || open_settings(&app))
}

fn open_settings(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("settings") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

#[tauri::command]
fn hide_pill(app: AppHandle, window: Window) -> Result<(), String> {
    gated(window.label(), "hide_pill", || {
        if let Some(pill) = app.get_webview_window("pill") {
            keys::hide(&pill);
        }
    })
}

fn show_pill(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("pill") {
        keys::show_without_focus(&window);
    }
}

async fn check_update(app: AppHandle, install: bool) {
    let status = |text: String| {
        let _ = app.emit_to("pill", "update-status", text);
    };
    let found = match app.updater() {
        Ok(updater) => updater.check().await,
        Err(e) => Err(e),
    };
    match found {
        Ok(Some(update)) if install => {
            status(format!("Installing update {}…", update.version));
            match update.download_and_install(|_, _| {}, || {}).await {
                Ok(()) => app.restart(),
                Err(_) => status("Update failed to install. Try again later.".into()),
            }
        }
        Ok(Some(update)) => status(format!(
            "Update {} ready: tray, Check for Updates.",
            update.version
        )),
        Ok(None) if install => status("PerioKey is up to date.".into()),
        Ok(None) => {}
        Err(_) if install => status("Could not check for updates.".into()),
        Err(_) => {}
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            show_pill(app)
        }))
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _, event| {
                    let _ = app.emit_to("pill", hotkey_event_name(event.state), ());
                })
                .build(),
        )
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(Hotkey::default())
        .invoke_handler(tauri::generate_handler![
            send_keys,
            stop_typing,
            focus_check,
            detect_foreground,
            test_send_keys,
            stop_test_typing,
            load_settings,
            save_settings,
            read_api_keys,
            api_key_status,
            set_api_key,
            clear_api_keys,
            set_hotkey,
            show_settings,
            hide_pill
        ])
        .setup(|app| {
            let handle = app.handle();
            let menu = Menu::with_items(
                handle,
                &[
                    &MenuItem::with_id(handle, "pill", "Show Pill", true, None::<&str>)?,
                    &MenuItem::with_id(
                        handle,
                        "settings",
                        "Settings & Practice",
                        true,
                        None::<&str>,
                    )?,
                    &MenuItem::with_id(handle, "update", "Check for Updates", true, None::<&str>)?,
                    &MenuItem::with_id(handle, "quit", "Quit", true, None::<&str>)?,
                ],
            )?;
            let mut tray = TrayIconBuilder::with_id("main")
                .tooltip("PerioKey")
                .menu(&menu);
            if let Some(icon) = app.default_window_icon() {
                tray = tray.icon(icon.clone());
            }
            tray.on_menu_event(|app, event| match event.id.as_ref() {
                "pill" => show_pill(app),
                "settings" => open_settings(app),
                "update" => {
                    tauri::async_runtime::spawn(check_update(app.clone(), true));
                }
                "quit" => app.exit(0),
                _ => {}
            })
            .build(app)?;
            show_pill(handle);
            tauri::async_runtime::spawn(check_update(handle.clone(), false));
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                match window.app_handle().get_webview_window(window.label()) {
                    Some(webview) if window.label() == "pill" => keys::hide(&webview),
                    _ => {
                        let _ = window.hide();
                    }
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("PerioKey could not start");
}

#[cfg(test)]
mod tests {
    use super::*;
    use secrets::tests::Memory;
    use secrets::Store;

    struct Broken;

    impl Store for Broken {
        fn get(&self, _: &str) -> Result<Option<String>, String> {
            Ok(None)
        }
        fn set(&self, _: &str, _: &str) -> Result<(), String> {
            Err("could not save the key".into())
        }
        fn delete(&self, _: &str) -> Result<(), String> {
            Ok(())
        }
    }

    // why: fails to save until it is told to recover, like a locked credential store.
    #[derive(Default)]
    struct Flaky {
        keys: Memory,
        works: std::cell::Cell<bool>,
    }

    impl Store for Flaky {
        fn get(&self, name: &str) -> Result<Option<String>, String> {
            self.keys.get(name)
        }
        fn set(&self, name: &str, value: &str) -> Result<(), String> {
            if self.works.get() {
                self.keys.set(name, value)
            } else {
                Err("could not save the key".into())
            }
        }
        fn delete(&self, name: &str) -> Result<(), String> {
            self.keys.delete(name)
        }
    }

    #[cfg(unix)]
    fn set_mode(path: &std::path::Path, mode: u32) {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(path, fs::Permissions::from_mode(mode)).unwrap();
    }

    const OLD: &str = r#"{"env":{"OPENAI_API_KEY":"sk-old","STT_PROVIDER":"openai"},"mic":"m1"}"#;

    fn temp_settings(name: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("periokey-{name}-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let path = dir.join("settings.json");
        fs::write(&path, OLD).unwrap();
        path
    }

    #[test]
    fn an_old_key_moves_to_the_store_then_the_file_loses_it_and_a_second_launch_is_quiet() {
        let path = temp_settings("move");
        let store = Memory::default();
        let first = load_settings_at(&path, &store).unwrap();
        assert!(!first.contains("sk-old"));
        assert_eq!(
            store.get("OPENAI_API_KEY").unwrap().as_deref(),
            Some("sk-old")
        );
        let on_disk = fs::read_to_string(&path).unwrap();
        assert!(!on_disk.contains("sk-old") && on_disk.contains("m1"));
        assert_eq!(load_settings_at(&path, &store).unwrap(), first);
        assert_eq!(
            store.get("OPENAI_API_KEY").unwrap().as_deref(),
            Some("sk-old")
        );
        fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }

    #[test]
    fn a_key_already_in_the_store_is_kept_over_the_old_file() {
        let path = temp_settings("keep");
        let store = Memory::default();
        store.set("OPENAI_API_KEY", "sk-new").unwrap();
        load_settings_at(&path, &store).unwrap();
        assert_eq!(
            store.get("OPENAI_API_KEY").unwrap().as_deref(),
            Some("sk-new")
        );
        assert!(!fs::read_to_string(&path).unwrap().contains("sk-old"));
        fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }

    #[test]
    fn a_failed_move_leaves_the_old_settings_file_untouched() {
        let path = temp_settings("fail");
        let loaded = load_settings_at(&path, &Broken).unwrap();
        assert!(!loaded.contains("sk-old"));
        assert_eq!(fs::read_to_string(&path).unwrap(), OLD);
        assert!(save_settings_at(&path, r#"{"mic":"m2"}"#, &Broken).is_err());
        assert_eq!(fs::read_to_string(&path).unwrap(), OLD);
        fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn a_read_only_settings_file_with_an_old_key_still_loads_after_the_key_moves() {
        let path = temp_settings("read-only");
        let dir = path.parent().unwrap().to_path_buf();
        set_mode(&dir, 0o500);
        let store = Memory::default();
        let loaded = load_settings_at(&path, &store);
        set_mode(&dir, 0o700);
        let loaded = loaded.unwrap();
        assert!(!loaded.contains("sk-old") && loaded.contains("m1"));
        assert_eq!(
            store.get("OPENAI_API_KEY").unwrap().as_deref(),
            Some("sk-old")
        );
        assert_eq!(fs::read_to_string(&path).unwrap(), OLD);
        load_settings_at(&path, &store).unwrap();
        assert!(!fs::read_to_string(&path).unwrap().contains("sk-old"));
        fs::remove_dir_all(dir).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn an_unreadable_settings_file_stops_a_save_and_is_kept() {
        let path = temp_settings("unreadable-save");
        set_mode(&path, 0o000);
        let err = save_settings_at(&path, r#"{"mic":"m2"}"#, &Memory::default()).unwrap_err();
        set_mode(&path, 0o600);
        assert!(!err.contains("sk-old") && !err.contains("m1"));
        assert_eq!(fs::read_to_string(&path).unwrap(), OLD);
        fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }

    #[test]
    fn a_missing_settings_file_loads_as_a_first_launch() {
        let path = temp_settings("missing-load");
        fs::remove_file(&path).unwrap();
        assert_eq!(load_settings_at(&path, &Memory::default()).unwrap(), "");
        fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn an_unreadable_settings_file_fails_to_load_instead_of_looking_like_a_first_launch() {
        let path = temp_settings("unreadable-load");
        set_mode(&path, 0o000);
        let loaded = load_settings_at(&path, &Memory::default());
        set_mode(&path, 0o600);
        let err = loaded.unwrap_err();
        assert!(!err.contains("sk-old") && !err.contains("m1"));
        assert_eq!(fs::read_to_string(&path).unwrap(), OLD);
        fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }

    #[test]
    fn a_damaged_settings_file_fails_to_load_without_quoting_it() {
        let path = temp_settings("damaged-load");
        fs::write(&path, r#"{bad json "sk-secret""#).unwrap();
        let err = load_settings_at(&path, &Memory::default()).unwrap_err();
        assert!(!err.contains("bad json") && !err.contains("sk-secret"));
        assert_eq!(
            fs::read_to_string(&path).unwrap(),
            r#"{bad json "sk-secret""#
        );
        fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }

    #[test]
    fn a_zero_byte_settings_file_fails_to_load_and_is_kept() {
        let path = temp_settings("empty-load");
        fs::write(&path, "").unwrap();
        assert!(load_settings_at(&path, &Memory::default()).is_err());
        assert_eq!(fs::read_to_string(&path).unwrap(), "");
        fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }

    #[test]
    fn a_whitespace_only_settings_file_fails_to_load_without_quoting_it() {
        let path = temp_settings("blank-load");
        fs::write(&path, " \n\t \n").unwrap();
        let err = load_settings_at(&path, &Memory::default()).unwrap_err();
        assert!(!err.contains('\t'));
        assert_eq!(fs::read_to_string(&path).unwrap(), " \n\t \n");
        fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }

    #[test]
    fn clearing_keys_with_a_missing_or_blank_settings_file_succeeds() {
        let path = temp_settings("clear-blank");
        let store = Memory::default();
        store.set("OPENAI_API_KEY", "sk-new").unwrap();
        fs::write(&path, "  \n").unwrap();
        clear_api_keys_at("settings", &path, &store, &secrets::KEY_NAMES).unwrap();
        assert_eq!(fs::read_to_string(&path).unwrap(), "  \n");
        assert_eq!(store.get("OPENAI_API_KEY").unwrap(), None);
        fs::remove_file(&path).unwrap();
        clear_api_keys_at("settings", &path, &store, &secrets::KEY_NAMES).unwrap();
        assert!(!path.exists());
        fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }

    #[test]
    fn clearing_keys_with_damaged_settings_json_still_fails() {
        let path = temp_settings("clear-damaged");
        fs::write(&path, r#"{bad json "sk-secret""#).unwrap();
        let err = clear_api_keys_at("settings", &path, &Memory::default(), &secrets::KEY_NAMES)
            .unwrap_err();
        assert!(!err.contains("bad json") && !err.contains("sk-secret"));
        fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }

    #[test]
    fn saving_over_a_damaged_settings_file_fails_and_keeps_it() {
        let path = temp_settings("damaged-save");
        let damaged = r#"{"env":{"OPENAI_API_KEY":"sk-recover-me""#;
        fs::write(&path, damaged).unwrap();
        let err = save_settings_at(&path, r#"{"mic":"m2"}"#, &Memory::default()).unwrap_err();
        assert!(!err.contains("sk-recover-me"));
        assert_eq!(fs::read_to_string(&path).unwrap(), damaged);
        fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }

    #[test]
    fn saving_over_a_blank_settings_file_replaces_it() {
        let path = temp_settings("blank-save");
        fs::write(&path, " \n").unwrap();
        save_settings_at(&path, r#"{"mic":"m2"}"#, &Memory::default()).unwrap();
        assert_eq!(fs::read_to_string(&path).unwrap(), r#"{"mic":"m2"}"#);
        fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }

    #[test]
    fn a_missing_settings_file_still_saves() {
        let path = temp_settings("missing-save");
        fs::remove_file(&path).unwrap();
        save_settings_at(&path, r#"{"mic":"m2"}"#, &Memory::default()).unwrap();
        assert_eq!(fs::read_to_string(&path).unwrap(), r#"{"mic":"m2"}"#);
        fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }

    #[test]
    fn clearing_a_key_also_removes_its_old_copy_so_a_later_launch_cannot_restore_it() {
        let path = temp_settings("clear-old");
        let both = r#"{"env":{"OPENAI_API_KEY":"sk-old","DEEPGRAM_API_KEY":"dg-old","STT_PROVIDER":"openai"},"mic":"m1"}"#;
        fs::write(&path, both).unwrap();
        let store = Flaky::default();
        load_settings_at(&path, &store).unwrap();
        assert_eq!(fs::read_to_string(&path).unwrap(), both);
        store.works.set(true);
        assert!(clear_api_keys_at("pill", &path, &store, &["OPENAI_API_KEY"]).is_err());
        clear_api_keys_at("settings", &path, &store, &["OPENAI_API_KEY"]).unwrap();
        let on_disk = fs::read_to_string(&path).unwrap();
        assert!(!on_disk.contains("sk-old"));
        assert!(on_disk.contains("dg-old") && on_disk.contains("m1") && on_disk.contains("openai"));
        load_settings_at(&path, &store).unwrap();
        assert_eq!(store.get("OPENAI_API_KEY").unwrap(), None);
        assert_eq!(
            store.get("DEEPGRAM_API_KEY").unwrap().as_deref(),
            Some("dg-old")
        );
        fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn clearing_fails_when_the_old_copy_cannot_be_removed() {
        let path = temp_settings("clear-unreadable");
        let store = Memory::default();
        store.set("OPENAI_API_KEY", "sk-new").unwrap();
        set_mode(&path, 0o000);
        let err = clear_api_keys_at("settings", &path, &store, &secrets::KEY_NAMES).unwrap_err();
        set_mode(&path, 0o600);
        assert!(!err.contains("sk-old") && !err.contains("sk-new"));
        assert_eq!(fs::read_to_string(&path).unwrap(), OLD);
        fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }

    #[test]
    fn only_settings_and_the_pill_may_detect_the_foreground_program() {
        assert!(may_detect_foreground("settings"));
        assert!(may_detect_foreground("pill"));
        assert!(!may_detect_foreground("main"));
        assert!(!may_detect_foreground(""));
        assert!(!may_detect_foreground("Settings"));
    }

    #[test]
    fn only_settings_may_send_test_keys() {
        assert!(may_test_send_keys("settings"));
        assert!(!may_test_send_keys("pill"));
        assert!(!may_test_send_keys("main"));
        assert!(!may_test_send_keys(""));
    }

    #[test]
    fn each_command_answers_only_the_windows_that_need_it() {
        let pill = [
            "send_keys",
            "stop_typing",
            "focus_check",
            "set_hotkey",
            "read_api_keys",
            "show_settings",
            "hide_pill",
        ];
        let settings = [
            "save_settings",
            "test_send_keys",
            "stop_test_typing",
            "set_api_key",
            "clear_api_keys",
        ];
        let both = ["load_settings", "api_key_status", "detect_foreground"];
        for command in pill {
            assert!(may_call(command, "pill"), "{command}");
            assert!(!may_call(command, "settings"), "{command}");
        }
        for command in settings {
            assert!(may_call(command, "settings"), "{command}");
            assert!(!may_call(command, "pill"), "{command}");
        }
        for command in both {
            assert!(
                may_call(command, "settings") && may_call(command, "pill"),
                "{command}"
            );
        }
        for command in pill.iter().chain(&settings).chain(&both) {
            for label in ["main", "", "Settings", "PILL", "settings "] {
                assert!(!may_call(command, label), "{command} {label:?}");
            }
        }
        assert!(!may_call("unknown_command", "settings"));
        assert!(!may_call("unknown_command", "pill"));
    }

    // why: a refused window must not reach any key, hotkey, credential, or file step.
    #[test]
    fn a_refused_window_never_runs_the_command() {
        for (command, label) in [
            ("send_keys", "settings"),
            ("set_hotkey", "settings"),
            ("read_api_keys", "settings"),
            ("save_settings", "pill"),
            ("test_send_keys", "pill"),
            ("stop_test_typing", "pill"),
            ("set_api_key", "pill"),
            ("clear_api_keys", "pill"),
            ("load_settings", "main"),
        ] {
            let ran = std::cell::Cell::new(false);
            let err = gated(label, command, || ran.set(true)).unwrap_err();
            assert!(!ran.get(), "{command} ran for {label}");
            assert!(err.contains(command));
        }
        let ran = std::cell::Cell::new(false);
        gated("pill", "send_keys", || ran.set(true)).unwrap();
        assert!(ran.get());
    }

    fn flags(loaded: &str) -> (Option<bool>, Option<String>) {
        let value: serde_json::Value = serde_json::from_str(loaded).unwrap();
        (
            value["plaintextKeyRemaining"].as_bool(),
            value["migrationError"].as_str().map(str::to_string),
        )
    }

    #[test]
    fn a_failed_key_move_keeps_the_file_and_flags_the_load_without_quoting_the_key() {
        let path = temp_settings("flag-move");
        let loaded = load_settings_at(&path, &Broken).unwrap();
        assert_eq!(flags(&loaded), (Some(true), Some(MIGRATION_ERROR.into())));
        assert!(!loaded.contains("sk-old") && loaded.contains("m1"));
        assert_eq!(fs::read_to_string(&path).unwrap(), OLD);
        fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn a_failed_rewrite_keeps_the_moved_key_and_flags_the_load_until_a_reload_works() {
        let path = temp_settings("flag-write");
        let dir = path.parent().unwrap().to_path_buf();
        set_mode(&dir, 0o500);
        let store = Memory::default();
        let loaded = load_settings_at(&path, &store);
        set_mode(&dir, 0o700);
        let loaded = loaded.unwrap();
        assert_eq!(flags(&loaded), (Some(true), Some(MIGRATION_ERROR.into())));
        assert!(!loaded.contains("sk-old"));
        assert_eq!(
            store.get("OPENAI_API_KEY").unwrap().as_deref(),
            Some("sk-old")
        );
        assert_eq!(fs::read_to_string(&path).unwrap(), OLD);
        let reloaded = load_settings_at(&path, &store).unwrap();
        assert_eq!(flags(&reloaded), (None, None));
        assert!(!fs::read_to_string(&path).unwrap().contains("sk-old"));
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_reload_after_the_store_recovers_clears_the_flags() {
        let path = temp_settings("flag-recover");
        let store = Flaky::default();
        assert_eq!(
            flags(&load_settings_at(&path, &store).unwrap()).0,
            Some(true)
        );
        store.works.set(true);
        let loaded = load_settings_at(&path, &store).unwrap();
        assert_eq!(flags(&loaded), (None, None));
        assert!(!fs::read_to_string(&path).unwrap().contains("sk-old"));
        fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }

    #[test]
    fn the_load_only_flags_are_never_saved_or_read_back_from_disk() {
        let path = temp_settings("flag-save");
        fs::remove_file(&path).unwrap();
        let json = format!(
            r#"{{"mic":"m2","plaintextKeyRemaining":true,"migrationError":"{MIGRATION_ERROR}"}}"#
        );
        save_settings_at(&path, &json, &Memory::default()).unwrap();
        assert_eq!(fs::read_to_string(&path).unwrap(), r#"{"mic":"m2"}"#);
        fs::write(&path, &json).unwrap();
        let loaded = load_settings_at(&path, &Memory::default()).unwrap();
        assert_eq!(flags(&loaded), (None, None));
        fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }

    #[test]
    fn a_hotkey_press_and_release_reach_the_pill_as_separate_events() {
        assert_eq!(hotkey_event_name(ShortcutState::Pressed), "hotkey");
        assert_eq!(hotkey_event_name(ShortcutState::Released), "hotkey-release");
    }

    #[test]
    fn a_lost_hotkey_is_registered_again_when_asked_for() {
        let mut current = Some("F8".to_string());
        let mut attempts = Vec::new();
        let err = change_hotkey(
            &mut current,
            "F9",
            || Ok(()),
            |key| {
                attempts.push(key.to_string());
                Err("taken".into())
            },
        )
        .unwrap_err();
        assert_eq!(err, "taken");
        assert_eq!(attempts, ["F9", "F8"]);
        assert_eq!(current, None);

        change_hotkey(
            &mut current,
            "F8",
            || Ok(()),
            |key| {
                attempts.push(key.to_string());
                Ok(())
            },
        )
        .unwrap();
        assert_eq!(attempts, ["F9", "F8", "F8"]);
        assert_eq!(current.as_deref(), Some("F8"));
    }

    #[test]
    fn a_failed_hotkey_change_keeps_the_restored_old_one() {
        let mut current = Some("F8".to_string());
        let result = change_hotkey(
            &mut current,
            "F9",
            || Ok(()),
            |key| {
                if key == "F9" {
                    Err("taken".into())
                } else {
                    Ok(())
                }
            },
        );
        assert!(result.is_err());
        assert_eq!(current.as_deref(), Some("F8"));
    }
}
