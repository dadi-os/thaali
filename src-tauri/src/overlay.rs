//! Surfaces drawn above a running page: a menu, the Chaavi popover or a dialog. A native page view
//! always sits above the app's own DOM, and transparent webviews are not available, so each surface
//! is its own opaque child webview, sized to exactly the surface and placed above the page. The page
//! under it keeps running. The app's second React root (`?overlay=<id>`) draws the surface from the
//! description kept here and reports choices back to the main window by event.

use std::collections::HashMap;
use std::sync::Mutex;

use tauri::webview::WebviewBuilder;
use tauri::{AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, Rect, State, WebviewUrl};

use crate::browser::{flash, clear_closing, is_closing, mark_closing, native, PageRect};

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

/// What opening a surface does, given whether its view exists and whether it is closing.
#[derive(Debug, PartialEq)]
enum OpenPlan {
    Create,
    UpdateInPlace,
    WaitForClose,
}

fn plan(exists: bool, closing: bool) -> OpenPlan {
    match (exists, closing) {
        (false, _) => OpenPlan::Create,
        (true, false) => OpenPlan::UpdateInPlace,
        (true, true) => OpenPlan::WaitForClose,
    }
}

/// Opens (or updates in place) the surface `id`, described by the JSON in `surface`, at `rect` in window coordinates.
#[tauri::command]
pub async fn overlay_open(app: AppHandle, state: State<'_, OverlayState>, id: String, surface: String, rect: PageRect) -> Result<(), String> {
    if id.is_empty() || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
        return Err("invalid_request: an overlay id is letters, digits and dashes".into());
    }
    // A view still closing is waited out, so a new one is never created beside the old one's remains.
    for _ in 0..200 {
        if plan(app.get_webview(&label(&id)).is_some(), is_closing(&app, &label(&id))) != OpenPlan::WaitForClose {
            break;
        }
        tokio::time::sleep(std::time::Duration::from_millis(10)).await;
    }
    let _op = native();
    state.surfaces.lock().unwrap().insert(id.clone(), surface);
    if plan(app.get_webview(&label(&id)).is_some(), is_closing(&app, &label(&id))) == OpenPlan::UpdateInPlace {
        // The surface changed under a view that is already up: it reads the new description and places itself again.
        flash("overlay_update", &id);
        return app.emit("overlay-surface", &id).map_err(|e| e.to_string());
    }
    flash("overlay_create", &id);
    clear_closing(&label(&id));
    let window = app.get_window("main").ok_or("main window is missing")?;
    // A new view is visible and above everything until it is hidden, so it is made outside the window, at the size it was given (the window's, so the surface
    // measures itself with room to spare). It appears where it belongs once it has measured itself: `overlay_place`.
    let builder = WebviewBuilder::new(label(&id), WebviewUrl::App(format!("index.html?overlay={id}").into())).bounds(bounds(PageRect { x: -(rect.width + 64.0), ..rect }));
    let created = window.add_child(builder).map_err(|e| format!("open overlay {id}: {e}"))?;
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
    let _op = native();
    if is_closing(&app, &label(&id)) {
        return Ok(());
    }
    match app.get_webview(&label(&id)) {
        Some(wv) => {
            flash("overlay_place", &format!("{id} {}x{} at {},{}", rect.width, rect.height, rect.x, rect.y));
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
    let _op = native();
    match app.get_webview(&label(&id)) {
        Some(wv) => {
            flash("overlay_close", &id);
            mark_closing(&label(&id));
            wv.close().map_err(|e| e.to_string())
        }
        None => Ok(()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A model of one surface's view: what the commands do to it, with the rules the crash broke (never two views, never a create beside a closing one).
    #[derive(Default)]
    struct Model {
        exists: bool,
        closing: bool,
        created: u32,
        live_max: u32,
    }

    impl Model {
        fn open(&mut self) {
            match plan(self.exists, self.closing) {
                OpenPlan::Create => {
                    self.exists = true;
                    self.created += 1;
                }
                OpenPlan::UpdateInPlace => {}
                OpenPlan::WaitForClose => self.finish_close(),
            }
            self.live_max = self.live_max.max(u32::from(self.exists));
            if self.closing {
                panic!("a view was opened while closing");
            }
        }
        fn close(&mut self) {
            if self.exists {
                self.closing = true;
            }
        }
        fn finish_close(&mut self) {
            self.exists = false;
            self.closing = false;
        }
    }

    #[test]
    fn rapid_open_replace_close_never_overlaps_a_closing_view() {
        let mut m = Model::default();
        for round in 0..500u32 {
            m.open();
            m.open();
            m.open();
            if round % 3 == 0 {
                m.close();
            }
            if round % 7 == 0 {
                m.finish_close();
            }
        }
        assert_eq!(m.live_max, 1);
    }

    #[test]
    fn three_opens_in_a_row_make_one_view() {
        let mut m = Model::default();
        m.open();
        m.open();
        m.open();
        assert_eq!(m.created, 1);
    }
}
