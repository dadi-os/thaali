//! Surfaces drawn above a running page: a menu, the Chaavi popover, a dialog or the toasts. A native page view
//! always sits above the app's own DOM, and transparent webviews are not available, so a surface is drawn in
//! an opaque child webview placed above the page, cut to the rounded cards it draws where the platform can
//! (`views.rs`). The page under it keeps running. The app's second React root (`?overlay=<id>`) draws the
//! surface from the description kept here and reports choices back to the main window by event.
//!
//! A view is made once per id and kept: closing a surface moves its view outside the window, still shown, so
//! the next surface is drawn in a running view and is on screen within a few frames (making a view took about
//! 430 ms a menu). A kept view is never hidden, because a hidden view does not draw.

use std::collections::HashMap;
use std::sync::Mutex;

use tauri::webview::WebviewBuilder;
use tauri::{AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, Rect, State, WebviewUrl};

use crate::browser::{flash, clear_closing, is_closing, native, PageRect};
use crate::views::Card;

#[derive(Default)]
pub struct OverlayState {
    surfaces: Mutex<HashMap<String, String>>,
    /// The window-sized rectangle each surface was last opened with: where its view measures itself, and the size it is kept at.
    homes: Mutex<HashMap<String, PageRect>>,
    /// Surfaces whose view is on screen, with where it is; the others are kept outside the window.
    placed: Mutex<HashMap<String, PageRect>>,
    /// The cards and shadow each view on screen is cut to, to cut it again when it is brought back above a page.
    shapes: Mutex<HashMap<String, (Vec<Card>, Option<[f64; 3]>)>>,
}

/// Where a view is kept while it shows nothing: at its size, wholly to the left of the window.
fn away(rect: PageRect) -> PageRect {
    PageRect { x: -(rect.width + 64.0), ..rect }
}

