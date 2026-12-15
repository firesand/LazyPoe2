//! Plasmashell's Klipper D-Bus API bridges Wayland and XWayland/Proton.
//! No synthetic keypress, history access, clipboard modification or polling.
use super::WatchMode;
use crate::{ItemCopyEvent, settings};
use gtk::{
    gio,
    glib::{self, variant::ToVariant},
};
use std::fs;
use std::sync::{
    Arc,
    atomic::{AtomicU64, Ordering},
};
use tauri::{AppHandle, Emitter, Manager};

const SERVICE: &str = "org.kde.klipper";
const INTERFACE: &str = "org.kde.klipper.klipper";
const OBJECT: &str = "/klipper";
const MAX_COPY: usize = 64 * 1024;

fn item_text(raw: &str) -> Option<String> {
    if raw.len() > MAX_COPY || raw.contains('\0') {
        return None;
    }
    let text = raw.trim_start_matches('\u{feff}').trim();
    let mut header = text.lines().take_while(|line| *line != "--------");
    let class = header.next()?;
    let rarity = header.next()?;
    let valid = (class.starts_with("Item Class: ") && rarity.starts_with("Rarity: "))
        || ((class.starts_with("Classe d'objet") || class.starts_with("Classe d’objet"))
            && (rarity.starts_with("Rareté") || rarity.starts_with("Rarete")));
    (valid && header.next().is_some_and(|line| !line.is_empty()) && text.lines().any(|l| l == "--------"))
        .then(|| text.to_owned())
}

// Linux comm is truncated at 15 bytes. Proton's Steam and standalone builds
// have distinct names. Only process names are consulted, never process memory.
fn is_game(name: &str) -> bool {
    let name = name.trim().to_ascii_lowercase();
    name.starts_with("pathofexilestea")
        || name.starts_with("pathofexile_x64")
        || name.starts_with("pathofexile2")
        || name == "pathofexile.exe"
}

fn game_running() -> bool {
    fs::read_dir("/proc")
        .into_iter()
        .flatten()
        .flatten()
        .filter(|e| e.file_name().as_encoded_bytes().iter().all(u8::is_ascii_digit))
        .any(|e| fs::read_to_string(e.path().join("comm")).is_ok_and(|name| is_game(&name)))
}

fn connection() -> Result<gio::DBusConnection, String> {
    gio::bus_get_sync(gio::BusType::Session, gio::Cancellable::NONE).map_err(|e| e.to_string())
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipboardStatus {
    klipper: bool,
    game: bool,
}

#[tauri::command]
pub async fn clipboard_status() -> Result<ClipboardStatus, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let klipper = connection()
            .ok()
            .and_then(|bus| {
                bus.call_sync(
                    Some("org.freedesktop.DBus"),
                    "/org/freedesktop/DBus",
                    "org.freedesktop.DBus",
                    "NameHasOwner",
                    Some(&(SERVICE,).to_variant()),
                    None,
                    gio::DBusCallFlags::NONE,
                    800,
                    gio::Cancellable::NONE,
                )
                .ok()
            })
            .and_then(|reply| reply.get::<(bool,)>())
            .is_some_and(|(active,)| active);
        ClipboardStatus { klipper, game: game_running() }
    })
    .await
    .map_err(|e| e.to_string())
}

fn read_current(bus: &gio::DBusConnection) -> Result<String, String> {
    let reply = bus
        .call_sync(
            Some(SERVICE),
            OBJECT,
            INTERFACE,
            "getClipboardContents",
            None,
            None,
            gio::DBusCallFlags::NO_AUTO_START,
            900,
            gio::Cancellable::NONE,
        )
        .map_err(|_| "KDE Clipboard is unavailable. Enable Klipper or paste the item in the main window.")?;
    reply.child_value(0).str().and_then(item_text).ok_or_else(|| "Copy a PoE2 item with Ctrl+Alt+C first.".to_string())
}

#[tauri::command]
pub async fn inspect_clipboard(app: AppHandle) -> Result<(), String> {
    let text =
        tauri::async_runtime::spawn_blocking(|| read_current(&connection()?)).await.map_err(|e| e.to_string())??;
    app.emit("item-copy", ItemCopyEvent::Copied { text }).map_err(|e| e.to_string())
}

pub fn subscribe(app: &AppHandle) -> Result<(), String> {
    let handle = app.clone();
    let newest = Arc::new(AtomicU64::new(0));
    let sub = connection()?.subscribe_to_signal(
        Some(SERVICE),
        Some(INTERFACE),
        Some("clipboardHistoryUpdated"),
        Some(OBJECT),
        None,
        gio::DBusSignalFlags::NONE,
        move |signal| {
            let latest = newest.clone();
            let id = latest.fetch_add(1, Ordering::Relaxed) + 1;
            let mode = settings::current(&handle).kde.watch;
            if mode == WatchMode::Manual {
                return;
            }
            let app = handle.clone();
            let bus = signal.connection.clone();
            // Klipper can send several changes for one selection. Only process the
            // latest after it settles, including when a previous read is in flight.
            glib::timeout_add_local_once(std::time::Duration::from_millis(55), move || {
                if id != latest.load(Ordering::Relaxed) {
                    return;
                }
                tauri::async_runtime::spawn_blocking(move || {
                    if mode == WatchMode::Game && !game_running() {
                        return;
                    }
                    if settings::current(&app).kde.watch == mode
                        && let Ok(text) = read_current(&bus)
                        && id == latest.load(Ordering::Relaxed)
                        && settings::current(&app).kde.watch == mode
                    {
                        let _ = app.emit("item-copy", ItemCopyEvent::Copied { text });
                    }
                });
            });
        },
    );
    app.manage(sub);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_copied_items_pass() {
        let copy = include_str!("../../../src/item/fixtures/magic-sword.txt");
        assert!(item_text(&copy.replace('\n', "\r\n")).is_some());
        assert!(item_text("Classe d’objet : Bottes\nRareté : Rare\nBottes\n--------\nNiveau 1").is_some());
        assert!(item_text("password").is_none());
        assert!(item_text("Item Class: text\nRarity: Missing").is_none());
        assert!(item_text(&format!("{copy}{}", "x".repeat(MAX_COPY))).is_none());
    }
    #[test]
    fn recognizes_proton_comm_names() {
        for name in ["PathOfExileStea\n", "PathOfExile_x64", "PathOfExile2.ex", "PathOfExile.exe"] {
            assert!(is_game(name));
        }
        for name in ["steam", "wine", "lazypoe2", "PathOfExileHelp"] {
            assert!(!is_game(name));
        }
    }
}
