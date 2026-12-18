//! The local browser engine. Rust owns every lit tab: a child webview of the main window, one
//! request context per workspace (its profile folder under the app's CEF root), positioned in the
//! page region React reports. React drives it through the `browser_*` commands and hears back on
//! the `browser-event` event. A tab is only a record until `browser_open` lights it.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::Instant;

use serde::{Deserialize, Serialize};
use tauri::webview::{DownloadEvent, NewWindowResponse, PageLoadEvent, PermissionKind, PermissionResponse, WebviewBuilder};
use tauri::{AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, Rect, State, Webview, WebviewUrl};

use crate::logutil;

/// Most lit tabs at once; past it the least recently shown tab that is not on screen is discarded.
const MAX_LIT: usize = 12;

#[derive(Clone, Copy, Deserialize, Serialize, Debug)]
pub struct PageRect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

struct Lit {
    workspace: String,
    last_shown: Instant,
}

#[derive(Default)]
pub struct BrowserState {
    lit: Mutex<HashMap<String, Lit>>,
    visible: Mutex<Option<String>>,
    rect: Mutex<Option<PageRect>>,
    /// (workspace, origin, permission name) -> allowed, kept in `permissions.json` beside the profiles. Absent means the page is refused and React is told.
    permissions: Mutex<HashMap<(String, String, String), bool>>,
    /// The address each lit tab is on, for the origin a permission request is about.
    urls: Mutex<HashMap<String, String>>,
    /// Logins captured on submit and not yet saved, by tab. Never logged, never sent to React.
    pub(crate) logins: Mutex<HashMap<String, crate::chaavi_fill::CapturedLogin>>,
}

/// What React hears. `tab` is the id React gave `browser_open`.
#[derive(Clone, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum BrowserEvent {
    State {
        tab: String,
        url: Option<String>,
        title: Option<String>,
        loading: Option<bool>,
        can_back: Option<bool>,
        can_forward: Option<bool>,
        favicon: Option<String>,
    },
    /// A page asked for a new window (window.open, target=_blank): React adopts it as a tab.
    Popup { opener: String, url: String },
    Download { tab: String, url: String, state: String, path: Option<String> },
    Permission { tab: String, workspace: String, origin: String, permission: String },
    /// A page submitted a login that Chaavi does not hold. Only the site and username are told; the password stays in this process until saved or dropped.
    LoginSubmitted { tab: String, host: String, username: String },
    /// Whether the page is making sound.
    Audio { tab: String, playing: bool },
    /// The tab's page was closed to save memory; its pointer stays and shows dim.
    Discarded { tab: String, reason: String },
}

pub(crate) fn label(tab: &str) -> String {
    let safe: String = tab.chars().map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' { c } else { '_' }).collect();
    format!("page-{safe}")
}

fn emit(app: &AppHandle, event: BrowserEvent) {
    // The runtime loads an internal data: placeholder before the real page; it is not a tab URL.
    if let BrowserEvent::State { url: Some(u), .. } = &event {
        if u.starts_with("data:") {
            return;
        }
    }
    if let Err(e) = app.emit("browser-event", event) {
        logutil::emit("error", format!("browser event: {e}"));
    }
}

fn permission_name(kind: &PermissionKind) -> String {
    format!("{kind:?}").to_lowercase()
}

fn bounds(rect: PageRect) -> Rect {
    Rect {
        position: LogicalPosition::new(rect.x, rect.y).into(),
        size: LogicalSize::new(rect.width, rect.height).into(),
    }
}

/// The lit tabs that run in `workspace`'s profile.
pub(crate) fn lit_tabs_of(app: &AppHandle, workspace: &str) -> Vec<String> {
    app.state::<BrowserState>().lit.lock().unwrap().iter().filter(|(_, l)| l.workspace == workspace).map(|(t, _)| t.clone()).collect()
}

fn page(app: &AppHandle, tab: &str) -> Result<Webview, String> {
    app.get_webview(&label(tab)).ok_or_else(|| format!("tab {tab} is not lit"))
}

