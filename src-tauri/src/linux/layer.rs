//! GLib runs these functions on GTK's main thread. Tauri owns the GtkWindow.
//! Use the stable GTK3 C ABI so the bindings match the gtk crate used by Tauri.
use gtk::glib::translate::ToGlibPtr;
use gtk::prelude::*;
use gtk::{ApplicationWindow, ffi::GtkWindow, gdk::ffi::GdkMonitor};
use serde::Serialize;
use std::ffi::c_char;
use tauri::{AppHandle, Emitter, Manager};

use super::KdeSettings;
use crate::{log, settings};

const LEFT: i32 = 0;
const RIGHT: i32 = 1;
const TOP: i32 = 2;
const OVERLAY: i32 = 3;
const KEYBOARD_NONE: i32 = 0;

#[link(name = "gtk-layer-shell")]
unsafe extern "C" {
    fn gtk_layer_is_supported() -> i32;
    fn gtk_layer_init_for_window(window: *mut GtkWindow);
    fn gtk_layer_is_layer_window(window: *mut GtkWindow) -> i32;
    fn gtk_layer_set_layer(window: *mut GtkWindow, layer: i32);
    fn gtk_layer_set_namespace(window: *mut GtkWindow, namespace: *const c_char);
    fn gtk_layer_set_monitor(window: *mut GtkWindow, monitor: *mut GdkMonitor);
    fn gtk_layer_set_anchor(window: *mut GtkWindow, edge: i32, value: i32);
    fn gtk_layer_set_margin(window: *mut GtkWindow, edge: i32, value: i32);
    fn gtk_layer_set_keyboard_mode(window: *mut GtkWindow, mode: i32);
}

fn overlay(app: &AppHandle) -> Result<ApplicationWindow, String> {
    app.get_webview_window("overlay").ok_or("Overlay window not found")?.gtk_window().map_err(|e| e.to_string())
}

fn ptr(win: &ApplicationWindow) -> *mut GtkWindow {
    win.upcast_ref::<gtk::Window>().to_glib_none().0
}

pub fn init(app: &AppHandle) -> Result<(), String> {
    let win = overlay(app)?;
    win.set_accept_focus(false);
    win.set_focus_on_map(false);
    // SAFETY: GTK is initialised, win is still hidden, and all pointers are borrowed
    // only for the duration of each call. A layer role must precede realization.
    unsafe {
        if gtk_layer_is_supported() == 0 {
            return Err("The compositor does not support Wayland layer shell".into());
        }
        if win.is_realized() {
            return Err("Overlay was realized before layer setup".into());
        }
        gtk_layer_init_for_window(ptr(&win));
        gtk_layer_set_namespace(ptr(&win), c"lazypoe2".as_ptr());
        gtk_layer_set_layer(ptr(&win), OVERLAY);
        gtk_layer_set_keyboard_mode(ptr(&win), KEYBOARD_NONE);
        gtk_layer_set_anchor(ptr(&win), TOP, 1);
        gtk_layer_set_margin(ptr(&win), TOP, 32);
    }
    log::line("KDE overlay initialized on the Wayland overlay layer with keyboard input disabled.");
    Ok(())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LayerStatus {
    available: bool,
    monitors: Vec<String>,
}

#[tauri::command]
pub fn layer_status(app: AppHandle) -> Result<LayerStatus, String> {
    let win = overlay(&app)?;
    let screen = win.display();
    let monitors = (0..screen.n_monitors())
        .filter_map(|i| screen.monitor(i))
        .map(|m| {
            let rect = m.geometry();
            format!("{} · {} × {}", m.model().as_deref().unwrap_or("Display"), rect.width(), rect.height())
        })
        .collect();
    // SAFETY: ptr points to the live GTK window on this thread.
    let available = unsafe { gtk_layer_is_layer_window(ptr(&win)) != 0 };
    Ok(LayerStatus { available, monitors })
}

fn position(win: &ApplicationWindow, kde: &KdeSettings, scale: f64) -> Result<(), String> {
    let display = win.display();
    let monitor = kde.monitor.and_then(|i| display.monitor(i as i32));
    let size = monitor
        .clone()
        .or_else(|| display.primary_monitor())
        .or_else(|| display.monitor(0))
        .ok_or("No active display")?
        .geometry();
    let width = ((580.0 * scale.clamp(0.75, 1.5)) as i32).min(size.width() - 40).max(280);
    let height = (size.height() - 96).clamp(240, 1040);
    // SAFETY: pointers are borrowed from live GTK objects. A null monitor lets
    // the compositor pick the active output. No global screen coordinates.
    unsafe {
        if gtk_layer_is_layer_window(ptr(win)) == 0 {
            return Err("Wayland overlay unavailable. Use the main window to inspect this item.".into());
        }
        gtk_layer_set_monitor(ptr(win), monitor.to_glib_none().0);
        gtk_layer_set_anchor(ptr(win), LEFT, (!kde.right_side).into());
        gtk_layer_set_anchor(ptr(win), RIGHT, kde.right_side.into());
        gtk_layer_set_margin(ptr(win), LEFT, 20);
        gtk_layer_set_margin(ptr(win), RIGHT, 20);
    }
    win.set_size_request(width, height);
    win.resize(1, 1);
    Ok(())
}

#[tauri::command]
pub fn show_overlay(app: AppHandle) -> Result<(), String> {
    let win = overlay(&app)?;
    let current = settings::current(&app);
    position(&win, &current.kde, current.overlay.scale)?;
    win.show_all();
    win.queue_draw();
    Ok(())
}

#[tauri::command]
pub fn hide_overlay(app: AppHandle) -> Result<(), String> {
    overlay(&app)?.hide();
    app.emit_to("overlay", "overlay-hidden", ()).map_err(|e| e.to_string())
}
