//! Making Dadi the computer's default browser, and receiving the links other apps hand it.
//!
//! macOS registers http/https and HTML documents in Info.plist and asks Launch Services to make
//! Dadi the handler (the system confirms). Linux asks `xdg-settings`. Windows does not let an app
//! set itself as default: the command opens Settings on the default-apps page.

use std::sync::Mutex;

use tauri::{AppHandle, Emitter, Manager, State};

use crate::logutil;

/// Links that arrived before the page was listening (a cold start from another app's link).
#[derive(Default)]
pub struct PendingLinks(Mutex<Vec<String>>);

/// Hands links to React: now when it is listening, and always kept until it asks (`browser_take_links`).
pub fn deliver(app: &AppHandle, urls: Vec<String>) {
    let urls: Vec<String> = urls.into_iter().filter(|u| u.starts_with("http://") || u.starts_with("https://")).collect();
    if urls.is_empty() {
        return;
    }
    logutil::emit("info", format!("links opened from another app: {}", urls.len()));
    app.state::<PendingLinks>().0.lock().unwrap().extend(urls);
    if let Err(e) = app.emit("open-links", ()) {
        logutil::emit("error", format!("open-links event: {e}"));
    }
}

/// The links waiting for the page, emptied by the call.
#[tauri::command]
pub fn browser_take_links(pending: State<PendingLinks>) -> Vec<String> {
    std::mem::take(&mut *pending.0.lock().unwrap())
}

/// Whether Dadi is the default handler of web links.
#[tauri::command]
pub async fn default_browser_status() -> Result<bool, String> {
    tokio::task::spawn_blocking(is_default).await.map_err(|e| format!("internal_error: {e}"))?
}

/// Asks the system to make Dadi the default browser. Resolves with a hint when the user has to finish it by hand (Windows).
#[tauri::command]
pub async fn default_browser_set() -> Result<Option<String>, String> {
    tokio::task::spawn_blocking(set_default).await.map_err(|e| format!("internal_error: {e}"))?
}

#[cfg(target_os = "macos")]
unsafe extern "C" {
    fn thaali_is_default_browser() -> i32;
    fn thaali_set_default_browser() -> i32;
}

#[cfg(target_os = "macos")]
fn is_default() -> Result<bool, String> {
    Ok(unsafe { thaali_is_default_browser() } == 1)
}

#[cfg(target_os = "macos")]
fn set_default() -> Result<Option<String>, String> {
    match unsafe { thaali_set_default_browser() } {
        0 => Ok(None),
        status => Err(format!("default_browser_failed: Launch Services refused (OSStatus {status})")),
    }
}

#[cfg(target_os = "linux")]
fn is_default() -> Result<bool, String> {
    let out = std::process::Command::new("xdg-settings").args(["get", "default-web-browser"]).output().map_err(|e| format!("default_browser_failed: xdg-settings: {e}"))?;
    Ok(String::from_utf8_lossy(&out.stdout).trim() == "dadi.desktop")
}

#[cfg(target_os = "linux")]
fn set_default() -> Result<Option<String>, String> {
    let status = std::process::Command::new("xdg-settings").args(["set", "default-web-browser", "dadi.desktop"]).status().map_err(|e| format!("default_browser_failed: xdg-settings: {e}"))?;
    if status.success() { Ok(None) } else { Err(format!("default_browser_failed: xdg-settings exited with {status}")) }
}

#[cfg(windows)]
fn is_default() -> Result<bool, String> {
    let out = std::process::Command::new("reg")
        .args(["query", r"HKCU\Software\Microsoft\Windows\Shell\Associations\UrlAssociations\https\UserChoice", "/v", "ProgId"])
        .output()
        .map_err(|e| format!("default_browser_failed: reg: {e}"))?;
    Ok(String::from_utf8_lossy(&out.stdout).contains("DadiHTML"))
}

#[cfg(windows)]
fn set_default() -> Result<Option<String>, String> {
    std::process::Command::new("cmd").args(["/C", "start", "", "ms-settings:defaultapps"]).spawn().map_err(|e| format!("default_browser_failed: {e}"))?;
    Ok(Some("Windows asks you to choose: pick Dadi under Web browser.".into()))
}
