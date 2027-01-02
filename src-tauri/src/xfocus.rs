//! Keyboard focus among several page views on X11, where the engine cannot be asked to let go of it.
//!
//! Each page view is an X window of the runtime's (`wrapper`) holding Chromium's own window as its child. Chromium counts its window active, and so the page
//! focused (`document.hasFocus()`, no `blur`), from the focus events that window is sent, and from its own say-so when it asks for the focus on being shown:
//! that request is one the X server may ignore, and then no `FocusOut` ever comes to take the flag back. CEF's `SetFocus(false)` does nothing on Linux. So the
//! page that must not have the keyboard is sent the `FocusOut` the server owes it, and when the server's focus really is in that page it is moved to the view
//! that should hold it first. Nothing is asked of the server for a window of another application.

use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};

use x11rb::connection::Connection;
use x11rb::protocol::xproto::{ConnectionExt, EventMask, FocusInEvent, InputFocus, NotifyDetail, NotifyMode, Window, FOCUS_OUT_EVENT};
use x11rb::rust_connection::RustConnection;

/// The one connection these requests go over; none when there is no X server to talk to (a Wayland session), which is found out once.
fn server() -> Option<&'static RustConnection> {
    static SERVER: OnceLock<Option<RustConnection>> = OnceLock::new();
    SERVER.get_or_init(|| x11rb::connect(None).ok().map(|(connection, _)| connection)).as_ref()
}

/// Chromium's window in each view, by the view's label, as last seen.
fn inner() -> &'static Mutex<HashMap<String, Window>> {
    static INNER: OnceLock<Mutex<HashMap<String, Window>>> = OnceLock::new();
    INNER.get_or_init(Default::default)
}

fn children(server: &RustConnection, wrapper: Window) -> Vec<Window> {
    server.query_tree(wrapper).ok().and_then(|cookie| cookie.reply().ok()).map(|tree| tree.children).unwrap_or_default()
}

/// Notes where the view `label` is, so the keyboard can be handed to it from a view that must give it up.
pub fn know(label: &str, wrapper: u64) {
    let Some(server) = server() else { return };
    let Ok(wrapper) = Window::try_from(wrapper) else { return };
    if wrapper == 0 {
        return;
    }
    if let Some(first) = children(server, wrapper).first() {
        inner().lock().unwrap_or_else(|e| e.into_inner()).insert(label.to_string(), *first);
    }
}

/// Forgets a view that is gone.
pub fn forget(label: &str) {
    inner().lock().unwrap_or_else(|e| e.into_inner()).remove(label);
}

/// Takes the keyboard from the view whose window is `wrapper`: when the server's focus is in it, the focus goes to the view `holder` (left where it is when
/// that view is not known), and Chromium's window in it is told it has lost the focus, whether or not the server thought it had it.
pub fn release(wrapper: u64, holder: Option<&str>) -> Result<(), String> {
    let Some(server) = server() else { return Ok(()) };
    let wrapper = Window::try_from(wrapper).map_err(|e| e.to_string())?;
    if wrapper == 0 {
        return Ok(());
    }
    let within = children(server, wrapper);
    let focus = server.get_input_focus().map_err(|e| e.to_string())?.reply().map_err(|e| e.to_string())?.focus;
    if focus == wrapper || within.contains(&focus) {
        let to = holder.and_then(|label| inner().lock().unwrap_or_else(|e| e.into_inner()).get(label).copied());
        if let Some(to) = to {
            server.set_input_focus(InputFocus::PARENT, to, x11rb::CURRENT_TIME).map_err(|e| e.to_string())?.ignore_error();
        }
    }
    for window in within {
        let lost = FocusInEvent { response_type: FOCUS_OUT_EVENT, detail: NotifyDetail::NONLINEAR, sequence: 0, event: window, mode: NotifyMode::NORMAL };
        server.send_event(false, window, EventMask::FOCUS_CHANGE, lost).map_err(|e| e.to_string())?.ignore_error();
    }
    server.flush().map_err(|e| e.to_string())
}