/// Lights `tab`: creates its page in `workspace`'s profile at `url` and shows it in the page region.
#[tauri::command]
pub async fn browser_open(app: AppHandle, state: State<'_, BrowserState>, tab: String, workspace: String, url: String, rect: PageRect) -> Result<(), String> {
    let parsed = url.parse::<tauri::Url>().map_err(|e| format!("bad url {url}: {e}"))?;
    if !matches!(parsed.scheme(), "http" | "https" | "about") {
        return Err(format!("scheme {} is not allowed in a tab", parsed.scheme()));
    }
    if page(&app, &tab).is_ok() {
        return Err(format!("tab {tab} is already lit"));
    }
    let window = app.get_window("main").ok_or("main window is missing")?;
    // The first page of a workspace in this run brings its signed-in cookies and localStorage with it.
    crate::sync::pull_once(&app, &workspace).await;
    let restore = if lit_tabs_of(&app, &workspace).is_empty() { app.state::<crate::sync::SyncState>().take_restore(&workspace) } else { None };
    let first_url = parsed.clone();
    let parsed = if restore.as_ref().is_some_and(|p| !p.cookies.is_empty()) { "about:blank".parse::<tauri::Url>().map_err(|e| e.to_string())? } else { parsed };
    let (a_state, a_title, a_load, a_new, a_dl, a_perm) = (app.clone(), app.clone(), app.clone(), app.clone(), app.clone(), app.clone());
    let (t_nav, t_title, t_load, t_new, t_dl, t_perm) = (tab.clone(), tab.clone(), tab.clone(), tab.clone(), tab.clone(), tab.clone());
    let ws_perm = workspace.clone();
    let ws_load = workspace.clone();
    let mut builder = WebviewBuilder::new(label(&tab), WebviewUrl::External(parsed.clone()))
        .data_directory(PathBuf::from(format!("ws-{workspace}")))
        .bounds(bounds(rect))
        .on_navigation(move |u| {
            emit(&a_state, BrowserEvent::State { tab: t_nav.clone(), url: Some(u.to_string()), title: None, loading: None, can_back: None, can_forward: None, favicon: None });
            true
        })
        .on_document_title_changed(move |_, title| {
            emit(&a_title, BrowserEvent::State { tab: t_title.clone(), url: None, title: Some(title), loading: None, can_back: None, can_forward: None, favicon: None });
        })
        .on_page_load(move |wv, payload| {
            let loading = payload.event() == PageLoadEvent::Started;
            a_load.state::<BrowserState>().urls.lock().unwrap().insert(t_load.clone(), payload.url().to_string());
            if !loading {
                a_load.state::<crate::sync::SyncState>().dirty.lock().unwrap().insert(ws_load.clone());
            }
            emit(&a_load, BrowserEvent::State { tab: t_load.clone(), url: Some(payload.url().to_string()), title: None, loading: Some(loading), can_back: None, can_forward: None, favicon: None });
            if !loading {
                // Blocking getters must stay off CEF's UI thread.
                let (app, tab) = (a_load.clone(), t_load.clone());
                std::thread::spawn(move || {
                    let (back, fwd) = (wv.can_go_back().ok(), wv.can_go_forward().ok());
                    emit(&app, BrowserEvent::State { tab: tab.clone(), url: None, title: None, loading: None, can_back: back, can_forward: fwd, favicon: None });
                    let js = "(()=>{const l=document.querySelector('link[rel~=\"icon\"]');return new URL(l?l.getAttribute('href'):'/favicon.ico',location.href).href})()";
                    let (app2, tab2) = (app.clone(), tab.clone());
                    let _ = wv.eval_with_callback(js, move |v| {
                        let icon: String = serde_json::from_str(&v).unwrap_or_default();
                        if !icon.is_empty() {
                            let (handle, id, url) = (app2.clone(), tab2.clone(), icon.clone());
                            tauri::async_runtime::spawn(async move { crate::sync::upload_favicon(&handle, &id, &url).await });
                            emit(&app2, BrowserEvent::State { tab: tab2.clone(), url: None, title: None, loading: None, can_back: None, can_forward: None, favicon: Some(icon) });
                        }
                    });
                });
            }
        })
        .on_new_window(move |url, _| {
            emit(&a_new, BrowserEvent::Popup { opener: t_new.clone(), url: url.to_string() });
            NewWindowResponse::Deny
        })
        .on_download(move |_, event| {
            match event {
                DownloadEvent::Requested { url, destination } => {
                    let dir = a_dl.path().download_dir().unwrap_or_else(|_| std::env::temp_dir());
                    let name = destination.file_name().map(|n| n.to_os_string()).unwrap_or_else(|| "download".into());
                    *destination = dir.join(name);
                    emit(&a_dl, BrowserEvent::Download { tab: t_dl.clone(), url: url.to_string(), state: "started".into(), path: Some(destination.display().to_string()) });
                }
                DownloadEvent::Finished { url, path, success } => {
                    emit(&a_dl, BrowserEvent::Download { tab: t_dl.clone(), url: url.to_string(), state: if success { "done" } else { "failed" }.into(), path: path.map(|p| p.display().to_string()) });
                }
                _ => {}
            }
            true
        })
        .on_permission_request(move |_, kind| {
            let name = permission_name(&kind);
            let origin = a_perm.state::<BrowserState>().urls.lock().unwrap().get(&t_perm).and_then(|u| u.parse::<tauri::Url>().ok()).map(|u| u.origin().ascii_serialization()).unwrap_or_default();
            let allowed = a_perm.state::<BrowserState>().permissions.lock().unwrap().get(&(ws_perm.clone(), origin.clone(), name.clone())).copied();
            match allowed {
                Some(true) => PermissionResponse::Allow,
                Some(false) => PermissionResponse::Deny,
                None => {
                    emit(&a_perm, BrowserEvent::Permission { tab: t_perm.clone(), workspace: ws_perm.clone(), origin, permission: name });
                    PermissionResponse::Deny
                }
            }
        });
    // BINDING: the page reaches this process through a DevTools binding, not the console, which CEF writes to its log.
    let binding = format!("__dadi{}", &uuid_like());
    builder = builder.initialization_script(include_str!("login_capture.js").replace("__BINDING__", &serde_json::to_string(&binding).map_err(|e| e.to_string())?));
    if let Some(script) = restore.as_ref().and_then(crate::sync::restore_script) {
        builder = builder.initialization_script(script);
    }
    let created = window.add_child(builder).map_err(|e| format!("open tab {tab}: {e}"))?;
    crate::chaavi_fill::watch_logins(&app, &created, &tab, &binding).await;
    if let Some(restore) = restore.as_ref().filter(|p| !p.cookies.is_empty()) {
        // Cookies go in while the page is still blank, so the first real request already carries them.
        if let Err(e) = crate::sync::restore_cookies(&created, restore, first_url.as_str()).await {
            logutil::emit("warn", format!("restore cookies in workspace {workspace}: {e}"));
            created.navigate(first_url.clone()).map_err(|e| format!("open tab {tab}: {e}"))?;
        }
    }
    state.lit.lock().unwrap().insert(tab.clone(), Lit { workspace, last_shown: Instant::now() });
    *state.rect.lock().unwrap() = Some(rect);
    show_only(&app, &state, &tab)?;
    govern(&app, &state);
    Ok(())
}

