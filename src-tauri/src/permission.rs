//! What pages ask for: the camera, the microphone, location, notifications, the clipboard and the rest. The runtime hands each request here and the
//! page waits. A request the person has answered before for that site in that workspace is answered at once from `permissions.json`; any other is put
//! to them (`permission` event) and answered in place when they have (`browser_permission_answer`), so the page never reloads.
//!
//! The answers kept here are the only ones: the engine keeps a per-site answer of its own for most permissions and never asks again once it has one, so
//! its copy is brought in line with `permissions.json` whenever a page is navigated and whenever an answer is saved or forgotten.
//!
//! Screen sharing is `display.rs`.

use std::collections::HashMap;
use std::sync::Mutex;

use tauri::{AppHandle, Manager, State, Webview};
use tauri_runtime_cef::{PermissionAnswer, PermissionAsk, WebviewCefExt};

use crate::browser::{BrowserEvent, BrowserState};
use crate::logutil;

/// The permissions the engine keeps a per-site answer for, which `sync_site` brings in line.
const KEPT_BY_ENGINE: [&str; 13] =
    ["microphone", "camera", "geolocation", "notifications", "clipboardread", "midi", "sensors", "localfonts", "windowmanagement", "automaticdownloads", "idledetection", "keyboardlock", "pointerlock"];

struct Pending {
    ask: PermissionAsk,
    tab: String,
    workspace: String,
    origin: String,
}

#[derive(Default)]
pub struct PermissionState {
    pending: Mutex<HashMap<u64, Pending>>,
    next: Mutex<u64>,
}

/// An origin as the saved answers name it: scheme, host and port, no trailing slash.
fn site(url: &str) -> Option<String> {
    url.parse::<tauri::Url>().ok().map(|u| u.origin().ascii_serialization()).filter(|origin| origin != "null")
}

/// The answer kept for all of `permissions`: refused when any one is, allowed when every one is, none while any is unanswered.
fn kept(saved: &HashMap<(String, String, String), bool>, workspace: &str, origin: &str, permissions: &[String]) -> Option<bool> {
    let answers: Vec<Option<bool>> = permissions.iter().map(|p| saved.get(&(workspace.to_string(), origin.to_string(), p.clone())).copied()).collect();
    if answers.contains(&Some(false)) {
        Some(false)
    } else if answers.iter().all(|a| *a == Some(true)) {
        Some(true)
    } else {
        None
    }
}

/// Starts routing the permission requests of pages here.
pub fn install(app: &AppHandle) {
    let (asked, gone) = (app.clone(), app.clone());
    tauri_runtime_cef::set_permission_ask_handler(
        |label| label.starts_with("page-") || label.starts_with("spare-"),
        move |ask| receive(&asked, ask),
        move |label, prompt| {
            let state = gone.state::<PermissionState>();
            let ended: Vec<u64> = state.pending.lock().unwrap().iter().filter(|(_, p)| p.ask.label == label && p.ask.prompt == Some(prompt)).map(|(id, _)| *id).collect();
            end(&gone, &ended);
        },
    );
}

/// One request from a page. Runs on the engine's UI thread: it answers from what is kept or hands the question to React, and returns.
fn receive(app: &AppHandle, ask: PermissionAsk) {
    let browser = app.state::<BrowserState>();
    // A page no tab has claimed (a spare) has nobody to ask: dropping the request dismisses it.
    let Some(tab) = browser.tab_of(&ask.label) else { return };
    let Some(workspace) = browser.workspace_of(&tab) else { return };
    // The site is the tab's page, as the person sees it in the address bar; a frame asks in its name.
    let Some(origin) = browser.url_of(&tab).as_deref().and_then(site).or_else(|| site(&ask.origin)) else { return };
    let answer = kept(&browser.permissions.lock().unwrap(), &workspace, &origin, &ask.permissions);
    match answer {
        Some(true) => grant(app, ask, tab),
        Some(false) => ask.answer(PermissionAnswer::Deny),
        None => {
            let state = app.state::<PermissionState>();
            let id = {
                let mut next = state.next.lock().unwrap();
                *next += 1;
                *next
            };
            let permissions = ask.permissions.clone();
            state.pending.lock().unwrap().insert(id, Pending { ask, tab: tab.clone(), workspace: workspace.clone(), origin: origin.clone() });
            crate::browser::emit_event(app, BrowserEvent::Permission { id, tab, workspace, origin, permissions });
        }
    }
}

/// Gives the page what it asked for, once the operating system lets the app have it: macOS asks for the camera and the microphone itself, the first
/// time. When it refuses, the page is refused this once and React is told (`permission_refused`), so the person learns where to allow it.
fn grant(app: &AppHandle, ask: PermissionAsk, tab: String) {
    let devices: Vec<String> = ask.permissions.iter().filter(|p| matches!(p.as_str(), "microphone" | "camera")).cloned().collect();
    if devices.is_empty() || !cfg!(target_os = "macos") || fake_devices() {
        return ask.answer(PermissionAnswer::Allow);
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let refused = tokio::task::spawn_blocking(move || devices.into_iter().find(|device| !system_allows(device))).await.unwrap_or(None);
        match refused {
            None => ask.answer(PermissionAnswer::Allow),
            Some(permission) => {
                logutil::emit_with("warn", &format!("the system refuses the app the {permission}, so tab {tab} was refused it"), Some("permission_refused"));
                ask.answer(PermissionAnswer::Dismiss);
                crate::browser::emit_event(&app, BrowserEvent::PermissionRefused { tab, permission });
            }
        }
    });
}