/// Brings every surface on screen back above the page views: a page that is shown goes above its siblings, and a toast must stay over it.
/// The caller holds the native-view lock.
pub(crate) fn raise_placed(app: &AppHandle) {
    let state = app.state::<OverlayState>();
    let ids: Vec<String> = state.placed.lock().unwrap().keys().cloned().collect();
    for id in ids {
        if is_closing(app, &label(&id)) {
            continue;
        }
        let Some(wv) = app.get_webview(&label(&id)) else { continue };
        if let Err(e) = wv.show() {
            crate::logutil::emit("warn", format!("raise overlay {id}: {e}"));
        }
        if let Some((cards, shadow)) = state.shapes.lock().unwrap().get(&id).cloned() {
            crate::views::shape(&wv, cards, shadow);
        }
    }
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

/// Opens (or updates in place) the surface `id`, described by the JSON in `surface`; `rect` is the window's own rectangle, the room the surface measures
/// itself in. Answers true when a view had to be made for it (the slow path, once per id).
#[tauri::command]
pub async fn overlay_open(app: AppHandle, state: State<'_, OverlayState>, id: String, surface: String, rect: PageRect) -> Result<bool, String> {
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
    state.homes.lock().unwrap().insert(id.clone(), rect);
    if plan(app.get_webview(&label(&id)).is_some(), is_closing(&app, &label(&id))) == OpenPlan::UpdateInPlace {
        if state.placed.lock().unwrap().contains_key(&id) {
            // The surface changed under a view that is on screen: it reads the new description and places itself again.
            flash("overlay_update", &id);
        } else if let Some(wv) = app.get_webview(&label(&id)) {
            // A kept view: it gets the window's room to measure the new surface in, where it is.
            flash("overlay_reuse", &id);
            wv.set_bounds(bounds(away(rect))).map_err(|e| e.to_string())?;
        }
        return app.emit("overlay-surface", &id).map(|_| false).map_err(|e| e.to_string());
    }
    flash("overlay_create", &id);
    clear_closing(&label(&id));
    let window = app.get_window("main").ok_or("main window is missing")?;
    // A new view is visible and above everything, so it is made outside the window, at the window's size (the surface measures itself with room to spare),
    // and it stays shown there: its page draws the surface before `overlay_place` moves it in.
    let builder = WebviewBuilder::new(label(&id), WebviewUrl::App(format!("index.html?overlay={id}").into())).bounds(bounds(away(rect)));
    window.add_child(builder).map_err(|e| format!("open overlay {id}: {e}"))?;
    Ok(true)
}

/// The description of surface `id`, read by the overlay's own page when it starts.
#[tauri::command]
pub fn overlay_surface(state: State<'_, OverlayState>, id: String) -> Result<String, String> {
    state.surfaces.lock().unwrap().get(&id).cloned().ok_or_else(|| format!("not_found: no overlay {id}"))
}

/// Puts surface `id` on screen at `rect`, cut to `cards` (each x, y, width, height, corner radius, opacity in the view's own coordinates) with `shadow`
/// (opacity, blur radius, drop) under them where the platform can; the overlay's page calls it once it has drawn its content, and again whenever the content
/// moves. The first call of a showing brings the view above the page and gives it the keyboard unless `focus` is false.
#[tauri::command]
pub async fn overlay_place(app: AppHandle, state: State<'_, OverlayState>, id: String, rect: PageRect, focus: Option<bool>, cards: Option<Vec<Card>>, shadow: Option<[f64; 3]>) -> Result<(), String> {
    let _op = native();
    if is_closing(&app, &label(&id)) || !state.surfaces.lock().unwrap().contains_key(&id) {
        // A surface that was closed while its page was still drawing stays away.
        return Ok(());
    }
    let Some(wv) = app.get_webview(&label(&id)) else { return Ok(()) };
    let before = state.placed.lock().unwrap().insert(id.clone(), rect);
    if before != Some(rect) {
        flash("overlay_place", &format!("{id} {}x{} at {},{}", rect.width, rect.height, rect.x, rect.y));
        wv.set_bounds(bounds(rect)).map_err(|e| e.to_string())?;
    }
    if before.is_none() {
        wv.show().map_err(|e| e.to_string())?;
        // A notice or a suggestion beside a field never takes the keyboard from the page under it.
        if focus.unwrap_or(true) {
            wv.set_focus().map_err(|e| e.to_string())?;
        }
    }
    let cards = cards.unwrap_or_default();
    crate::views::shape(&wv, cards.clone(), shadow);
    state.shapes.lock().unwrap().insert(id, (cards, shadow));
    Ok(())
}

/// Closes surface `id`: its view is moved outside the window and kept for the next surface, and its page is told to draw nothing.
#[tauri::command]
pub async fn overlay_close(app: AppHandle, state: State<'_, OverlayState>, id: String) -> Result<(), String> {
    state.surfaces.lock().unwrap().remove(&id);
    let _op = native();
    let was_placed = state.placed.lock().unwrap().remove(&id).is_some();
    state.shapes.lock().unwrap().remove(&id);
    if is_closing(&app, &label(&id)) {
        return Ok(());
    }
    let Some(wv) = app.get_webview(&label(&id)) else { return Ok(()) };
    if was_placed {
        flash("overlay_park", &id);
        crate::views::shape(&wv, Vec::new(), None);
        if let Some(home) = state.homes.lock().unwrap().get(&id).copied() {
            wv.set_bounds(bounds(away(home))).map_err(|e| e.to_string())?;
        }
    }
    app.emit("overlay-surface", &id).map_err(|e| e.to_string())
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
    fn a_kept_view_is_at_its_size_wholly_outside_the_window() {
        let home = PageRect { x: 0.0, y: 0.0, width: 1280.0, height: 800.0 };
        let kept = away(home);
        assert_eq!((kept.width, kept.height, kept.y), (home.width, home.height, home.y));
        assert!(kept.x + kept.width < 0.0);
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