/// Shows `tab` in the page region and hides every other lit page.
fn show_only(app: &AppHandle, state: &BrowserState, tab: &str) -> Result<(), String> {
    let rect = *state.rect.lock().unwrap();
    let lit: Vec<String> = state.lit.lock().unwrap().keys().cloned().collect();
    for other in lit {
        if let Some(wv) = app.get_webview(&label(&other)) {
            if other == tab {
                if let Some(rect) = rect {
                    wv.set_bounds(bounds(rect)).map_err(|e| e.to_string())?;
                }
                wv.show().map_err(|e| e.to_string())?;
                wv.set_focus().map_err(|e| e.to_string())?;
            } else {
                wv.hide().map_err(|e| e.to_string())?;
            }
        }
    }
    if let Some(l) = state.lit.lock().unwrap().get_mut(tab) {
        l.last_shown = Instant::now();
    }
    *state.visible.lock().unwrap() = Some(tab.to_string());
    Ok(())
}

#[tauri::command]
pub async fn browser_show(app: AppHandle, state: State<'_, BrowserState>, tab: String) -> Result<(), String> {
    page(&app, &tab)?;
    // Leaving a workspace pushes what changed in it, without holding the switch up.
    let (from, to) = {
        let lit = state.lit.lock().unwrap();
        let from = state.visible.lock().unwrap().as_ref().and_then(|t| lit.get(t).map(|l| l.workspace.clone()));
        (from, lit.get(&tab).map(|l| l.workspace.clone()))
    };
    if let Some(from) = from.filter(|f| Some(f) != to.as_ref()) {
        let handle = app.clone();
        tauri::async_runtime::spawn(async move { crate::sync::flush_workspace(&handle, &from, std::time::Duration::from_secs(10)).await });
    }
    show_only(&app, &state, &tab)
}