/// Whether this development build was started with the engine's stand-in camera and microphone, which the operating system has no say over.
fn fake_devices() -> bool {
    cfg!(debug_assertions) && std::env::args().any(|arg| arg == "--use-fake-device-for-media-stream")
}

/// Whether the operating system lets the app use `device` (`microphone` or `camera`), asking the person with its own prompt when it never has. Blocks.
#[cfg(target_os = "macos")]
fn system_allows(device: &str) -> bool {
    unsafe extern "C" {
        fn thaali_media_access(video: i32) -> i32;
    }
    // SAFETY: a plain call; it blocks this worker thread, never the main one.
    unsafe { thaali_media_access(i32::from(device == "camera")) == 1 }
}

#[cfg(not(target_os = "macos"))]
fn system_allows(_device: &str) -> bool {
    true
}

/// Stops asking about the requests `ids`: dropping each dismisses it for its page, and React is told.
fn end(app: &AppHandle, ids: &[u64]) {
    let state = app.state::<PermissionState>();
    for id in ids {
        if let Some(pending) = state.pending.lock().unwrap().remove(id) {
            crate::browser::emit_event(app, BrowserEvent::PermissionEnded { id: *id, tab: pending.tab });
        }
    }
}

/// The page of `tab` is going (it loads another document, or the tab closes): what it was waiting on is no longer asked.
pub(crate) fn forget_tab(app: &AppHandle, tab: &str) {
    let ids: Vec<u64> = app.state::<PermissionState>().pending.lock().unwrap().iter().filter(|(_, p)| p.tab == tab).map(|(id, _)| *id).collect();
    end(app, &ids);
}

/// Brings the engine's own answers for the site of `url` in line with the kept ones, in the profile `page` belongs to.
pub(crate) fn sync_site(app: &AppHandle, page: &Webview, workspace: &str, url: &str) {
    let Some(origin) = site(url).filter(|origin| origin.starts_with("http")) else { return };
    let answers: Vec<(&str, Option<bool>)> = {
        let state = app.state::<BrowserState>();
        let saved = state.permissions.lock().unwrap();
        KEPT_BY_ENGINE.iter().map(|name| (*name, saved.get(&(workspace.to_string(), origin.clone(), name.to_string())).copied())).collect()
    };
    let sent = page.with_cef_webview(move |webview| {
        let browser = webview.browser();
        for (name, allowed) in answers {
            tauri_runtime_cef::set_permission_setting(&browser, &origin, name, allowed);
        }
    });
    if let Err(e) = sent {
        logutil::emit("warn", format!("permission answers not applied to the engine: {e}"));
    }
}

/// The person's answer to a `permission` event: allow or refuse, kept for the site in the workspace, or (`allowed` absent) leave it unanswered, which
/// refuses the page this once. The page's request resolves where it stands.
#[tauri::command]
pub fn browser_permission_answer(app: AppHandle, browser: State<BrowserState>, state: State<PermissionState>, id: u64, allowed: Option<bool>) -> Result<(), String> {
    let Pending { ask, tab, workspace, origin } = state.pending.lock().unwrap().remove(&id).ok_or_else(|| format!("not_found: no permission request {id}"))?;
    let Some(allowed) = allowed else {
        ask.answer(PermissionAnswer::Dismiss);
        return Ok(());
    };
    {
        let mut saved = browser.permissions.lock().unwrap();
        for permission in &ask.permissions {
            saved.insert((workspace.clone(), origin.clone(), permission.clone()), allowed);
        }
    }
    // The page is answered whether or not the answer could be written: it is waiting, and the answer holds for this run either way.
    let written = crate::browser::save_permissions(&app, &browser);
    if allowed {
        grant(&app, ask, tab);
    } else {
        ask.answer(PermissionAnswer::Deny);
    }
    written
}

#[cfg(test)]
mod tests {
    use super::*;

    fn saved(rows: &[(&str, bool)]) -> HashMap<(String, String, String), bool> {
        rows.iter().map(|(p, a)| (("w".to_string(), "https://exam.test".to_string(), p.to_string()), *a)).collect()
    }

    fn names(list: &[&str]) -> Vec<String> {
        list.iter().map(|n| n.to_string()).collect()
    }

    #[test]
    fn a_request_is_answered_from_what_is_kept_only_when_every_part_is() {
        let both = names(&["microphone", "camera"]);
        assert_eq!(kept(&saved(&[]), "w", "https://exam.test", &both), None);
        assert_eq!(kept(&saved(&[("microphone", true)]), "w", "https://exam.test", &both), None, "the camera is still to be asked");
        assert_eq!(kept(&saved(&[("microphone", true), ("camera", true)]), "w", "https://exam.test", &both), Some(true));
        assert_eq!(kept(&saved(&[("microphone", true), ("camera", false)]), "w", "https://exam.test", &both), Some(false), "one refusal refuses the request");
        assert_eq!(kept(&saved(&[("microphone", true), ("camera", true)]), "other", "https://exam.test", &both), None, "answers are per workspace");
    }

    #[test]
    fn a_site_is_named_without_a_trailing_slash() {
        assert_eq!(site("http://127.0.0.1:8765/").as_deref(), Some("http://127.0.0.1:8765"));
        assert_eq!(site("https://exam.test/a/b?c").as_deref(), Some("https://exam.test"));
        assert_eq!(site("about:blank"), None);
    }
}
