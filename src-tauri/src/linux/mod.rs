//! Native Plasma integration. The Windows hotkeys and input code aren't built here.
mod clipboard;
mod layer;
mod profile;

use crate::{ItemCopyEvent, crash, log, prices, settings, supporter, tray};
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicU8, Ordering};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_opener::OpenerExt;

#[derive(Clone, Copy, Default, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum WatchMode {
    #[default]
    Game,
    Always,
    Manual,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct KdeSettings {
    pub watch: WatchMode,
    pub monitor: Option<u8>,
    pub right_side: bool,
}

#[tauri::command]
fn diagnostic_info(app: AppHandle) -> String {
    format!(
        "LazyPoe2 {} · Linux · KDE\nMode: {:?}\n{}",
        app.package_info().version,
        settings::current(&app).kde.watch,
        log::tail(40)
    )
}

#[tauri::command]
fn open_log(app: AppHandle) -> Result<(), String> {
    let path = log::path().ok_or("No log file")?;
    app.opener().open_path(path.to_string_lossy(), None::<&str>).map_err(|e| e.to_string())
}

#[tauri::command]
fn show_dashboard(app: AppHandle) {
    let _ = layer::hide_overlay(app.clone());
    tray::show_main_window(&app);
}

#[tauri::command]
fn demo_item(app: AppHandle) -> Result<(), String> {
    let text = include_str!("../../../src/item/fixtures/magic-sword.txt").to_owned();
    app.emit("item-copy", ItemCopyEvent::Copied { text }).map_err(|e| e.to_string())
}

fn dispatch(app: &AppHandle, args: &[String]) {
    let has = |arg: &str| args.iter().any(|a| a == arg);
    if has("--quit") {
        app.exit(0);
    } else if has("--hide") {
        let _ = layer::hide_overlay(app.clone());
    } else if has("--inspect") {
        let app = app.clone();
        tauri::async_runtime::spawn(async move {
            if let Err(error) = clipboard::inspect_clipboard(app.clone()).await {
                let _ = app.emit("item-copy", ItemCopyEvent::Failed { error });
            }
        });
    } else if has("--demo") {
        let _ = demo_item(app.clone());
    } else if !has("--tray") {
        tray::show_main_window(app);
    }
}

// A --demo or --inspect cold launch must not race the two JS listeners.
#[tauri::command]
fn linux_ready(app: AppHandle, window: tauri::WebviewWindow) {
    let bit = if window.label() == "overlay" { 1 } else { 2 };
    let old = app.state::<AtomicU8>().fetch_or(bit, Ordering::AcqRel);
    if old != 3 && old | bit == 3 {
        log::line("Both item views ready.");
        dispatch(&app, &std::env::args().collect::<Vec<_>>());
    }
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, args, _| {
            let handle = app.clone();
            let _ = app.run_on_main_thread(move || dispatch(&handle, &args));
        }))
        .plugin(tauri_plugin_autostart::Builder::new().args(["--tray"]).build())
        .plugin(tauri_plugin_opener::init())
        .on_window_event(tray::on_window_event)
        .manage(settings::SettingsState::default())
        .manage(AtomicU8::new(0))
        .invoke_handler(tauri::generate_handler![
            layer::show_overlay,
            layer::hide_overlay,
            layer::layer_status,
            clipboard::inspect_clipboard,
            clipboard::clipboard_status,
            profile::get_gear_profile,
            profile::save_gear_profile,
            linux_ready,
            demo_item,
            show_dashboard,
            diagnostic_info,
            open_log,
            prices::price_leagues,
            prices::price_overview,
            tray::open_options,
            settings::get_settings,
            settings::save_settings,
            log::log_message,
            crash::report_crash,
            crash::take_pending_crash,
            crash::test_crash,
            supporter::supporter_status,
            supporter::unlock_supporter,
        ])
        .setup(|app| {
            let handle = app.handle().clone();
            log::init(&handle);
            log::line(format!("LazyPoe2 {} started · Linux.", handle.package_info().version));
            crash::install(&handle);
            if let Err(error) = layer::init(&handle) {
                log::line(&error);
            }
            if let Err(error) = tray::create(app) {
                log::line(format!("No system tray: {error}"));
            }
            settings::current(&handle);
            if let Err(error) = clipboard::subscribe(&handle) {
                log::line(format!("Clipboard service: {error}"));
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running LazyPoe2");
}