/// Hides every page, for views that are not a page (the new-tab screen, settings).
#[tauri::command]
pub async fn browser_hide_all(app: AppHandle, state: State<'_, BrowserState>) -> Result<(), String> {
    for tab in state.lit.lock().unwrap().keys() {
        if let Some(wv) = app.get_webview(&label(tab)) {
            wv.hide().map_err(|e| e.to_string())?;
        }
    }
    *state.visible.lock().unwrap() = None;
    Ok(())
}

/// React reports the page region whenever it resizes or moves (sidebars, window resize).
#[tauri::command]
pub async fn browser_set_rect(app: AppHandle, state: State<'_, BrowserState>, rect: PageRect) -> Result<(), String> {
    *state.rect.lock().unwrap() = Some(rect);
    let visible = state.visible.lock().unwrap().clone();
    if let Some(tab) = visible {
        if let Some(wv) = app.get_webview(&label(&tab)) {
            wv.set_bounds(bounds(rect)).map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "snake_case")]
pub enum Control {
    Navigate { url: String },
    Reload,
    Back,
    Forward,
    Zoom { scale: f64 },
    Find { query: String, backwards: bool },
    ClearFind,
    Print,
    Devtools { open: bool },
}

#[tauri::command]
pub async fn browser_control(app: AppHandle, tab: String, control: Control) -> Result<(), String> {
    let wv = page(&app, &tab)?;
    let r = match control {
        Control::Navigate { url } => {
            let url = url.parse::<tauri::Url>().map_err(|e| format!("bad url: {e}"))?;
            if !matches!(url.scheme(), "http" | "https" | "about") {
                return Err(format!("scheme {} is not allowed in a tab", url.scheme()));
            }
            wv.navigate(url)
        }
        Control::Reload => wv.reload(),
        Control::Back => wv.go_back(),
        Control::Forward => wv.go_forward(),
        Control::Zoom { scale } => wv.set_zoom(scale.clamp(0.25, 5.0)),
        Control::Find { query, backwards } => {
            let q = serde_json::to_string(&query).map_err(|e| e.to_string())?;
            wv.eval(format!("window.find({q}, false, {backwards}, true)"))
        }
        Control::ClearFind => wv.eval("getSelection().removeAllRanges()"),
        Control::Print => wv.print(),
        Control::Devtools { open } => {
            if open { wv.open_devtools() } else { wv.close_devtools() }
            Ok(())
        }
    };
    r.map_err(|e| e.to_string())
}

/// Closes the tab's page. The pointer is React's to keep or drop.
#[tauri::command]
pub async fn browser_close(app: AppHandle, state: State<'_, BrowserState>, tab: String) -> Result<(), String> {
    // The last page of a workspace takes its sign-ins with it to Nas before it goes.
    let workspace = state.lit.lock().unwrap().get(&tab).map(|l| l.workspace.clone());
    if let Some(ws) = workspace.filter(|ws| lit_tabs_of(&app, ws).len() == 1) {
        crate::sync::flush_workspace(&app, &ws, std::time::Duration::from_secs(5)).await;
    }
    state.lit.lock().unwrap().remove(&tab);
    let mut visible = state.visible.lock().unwrap();
    if visible.as_deref() == Some(tab.as_str()) {
        *visible = None;
    }
    drop(visible);
    match app.get_webview(&label(&tab)) {
        Some(wv) => wv.close().map_err(|e| e.to_string()),
        None => Ok(()),
    }
}

fn discard(app: &AppHandle, state: &BrowserState, tab: &str, reason: &str) {
    state.lit.lock().unwrap().remove(tab);
    if let Some(wv) = app.get_webview(&label(tab)) {
        if let Err(e) = wv.close() {
            logutil::emit("error", format!("discard {tab}: {e}"));
        }
    }
    logutil::emit("info", format!("browser tab {tab} discarded: {reason}"));
    emit(app, BrowserEvent::Discarded { tab: tab.to_string(), reason: reason.to_string() });
}

/// Past MAX_LIT lit tabs, discards the least recently shown one that is not on screen. Never silent:
/// React is told and shows the pointer dim.
fn govern(app: &AppHandle, state: &BrowserState) {
    let victim = {
        let lit = state.lit.lock().unwrap();
        if lit.len() <= MAX_LIT {
            return;
        }
        let visible = state.visible.lock().unwrap().clone();
        lit.iter().filter(|(t, _)| visible.as_deref() != Some(t.as_str())).min_by_key(|(_, l)| l.last_shown).map(|(t, _)| t.clone())
    };
    if let Some(tab) = victim {
        discard(app, state, &tab, "too many lit tabs");
    }
}

#[tauri::command]
pub async fn browser_discard(app: AppHandle, state: State<'_, BrowserState>, tab: String) -> Result<(), String> {
    page(&app, &tab)?;
    discard(&app, &state, &tab, "memory");
    Ok(())
}

/// One saved answer, as the settings list shows it.
#[derive(Serialize)]
pub struct SavedPermission {
    workspace: String,
    origin: String,
    permission: String,
    allowed: bool,
}

fn permissions_file(app: &AppHandle) -> Option<std::path::PathBuf> {
    dirs::data_dir().map(|d| d.join("com.dadi.thaali").join("cef").join("permissions.json")).filter(|_| app.config().identifier.len() > 0)
}

/// Loads the saved answers at start. An unreadable file is logged and treated as empty: pages are then asked again, never silently allowed.
pub fn load_permissions(app: &AppHandle) {
    let Some(path) = permissions_file(app) else { return };
    let Ok(text) = std::fs::read_to_string(&path) else { return };
    match serde_json::from_str::<Vec<(String, String, String, bool)>>(&text) {
        Ok(rows) => {
            let state = app.state::<BrowserState>();
            let mut map = state.permissions.lock().unwrap();
            for (w, o, p, a) in rows {
                map.insert((w, o, p), a);
            }
        }
        Err(e) => logutil::emit("error", format!("permissions.json is unreadable, starting empty: {e}")),
    }
}

fn save_permissions(app: &AppHandle, state: &BrowserState) -> Result<(), String> {
    let Some(path) = permissions_file(app) else { return Err("no data directory".into()) };
    let rows: Vec<(String, String, String, bool)> = state.permissions.lock().unwrap().iter().map(|((w, o, p), a)| (w.clone(), o.clone(), p.clone(), *a)).collect();
    let text = serde_json::to_string(&rows).map_err(|e| e.to_string())?;
    let tmp = path.with_extension("json.tmp");
    std::fs::write(&tmp, text).and_then(|_| std::fs::rename(&tmp, &path)).map_err(|e| format!("save permissions: {e}"))
}

/// Records the answer to a permission prompt for an origin in a workspace, or forgets it when `allowed` is absent. It applies to the next request.
#[tauri::command]
pub fn browser_set_permission(app: AppHandle, state: State<BrowserState>, workspace: String, origin: String, permission: String, allowed: Option<bool>) -> Result<(), String> {
    {
        let mut map = state.permissions.lock().unwrap();
        match allowed {
            Some(a) => map.insert((workspace, origin, permission), a),
            None => map.remove(&(workspace, origin, permission)),
        };
    }
    save_permissions(&app, &state)
}

/// Every saved answer, for the settings list.
#[tauri::command]
pub fn browser_permissions(state: State<BrowserState>) -> Vec<SavedPermission> {
    let mut rows: Vec<SavedPermission> = state.permissions.lock().unwrap().iter().map(|((w, o, p), a)| SavedPermission { workspace: w.clone(), origin: o.clone(), permission: p.clone(), allowed: *a }).collect();
    rows.sort_by(|a, b| (&a.origin, &a.permission).cmp(&(&b.origin, &b.permission)));
    rows
}

/// Runs a script in a lit tab's page, for Chaavi fill and sync restore. The result comes back as JSON.
#[tauri::command]
pub async fn browser_eval(app: AppHandle, tab: String, script: String) -> Result<String, String> {
    let wv = page(&app, &tab)?;
    let (tx, rx) = tokio::sync::oneshot::channel();
    let tx = Mutex::new(Some(tx));
    wv.eval_with_callback(script, move |v| {
        if let Some(tx) = tx.lock().unwrap().take() {
            let _ = tx.send(v);
        }
    })
    .map_err(|e| e.to_string())?;
    tokio::time::timeout(std::time::Duration::from_secs(10), rx)
        .await
        .map_err(|_| "page did not answer".to_string())?
        .map_err(|_| "page closed".to_string())
}

/// A short unguessable suffix for a per-page binding name.
fn uuid_like() -> String {
    use aes_gcm::aead::{rand_core::RngCore, OsRng};
    let mut bytes = [0u8; 8];
    OsRng.fill_bytes(&mut bytes);
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// Tells React a page submitted a login worth offering to save.
pub(crate) fn emit_login(app: &AppHandle, tab: &str, host: String, username: String) {
    emit(app, BrowserEvent::LoginSubmitted { tab: tab.to_string(), host, username });
}

/// Tells React whether a page is making sound.
pub(crate) fn emit_audio(app: &AppHandle, tab: &str, playing: bool) {
    emit(app, BrowserEvent::Audio { tab: tab.to_string(), playing });
}

/// Mutes or unmutes everything a lit tab plays, at the browser rather than in the page.
#[tauri::command]
pub async fn browser_set_muted(app: AppHandle, tab: String, muted: bool) -> Result<(), String> {
    use tauri_runtime_cef::WebviewCefExt;
    let wv = page(&app, &tab)?;
    wv.with_cef_webview(move |w| {
        use tauri_runtime_cef::cef::{ImplBrowser, ImplBrowserHost};
        if let Some(host) = w.browser().host() {
            host.set_audio_muted(i32::from(muted));
        }
    })
    .map_err(|e| e.to_string())
}

/// The page as it looks now, as a JPEG data URL, for the moment a menu or dialog is drawn over it. The native page cannot sit under DOM, so this picture holds its place and the page itself keeps running underneath.
#[tauri::command]
pub async fn browser_snapshot(app: AppHandle, tab: String) -> Result<String, String> {
    let wv = page(&app, &tab)?;
    let raw = crate::sync::cdp(&wv, "Page.captureScreenshot", serde_json::json!({"format": "jpeg", "quality": 80})).await?;
    let v: serde_json::Value = serde_json::from_slice(&raw).map_err(|_| "snapshot_failed: unreadable answer".to_string())?;
    let data = v["data"].as_str().ok_or("snapshot_failed: the page returned no picture")?;
    Ok(format!("data:image/jpeg;base64,{data}"))
}

/// Development builds only: sends one DevTools call to a lit page and returns its raw result, for checking the engine from a script.
#[cfg(debug_assertions)]
#[tauri::command]
pub async fn browser_debug_cdp(app: AppHandle, tab: String, method: String, params: serde_json::Value) -> Result<String, String> {
    let wv = page(&app, &tab)?;
    let raw = crate::sync::cdp(&wv, &method, params).await?;
    Ok(String::from_utf8_lossy(&raw).to_string())
}
