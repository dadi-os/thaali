//! Screen sharing for pages (`getDisplayMedia`). The runtime hands each request here; the person is asked
//! in the app, and only a confirmed share asks macOS for Screen Recording permission.
//!
//! The runtime can grant a page the whole screen, video only. It cannot grant one window: that needs a
//! window id the page's request does not carry. So the picker offers the screen and nothing it cannot give.

use std::collections::HashMap;
use std::sync::Mutex;

use tauri::{AppHandle, Manager, State};
use tauri_runtime_cef::DesktopCaptureRequest;

use crate::browser::BrowserEvent;

#[derive(Default)]
pub struct DisplayState {
    pending: Mutex<HashMap<u64, DesktopCaptureRequest>>,
    next: Mutex<u64>,
}

#[cfg(target_os = "macos")]
#[link(name = "CoreGraphics", kind = "framework")]
unsafe extern "C" {
    fn CGPreflightScreenCaptureAccess() -> bool;
    fn CGRequestScreenCaptureAccess() -> bool;
}

/// Whether this process may capture the screen; asks macOS (once, with its own prompt) when it has never been asked.
#[cfg(target_os = "macos")]
fn screen_recording_allowed() -> bool {
    // SAFETY: plain CoreGraphics calls with no arguments.
    unsafe { CGPreflightScreenCaptureAccess() || CGRequestScreenCaptureAccess() }
}

#[cfg(not(target_os = "macos"))]
fn screen_recording_allowed() -> bool {
    true
}

/// Starts routing screen share requests to React as `display` events.
pub fn install(app: &AppHandle) {
    let handle = app.clone();
    tauri_runtime_cef::set_desktop_capture_handler(move |request| {
        let state = handle.state::<DisplayState>();
        let id = {
            let mut next = state.next.lock().unwrap();
            *next += 1;
            *next
        };
        let (origin, wants_audio) = (request.origin.clone(), request.wants_audio);
        state.pending.lock().unwrap().insert(id, request);
        crate::browser::emit_event(&handle, BrowserEvent::Display { id, origin, wants_audio });
        // A request nobody answers (no tab on screen to ask in) is refused after a minute, so the page does not wait forever.
        let handle = handle.clone();
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(std::time::Duration::from_secs(60)).await;
            if let Some(request) = handle.state::<DisplayState>().pending.lock().unwrap().remove(&id) {
                request.answer(false);
            }
        });
    });
}

/// The person's answer to a `display` event. Sharing needs Screen Recording permission; without it the page is refused and the error says where to grant it.
#[tauri::command]
pub async fn browser_display_answer(state: State<'_, DisplayState>, id: u64, share: bool) -> Result<(), String> {
    let request = state.pending.lock().unwrap().remove(&id).ok_or_else(|| format!("not_found: no screen share request {id}"))?;
    if share && !screen_recording_allowed() {
        request.answer(false);
        return Err("screen_recording_denied: allow Dadi under System Settings, Privacy and Security, Screen Recording, then share again".into());
    }
    request.answer(share);
    Ok(())
}
