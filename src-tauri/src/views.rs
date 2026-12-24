//! Native touches on page and overlay views that the runtime has no call for (macOS, `views.m`): a page view fading in over the picture that stood in for it,
//! and an overlay view cut to the rounded cards it draws, with their shadow, so nothing square shows around a toast or a menu. Elsewhere both do nothing: a
//! page appears at once and an overlay is the plain rectangle its page draws edge to edge.

use tauri::Webview;

#[cfg(target_os = "macos")]
use std::ffi::c_void;

#[cfg(target_os = "macos")]
unsafe extern "C" {
    fn thaali_view_fade_in(view: *mut c_void, seconds: f64);
    fn thaali_overlay_shape(view: *mut c_void, shapes: *const f64, count: usize, shadow_opacity: f64, shadow_blur: f64, shadow_y: f64);
}

/// One card of an overlay in its view's own coordinates (origin top left): x, y, width, height, corner radius, opacity.
pub(crate) type Card = [f64; 6];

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
