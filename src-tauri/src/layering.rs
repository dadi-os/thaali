//! The layered page (macOS, experimental): the app's own webview sits above the native page views, and a native mask cuts a hole over the page's slot, so a
//! popover, menu, tooltip or modal is drawn over the live page and the page never steps away. React reports `Regions`; the same regions decide what the mask
//! shows and where a click goes (`thaali_layering_hit`, called from `layering.m`'s `hitTest:`). Windows and Linux keep the overlay views.

use serde::Deserialize;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use tauri::AppHandle;

use crate::logutil;

/// A rectangle in window coordinates (logical pixels, origin top left) with an optional corner radius.
#[derive(Clone, Copy, Debug, Default, PartialEq, Deserialize)]
pub struct Shape {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    #[serde(default)]
    pub radius: f64,
}

impl Shape {
    /// Whether the point is inside the rounded rectangle.
    pub fn contains(&self, px: f64, py: f64) -> bool {
        if px < self.x || py < self.y || px >= self.x + self.width || py >= self.y + self.height {
            return false;
        }
        let r = self.radius.max(0.0).min(self.width.min(self.height) / 2.0);
        if r == 0.0 {
            return true;
        }
        let cx = if px < self.x + r { self.x + r } else if px > self.x + self.width - r { self.x + self.width - r } else { px };
        let cy = if py < self.y + r { self.y + r } else if py > self.y + self.height - r { self.y + self.height - r } else { py };
        (px - cx).powi(2) + (py - cy).powi(2) <= r * r
    }
}

/// What React draws over the page: the page's slot, the shapes of the layers that meet it, and the dim of a modal.
#[derive(Clone, Debug, Default, PartialEq, Deserialize)]
pub struct Regions {
    pub slot: Option<Shape>,
    pub shapes: Vec<Shape>,
    pub scrim: Option<f64>,
}

impl Regions {
    /// Whether a click at the point belongs to the app's webview. Outside the slot it does. Inside, it reaches the page unless a shape is there, or a modal is
    /// open (its scrim takes every click, so a click outside the card can dismiss it).
    pub fn ui_at(&self, x: f64, y: f64) -> bool {
        match self.slot {
            None => true,
            Some(slot) => !slot.contains(x, y) || self.scrim.is_some() || self.shapes.iter().any(|s| s.contains(x, y)),
        }
    }
}

static REGIONS: Mutex<Regions> = Mutex::new(Regions { slot: None, shapes: Vec::new(), scrim: None });
static APPLIED: AtomicU64 = AtomicU64::new(0);
static SWAPS: AtomicU64 = AtomicU64::new(0);

/// Counts one page view hidden or shown, so the log can say how many swaps happened while the layered page was on (opening a layer must add none).
pub(crate) fn note_swap() {
    SWAPS.fetch_add(1, Ordering::Relaxed);
}

/// Called by `layering.m` for every mouse hit-test on the app's layer: whether the point (window coordinates, top left origin) is the app's.
#[cfg(target_os = "macos")]
#[no_mangle]
pub extern "C" fn thaali_layering_hit(x: f64, y: f64) -> bool {
    REGIONS.lock().map(|r| r.ui_at(x, y)).unwrap_or(true)
}

#[cfg(target_os = "macos")]
mod native {
    use super::*;
    use std::ffi::c_void;

    unsafe extern "C" {
        fn thaali_layering_install(view: *mut c_void) -> bool;
        fn thaali_layering_apply(slot: *const f64, shapes: *const f64, count: usize, scrim: f64);
    }

    pub fn install(app: &AppHandle) -> Result<(), String> {
        use tauri::Manager;
        use tauri_runtime_cef::WebviewCefExt;
        let main = app.get_webview("main").ok_or("no main webview")?;
        let (tx, rx) = std::sync::mpsc::channel();
        main.with_cef_webview(move |w| {
            use tauri_runtime_cef::cef::{ImplBrowser, ImplBrowserHost};
            let done = match w.browser().host() {
                Some(host) => unsafe { thaali_layering_install(host.window_handle().cast()) },
                None => false,
            };
            let _ = tx.send(done);
        })
        .map_err(|e| e.to_string())?;
        match rx.recv_timeout(std::time::Duration::from_secs(5)) {
            Ok(true) => Ok(()),
            Ok(false) => Err("the main webview has no native view to wrap".into()),
            Err(e) => Err(format!("layering install: {e}")),
        }
    }

