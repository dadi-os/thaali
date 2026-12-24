//! Making Dadi the computer's default browser, and receiving the links other apps hand it.
//!
//! macOS registers http/https and HTML documents in Info.plist and asks Launch Services to make
//! Dadi the handler (the system confirms). Linux asks `xdg-settings`. Windows does not let an app
//! set itself as default: the command opens Settings on the default-apps page.

use std::sync::Mutex;
use std::time::{Duration, Instant};

use tauri::{AppHandle, Emitter, Manager, State};

use crate::logutil;

/// The same link handed over again this soon is the same click (the system and a second launch can both report it).
const LINK_REPEAT: Duration = Duration::from_secs(1);

/// Web links from other apps, kept until the page takes them: a link that arrives during a cold start, while the window is hidden or while the page reloads waits here.
#[derive(Default)]
pub struct PendingLinks(Mutex<LinkQueue>);

#[derive(Default)]
struct LinkQueue {
    waiting: Vec<String>,
    recent: Vec<(String, Instant)>,
}

impl LinkQueue {
    /// Queues the http and https links among `candidates` (anything else, another scheme or a launch argument, is not a page to open), skipping one already
    /// handed over within [`LINK_REPEAT`]. Returns how many were queued.
    fn admit(&mut self, candidates: Vec<String>, now: Instant) -> usize {
        self.recent.retain(|(_, at)| now.duration_since(*at) < LINK_REPEAT);
        let mut queued = 0;
        for link in candidates {
            let web = tauri::Url::parse(&link).is_ok_and(|u| matches!(u.scheme(), "http" | "https"));
            if !web || self.recent.iter().any(|(seen, _)| *seen == link) {
                continue;
            }
            self.recent.push((link.clone(), now));
            self.waiting.push(link);
            queued += 1;
        }
        queued
    }

    /// The waiting links, oldest first; each is handed out once.
    fn take(&mut self) -> Vec<String> {
        std::mem::take(&mut self.waiting)
    }
}

/// Hands links to React: now when it is listening, and always kept until it asks (`browser_take_links`). `candidates` may be a launch's whole
/// argument list; only web links in it count.
pub fn deliver(app: &AppHandle, candidates: Vec<String>) {
    let queued = app.state::<PendingLinks>().0.lock().unwrap_or_else(|e| e.into_inner()).admit(candidates, Instant::now());
    if queued == 0 {
        return;
    }
    logutil::emit_with("info", &format!("links opened from another app: {queued}"), Some("links_opened"));
    if let Err(e) = app.emit("open-links", ()) {
        logutil::emit("error", format!("open-links event: {e}"));
    }
}

/// The links waiting for the page, emptied by the call.
#[tauri::command]
pub fn browser_take_links(pending: State<PendingLinks>) -> Vec<String> {
    pending.0.lock().unwrap_or_else(|e| e.into_inner()).take()
}

/// Makes Dadi the active app with `window` in front and key, which also moves to the Space the window is on. Showing and focusing a window does
/// neither while another app is active.
#[cfg(target_os = "macos")]
pub fn bring_forward(window: &tauri::WebviewWindow) {
    // Without the handle the app's own main window is found on the other side.
    let handle = window.ns_window().unwrap_or(std::ptr::null_mut());
    unsafe { thaali_bring_forward(handle) };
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
    fn thaali_bring_forward(window: *mut std::ffi::c_void);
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

#[cfg(test)]
mod tests {
    use super::*;

    fn links(list: &[&str]) -> Vec<String> {
        list.iter().map(ToString::to_string).collect()
    }

    #[test]
    fn links_wait_until_taken_and_are_handed_out_once() {
        let mut queue = LinkQueue::default();
        let t0 = Instant::now();
        // A cold start: nobody is listening yet.
        assert_eq!(queue.admit(links(&["https://a.example/job/1"]), t0), 1);
        assert_eq!(queue.admit(links(&["http://b.example/"]), t0 + Duration::from_millis(10)), 1);
        assert_eq!(queue.take(), links(&["https://a.example/job/1", "http://b.example/"]));
        assert!(queue.take().is_empty(), "a reloaded page asking again gets nothing twice");
    }

    #[test]
    fn the_same_link_twice_within_a_second_is_one_link() {
        let mut queue = LinkQueue::default();
        let t0 = Instant::now();
        assert_eq!(queue.admit(links(&["https://a.example/", "https://a.example/"]), t0), 1);
        assert_eq!(queue.admit(links(&["https://a.example/"]), t0 + Duration::from_millis(900)), 0);
        assert_eq!(queue.take(), links(&["https://a.example/"]));
        // Already taken, and still the same click.
        assert_eq!(queue.admit(links(&["https://a.example/"]), t0 + Duration::from_millis(950)), 0);
        assert_eq!(queue.admit(links(&["https://a.example/"]), t0 + Duration::from_secs(3)), 1, "clicked again later, it opens again");
        assert_eq!(queue.admit(links(&["https://a.example/other"]), t0 + Duration::from_secs(3)), 1, "another address is another link");
    }

    #[test]
    fn only_web_links_are_queued() {
        let mut queue = LinkQueue::default();
        let args = links(&["C:\\Program Files\\Dadi\\thaali.exe", "/usr/bin/thaali", "--flag", "vscode://file/x", "claude://chat", "mailto:a@b.example", "file:///tmp/x.html", "javascript:alert(1)", "HTTPS://Upper.example/x"]);
        assert_eq!(queue.admit(args, Instant::now()), 1);
        assert_eq!(queue.take(), links(&["HTTPS://Upper.example/x"]));
    }
}
