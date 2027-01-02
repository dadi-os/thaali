//! Native touches on views and windows that the runtime has no call for (macOS, `views.m`): a page view fading in over the picture that stood in for it,
//! an overlay view cut to the rounded cards it draws, with their shadow, so nothing square shows around a toast or a menu, and text undo in a window that
//! is not the app's. Elsewhere all do nothing: a page appears at once, an overlay is the plain rectangle its page draws edge to edge, and such a window
//! hears Ctrl+Z itself.

use tauri::{AppHandle, Webview};

#[cfg(target_os = "macos")]
use std::ffi::c_void;

#[cfg(target_os = "macos")]
unsafe extern "C" {
    fn thaali_view_fade_in(view: *mut c_void, seconds: f64);
    fn thaali_undo_outside(main_window: *mut c_void) -> bool;
    fn thaali_watch_presses();
    fn thaali_presses() -> u64;
    fn thaali_view_round(view: *mut c_void, radius: f64);
    #[cfg(debug_assertions)]
    fn thaali_window_png(view: *mut c_void, path: *const std::ffi::c_char) -> bool;
    fn thaali_overlay_shape(view: *mut c_void, shapes: *const f64, count: usize, shadow_opacity: f64, shadow_blur: f64, shadow_y: f64);
}

/// One card of an overlay in its view's own coordinates (origin top left): x, y, width, height, corner radius, opacity.
pub(crate) type Card = [f64; 6];

/// Starts counting presses for [`presses`]. Called once, on the main thread, when the menu is installed.
pub(crate) fn watch_presses() {
    #[cfg(target_os = "macos")]
    unsafe {
        thaali_watch_presses()
    }
}

/// A number that changes with every key pressed afresh and every menu opened, and stays the same while a key is held and repeats. It goes with each menu action, so the page can tell
/// an accelerator repeating under a held key from a second press, which the menu itself does not say. `None` where the platform's menu is not watched (Linux, Windows).
pub(crate) fn presses() -> Option<u64> {
    #[cfg(target_os = "macos")]
    {
        Some(unsafe { thaali_presses() })
    }
    #[cfg(not(target_os = "macos"))]
    {
        None
    }
}

/// When a window other than the main one is key (a sign-in popup, DevTools), sends it the standard `undo:` action and answers true. Main thread only.
pub(crate) fn undo_outside_main(app: &AppHandle) -> bool {
    #[cfg(target_os = "macos")]
    {
        use tauri::Manager;
        match app.get_window("main").map(|w| w.ns_window()) {
            Some(Ok(main)) => unsafe { thaali_undo_outside(main) },
            Some(Err(e)) => {
                crate::logutil::emit("warn", format!("undo: the main window has no native window: {e}"));
                false
            }
            None => false,
        }
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = app;
        false
    }
}

/// Fades `wv` in over `ms`, from see-through to solid. The caller holds the native-view lock and has checked the view is not closing.
pub(crate) fn fade_in(wv: &Webview, ms: u32) {
    #[cfg(target_os = "macos")]
    {
        use tauri_runtime_cef::WebviewCefExt;
        let seconds = f64::from(ms) / 1000.0;
        let asked = wv.with_cef_webview(move |w| {
            use tauri_runtime_cef::cef::{ImplBrowser, ImplBrowserHost};
            if let Some(host) = w.browser().host() {
                unsafe { thaali_view_fade_in(host.window_handle().cast(), seconds) };
            }
        });
        if let Err(e) = asked {
            crate::logutil::emit("warn", format!("fade {}: {e}", wv.label()));
        }
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (wv, ms);
    }
}

/// Development builds: writes the window `wv` is in, as composited on screen, to a PNG at `path` (macOS; elsewhere an error).
#[cfg(debug_assertions)]
pub(crate) fn window_png(wv: &Webview, path: &str) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        use tauri_runtime_cef::WebviewCefExt;
        let to = std::ffi::CString::new(path).map_err(|e| e.to_string())?;
        let (tx, rx) = std::sync::mpsc::channel();
        wv.with_cef_webview(move |w| {
            use tauri_runtime_cef::cef::{ImplBrowser, ImplBrowserHost};
            let wrote = w.browser().host().is_some_and(|host| unsafe { thaali_window_png(host.window_handle().cast(), to.as_ptr()) });
            let _ = tx.send(wrote);
        })
        .map_err(|e| e.to_string())?;
        match rx.recv_timeout(std::time::Duration::from_secs(5)) {
            Ok(true) => Ok(()),
            _ => Err("the window could not be pictured".into()),
        }
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (wv, path);
        Err("window pictures are taken on macOS only".into())
    }
}

/// Rounds the bottom corners of a page's view by `radius` (0: square again), where the platform can clip a native view (macOS); elsewhere the view stays a
/// rectangle. The caller holds the native-view lock and has checked the view is not closing.
pub(crate) fn round(wv: &Webview, radius: f64) {
    #[cfg(target_os = "macos")]
    {
        use tauri_runtime_cef::WebviewCefExt;
        let asked = wv.with_cef_webview(move |w| {
            use tauri_runtime_cef::cef::{ImplBrowser, ImplBrowserHost};
            if let Some(host) = w.browser().host() {
                unsafe { thaali_view_round(host.window_handle().cast(), radius) };
            }
        });
        if let Err(e) = asked {
            crate::logutil::emit("warn", format!("round {}: {e}", wv.label()));
        }
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (wv, radius);
    }
}

/// Cuts `wv` to `cards` and casts `shadow` (opacity, blur radius, drop) under each; no cards makes it a plain rectangle again. The caller holds the
/// native-view lock and has checked the view is not closing.
pub(crate) fn shape(wv: &Webview, cards: Vec<Card>, shadow: Option<[f64; 3]>) {
    #[cfg(target_os = "macos")]
    {
        use tauri_runtime_cef::WebviewCefExt;
        let flat: Vec<f64> = cards.iter().filter(|card| card.iter().all(|n| n.is_finite())).flatten().copied().collect();
        let [opacity, blur, fall] = shadow.unwrap_or([0.0, 0.0, 0.0]);
        let asked = wv.with_cef_webview(move |w| {
            use tauri_runtime_cef::cef::{ImplBrowser, ImplBrowserHost};
            if let Some(host) = w.browser().host() {
                unsafe { thaali_overlay_shape(host.window_handle().cast(), flat.as_ptr(), flat.len() / 6, opacity, blur, fall) };
            }
        });
        if let Err(e) = asked {
            crate::logutil::emit("warn", format!("shape {}: {e}", wv.label()));
        }
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (wv, cards, shadow);
    }
}