    pub fn apply(app: &AppHandle, regions: Regions) -> Result<(), String> {
        use tauri::Manager;
        use tauri_runtime_cef::WebviewCefExt;
        let main = app.get_webview("main").ok_or("no main webview")?;
        let (tx, rx) = std::sync::mpsc::channel();
        main.with_cef_webview(move |_| {
            let flat = |s: &Shape| [s.x, s.y, s.width, s.height, s.radius];
            let slot = regions.slot.as_ref().map(flat);
            let shapes: Vec<f64> = regions.shapes.iter().flat_map(flat).collect();
            if let Ok(mut held) = REGIONS.lock() {
                *held = regions.clone();
            }
            unsafe {
                thaali_layering_apply(slot.as_ref().map_or(std::ptr::null(), |s| s.as_ptr()), shapes.as_ptr(), regions.shapes.len(), regions.scrim.unwrap_or(-1.0));
            }
            let _ = tx.send(());
        })
        .map_err(|e| e.to_string())?;
        rx.recv_timeout(std::time::Duration::from_secs(2)).map_err(|e| format!("layering apply: {e}"))
    }
}

/// Wraps the main webview in the layer view above the page views. Called once at launch when the layered page is switched on.
#[tauri::command]
pub async fn layering_install(app: AppHandle) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        tokio::task::spawn_blocking(move || native::install(&app)).await.map_err(|e| format!("internal_error: {e}"))?
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = app;
        Err("the layered page is macOS only".into())
    }
}

/// Moves the hole and the shapes to what React draws now, and logs how many swaps and applies happened so far every 50 applies.
#[tauri::command]
pub async fn layering_regions(app: AppHandle, regions: Regions) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        let started = std::time::Instant::now();
        let n = APPLIED.fetch_add(1, Ordering::Relaxed) + 1;
        tokio::task::spawn_blocking(move || native::apply(&app, regions)).await.map_err(|e| format!("internal_error: {e}"))??;
        if n % 50 == 0 {
            logutil::emit_with("info", &format!("layered_stats applies={n} page_swaps={} last_apply={} ms", SWAPS.load(Ordering::Relaxed), started.elapsed().as_millis()), Some("tab_timing"));
        }
        Ok(())
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (app, regions);
        Err("the layered page is macOS only".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn shape(x: f64, y: f64, w: f64, h: f64, radius: f64) -> Shape {
        Shape { x, y, width: w, height: h, radius }
    }

    #[test]
    fn rounded_corners_are_not_inside() {
        let s = shape(0.0, 0.0, 100.0, 100.0, 20.0);
        assert!(s.contains(50.0, 50.0));
        assert!(!s.contains(1.0, 1.0));
        assert!(s.contains(20.0, 1.0));
        assert!(!s.contains(100.0, 50.0));
    }

    #[test]
    fn no_page_means_everything_is_the_apps() {
        assert!(Regions::default().ui_at(500.0, 500.0));
    }

    #[test]
    fn the_hole_sends_clicks_to_the_page_and_a_shape_takes_them_back() {
        let regions = Regions { slot: Some(shape(200.0, 50.0, 800.0, 600.0, 0.0)), shapes: vec![shape(300.0, 100.0, 200.0, 100.0, 8.0)], scrim: None };
        assert!(regions.ui_at(100.0, 100.0), "the sidebar is the app's");
        assert!(!regions.ui_at(600.0, 400.0), "the page");
        assert!(regions.ui_at(400.0, 150.0), "a menu over the page");
        assert!(!regions.ui_at(250.0, 150.0), "beside the menu is the page again");
    }

    #[test]
    fn a_modal_scrim_takes_every_click_in_the_slot() {
        let regions = Regions { slot: Some(shape(200.0, 50.0, 800.0, 600.0, 0.0)), shapes: vec![], scrim: Some(0.4) };
        assert!(regions.ui_at(600.0, 400.0));
    }

    #[test]
    fn regions_arrive_from_react_as_json() {
        let regions: Regions = serde_json::from_str(r#"{"slot":{"x":1,"y":2,"width":3,"height":4},"shapes":[{"x":0,"y":0,"width":1,"height":1,"radius":2}],"scrim":null}"#).unwrap();
        assert_eq!(regions.slot.unwrap().radius, 0.0);
        assert_eq!(regions.shapes[0].radius, 2.0);
        assert_eq!(regions.scrim, None);
    }
}
