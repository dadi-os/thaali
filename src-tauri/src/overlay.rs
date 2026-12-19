//! Surfaces drawn above a running page: a menu, the Chaavi popover or a dialog. A native page view
//! always sits above the app's own DOM, and transparent webviews are not available, so each surface
//! is its own opaque child webview, sized to exactly the surface and placed above the page. The page
//! under it keeps running. The app's second React root (`?overlay=<id>`) draws the surface from the
//! description kept here and reports choices back to the main window by event.

use std::collections::HashMap;
use std::sync::Mutex;

use tauri::webview::WebviewBuilder;
use tauri::{AppHandle, LogicalPosition, LogicalSize, Manager, Rect, State, WebviewUrl};

use crate::browser::PageRect;

#[derive(Default)]
pub struct OverlayState {
    surfaces: Mutex<HashMap<String, String>>,
}

fn label(id: &str) -> String {
    format!("overlay-{id}")
}

fn bounds(rect: PageRect) -> Rect {
    Rect { position: LogicalPosition::new(rect.x, rect.y).into(), size: LogicalSize::new(rect.width.max(1.0), rect.height.max(1.0)).into() }
}

/// Opens (or replaces) the surface `id`, described by the JSON in `surface`, at `rect` in window coordinates.
#[tauri::command]
pub async fn overlay_open(app: AppHandle, state: State<'_, OverlayState>, id: String, surface: String, rect: PageRect) -> Result<(), String> {
    if id.is_empty() || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
        return Err("invalid_request: an overlay id is letters, digits and dashes".into());
    }
    if let Some(old) = app.get_webview(&label(&id)) {
        old.close().map_err(|e| e.to_string())?;
    }
    state.surfaces.lock().unwrap().insert(id.clone(), surface);
    let window = app.get_window("main").ok_or("main window is missing")?;
    let builder = WebviewBuilder::new(label(&id), WebviewUrl::App(format!("index.html?overlay={id}").into()));
    let created = window.add_child(builder).map_err(|e| format!("open overlay {id}: {e}"))?;
    // It starts hidden at the size it was given (the window's, so the surface measures itself with room to spare) and
    // appears where it belongs once it has measured itself: `overlay_place`.
    created.set_bounds(bounds(rect)).map_err(|e| e.to_string())?;
    created.hide().map_err(|e| e.to_string())?;
    Ok(())
}

/// The description of surface `id`, read by the overlay's own page when it starts.
#[tauri::command]
pub fn overlay_surface(state: State<'_, OverlayState>, id: String) -> Result<String, String> {
    state.surfaces.lock().unwrap().get(&id).cloned().ok_or_else(|| format!("not_found: no overlay {id}"))
}

/// Moves, sizes and shows surface `id`; the overlay's page calls it once it has measured its content. It takes focus unless `focus` is false.
#[tauri::command]
pub async fn overlay_place(app: AppHandle, id: String, rect: PageRect, focus: Option<bool>) -> Result<(), String> {
    match app.get_webview(&label(&id)) {
        Some(wv) => {
            wv.set_bounds(bounds(rect)).map_err(|e| e.to_string())?;
            wv.show().map_err(|e| e.to_string())?;
            // A notice or a suggestion beside a field never takes the keyboard from the page under it.
            if focus.unwrap_or(true) {
                wv.set_focus().map_err(|e| e.to_string())?;
            }
            Ok(())
        }
        None => Ok(()),
    }
}

/// Closes surface `id`.
#[tauri::command]
pub async fn overlay_close(app: AppHandle, state: State<'_, OverlayState>, id: String) -> Result<(), String> {
    state.surfaces.lock().unwrap().remove(&id);
    match app.get_webview(&label(&id)) {
        Some(wv) => wv.close().map_err(|e| e.to_string()),
        None => Ok(()),
    }
}
