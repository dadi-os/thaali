//! Sign-in sync for a workspace: its cookie jar and localStorage, encrypted on this device and kept
//! as one blob per workspace on Nas (`PUT /web/workspaces/{id}/sync`, see browser-spec nas-sync-api.md).
//!
//! Everything happens in this process: the cookies are read from the profile, sealed with AES-256-GCM
//! under a key derived from a Chaavi login (`dadi-browser-sync`, its generated password is the key
//! material) and sent to Nas; React only asks for a push or a pull and hears counts back. Merge is
//! last write wins per cookie (domain, path, name) and per origin key: what the other device holds
//! and this one lacks is kept, what both hold takes this device's value on a push and the blob's on a
//! pull. A cookie deleted on one device is not deleted on the others (no tombstones yet).

use std::collections::{BTreeMap, HashMap};
use std::sync::Mutex;
use std::time::Duration;

use aes_gcm::aead::{Aead, AeadCore, KeyInit, OsRng, Payload as AeadPayload};
use aes_gcm::{Aes256Gcm, Key, Nonce};
use base64::Engine as _;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use tauri::webview::Cookie;
use tauri::{AppHandle, Manager};

use crate::logutil;
use crate::net::MeshState;

const KEY_ITEM: &str = "dadi-browser-sync";
/// localStorage of one origin above this is skipped and logged.
const ORIGIN_CAP: usize = 1_000_000;

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct SavedCookie {
    pub name: String,
    pub value: String,
    pub domain: String,
    pub path: String,
    pub secure: bool,
    pub http_only: bool,
    pub same_site: Option<String>,
    /// Unix seconds; absent for a session cookie.
    pub expires: Option<i64>,
}

#[derive(Serialize, Deserialize, Default, Clone, Debug)]
pub struct Payload {
    pub v: u32,
    pub cookies: Vec<SavedCookie>,
    pub local_storage: BTreeMap<String, BTreeMap<String, String>>,
}

#[derive(Default)]
pub struct SyncState {
    /// What the next open of a workspace restores: the pulled blob, kept until a page of that workspace is lit.
    restore: Mutex<HashMap<String, Payload>>,
    /// The blob version this device last saw, per workspace, for `If-Match`.
    versions: Mutex<HashMap<String, u64>>,
    pulled: Mutex<std::collections::HashSet<String>>,
    pub favicons: Mutex<HashMap<String, String>>,
    pub dirty: Mutex<std::collections::HashSet<String>>,
}

impl SyncState {
    pub fn take_restore(&self, workspace: &str) -> Option<Payload> {
        self.restore.lock().unwrap().remove(workspace)
    }
}

/// Merges two payloads: every entry of `base` survives unless `over` holds the same key.
pub fn merge(base: Payload, over: Payload) -> Payload {
    let mut cookies: BTreeMap<(String, String, String), SavedCookie> = BTreeMap::new();
    for c in base.cookies.into_iter().chain(over.cookies) {
        cookies.insert((c.domain.clone(), c.path.clone(), c.name.clone()), c);
    }
    let mut local_storage = base.local_storage;
    for (origin, items) in over.local_storage {
        local_storage.entry(origin).or_default().extend(items);
    }
    Payload { v: 1, cookies: cookies.into_values().collect(), local_storage }
}

fn from_cookie(c: &Cookie<'_>) -> Option<SavedCookie> {
    Some(SavedCookie {
        name: c.name().to_string(),
        value: c.value().to_string(),
        domain: c.domain()?.to_string(),
        path: c.path().unwrap_or("/").to_string(),
        secure: c.secure().unwrap_or(false),
        http_only: c.http_only().unwrap_or(false),
        same_site: c.same_site().map(|s| s.to_string()),
        expires: c.expires_datetime().map(|t| t.unix_timestamp()),
    })
}

/// What the profile of `workspace` holds right now, read through one of its lit pages.
async fn collect(app: &AppHandle, workspace: &str) -> Result<Payload, String> {
    let tabs = crate::browser::lit_tabs_of(app, workspace);
    let Some(first) = tabs.first() else {
        return Err("no_lit_page: a workspace is exported through one of its running pages".into());
    };
    let wv = app.get_webview(&crate::browser::label(first)).ok_or("tab is not lit")?;
    let cookies: Vec<SavedCookie> = {
        let wv = wv.clone();
        tokio::task::spawn_blocking(move || wv.cookies()).await.map_err(|e| e.to_string())?.map_err(|e| format!("cookies: {e}"))?.iter().filter_map(from_cookie).collect()
    };
    let mut local_storage: BTreeMap<String, BTreeMap<String, String>> = BTreeMap::new();
    for tab in tabs {
        let url = match crate::browser::browser_eval(app.clone(), tab.clone(), "location.origin".into()).await {
            Ok(v) => serde_json::from_str::<String>(&v).unwrap_or_default(),
            Err(_) => continue,
        };
        if !url.starts_with("http") {
            continue;
        }
        let dump = crate::browser::browser_eval(app.clone(), tab, "JSON.stringify(Object.fromEntries(Object.entries(localStorage)))".into()).await?;
        let inner: String = serde_json::from_str(&dump).unwrap_or_default();
        let map: BTreeMap<String, String> = serde_json::from_str(&inner).unwrap_or_default();
        let size: usize = map.iter().map(|(k, v)| k.len() + v.len()).sum();
        if size > ORIGIN_CAP {
            logutil::emit_with("warn", &format!("sync: localStorage of {url} is {size} bytes, over the cap, skipped"), Some("sync_origin_too_large"));
        } else if !map.is_empty() {
            local_storage.insert(url, map);
        }
    }
    Ok(Payload { v: 1, cookies, local_storage })
}

fn seal(key: &[u8; 32], aad: &str, plain: &[u8]) -> Result<Vec<u8>, String> {
    let cipher = Aes256Gcm::new(Key::<Aes256Gcm>::from_slice(key));
    let nonce = Aes256Gcm::generate_nonce(&mut OsRng);
    let ct = cipher.encrypt(&nonce, AeadPayload { msg: plain, aad: aad.as_bytes() }).map_err(|_| "sync_crypto: encryption failed".to_string())?;
    let mut out = nonce.to_vec();
    out.extend(ct);
    Ok(out)
}

fn open(key: &[u8; 32], aad: &str, raw: &[u8]) -> Result<Vec<u8>, String> {
    if raw.len() < 13 {
        return Err("sync_crypto: the blob is too short".into());
    }
    let cipher = Aes256Gcm::new(Key::<Aes256Gcm>::from_slice(key));
    cipher.decrypt(Nonce::from_slice(&raw[..12]), AeadPayload { msg: &raw[12..], aad: aad.as_bytes() }).map_err(|_| "sync_crypto: the blob does not decrypt with this device's Chaavi key".to_string())
}

fn base(app: &AppHandle, host: &str, env: &str) -> Result<String, String> {
    if cfg!(debug_assertions) {
        if let Ok(b) = std::env::var(env) {
            return Ok(b);
        }
    }
    let port = app.state::<MeshState>().port.lock().map_err(|e| e.to_string())?.ok_or("mesh_offline: the mesh is not connected")?;
    Ok(format!("http://127.0.0.1:{port}/@{host}"))
}

fn client() -> Result<reqwest::Client, String> {
    let _ = rustls::crypto::ring::default_provider().install_default();
    reqwest::Client::builder().timeout(Duration::from_secs(10)).build().map_err(|e| e.to_string())
}

/// The sync key: derived from the generated password of the Chaavi login `dadi-browser-sync`, which is
/// created on first use. The device holds it only for the length of one push or pull.
async fn key(app: &AppHandle) -> Result<[u8; 32], String> {
    let chaavi = base(app, "chaavi.dadi", "THAALI_CHAAVI_BASE")?;
    let http = client()?;
    let actor = ("X-Dadi-Actor", "thaali");
    let found: Value = http.get(format!("{chaavi}/v1/items?q={KEY_ITEM}&type=login")).header(actor.0, actor.1).send().await.map_err(|e| format!("chaavi_unreachable: {e}"))?.json().await.map_err(|_| "chaavi_error: unreadable item list".to_string())?;
    let id = found["items"].as_array().and_then(|a| a.iter().find(|i| i["name"] == KEY_ITEM)).and_then(|i| i["id"].as_str().map(str::to_string));
    let id = match id {
        Some(id) => id,
        None => {
            let made: Value = http.post(format!("{chaavi}/v1/items")).header(actor.0, actor.1).json(&json!({"type":"login","name":KEY_ITEM,"login":{"username":"browser-sync"}})).send().await.map_err(|e| format!("chaavi_unreachable: {e}"))?.json().await.map_err(|_| "chaavi_error: unreadable create answer".to_string())?;
            made["id"].as_str().ok_or("chaavi_error: the created item has no id")?.to_string()
        }
    };
    let revealed: Value = http.post(format!("{chaavi}/v1/items/{id}/reveal")).header(actor.0, actor.1).json(&json!({"field":"password"})).send().await.map_err(|e| format!("chaavi_unreachable: {e}"))?.json().await.map_err(|_| "chaavi_error: unreadable reveal".to_string())?;
    let secret = revealed["value"].as_str().ok_or("chaavi_error: the key item has no password")?;
    Ok(Sha256::digest(format!("dadi-browser-sync/v1\0{secret}").as_bytes()).into())
}

#[derive(Serialize)]
pub struct SyncReport {
    pub cookies: usize,
    pub origins: usize,
    pub version: u64,
}

fn report(p: &Payload, version: u64) -> SyncReport {
    SyncReport { cookies: p.cookies.len(), origins: p.local_storage.len(), version }
}

fn etag_version(headers: &reqwest::header::HeaderMap) -> Option<u64> {
    headers.get(reqwest::header::ETAG)?.to_str().ok()?.trim_matches('"').parse().ok()
}

async fn fetch(app: &AppHandle, workspace: &str, key: &[u8; 32]) -> Result<Option<(Payload, u64)>, String> {
    let nas = base(app, "nas.dadi", "THAALI_NAS_BASE")?;
    let response = client()?.get(format!("{nas}/web/workspaces/{workspace}/sync")).send().await.map_err(|e| format!("nas_unreachable: {e}"))?;
    if response.status() == reqwest::StatusCode::NOT_FOUND {
        return Ok(None);
    }
    if !response.status().is_success() {
        return Err(format!("sync_failed: Nas answered {}", response.status()));
    }
    let version = etag_version(response.headers()).ok_or("sync_failed: Nas sent no version")?;
    let sealed = response.bytes().await.map_err(|_| "sync_failed: unreadable blob".to_string())?;
    let plain = open(key, workspace, &sealed)?;
    Ok(Some((serde_json::from_slice(&plain).map_err(|_| "sync_failed: the blob holds no sign-ins".to_string())?, version)))
}

/// Reads the workspace's blob and keeps it for the next open (and for lit pages, below).
pub async fn pull(app: &AppHandle, workspace: &str) -> Result<SyncReport, String> {
    let k = key(app).await?;
    let state = app.state::<SyncState>();
    let Some((payload, version)) = fetch(app, workspace, &k).await? else {
        return Ok(SyncReport { cookies: 0, origins: 0, version: 0 });
    };
    state.versions.lock().unwrap().insert(workspace.to_string(), version);
    let r = report(&payload, version);
    state.restore.lock().unwrap().insert(workspace.to_string(), payload);
    state.pulled.lock().unwrap().insert(workspace.to_string());
    Ok(r)
}

/// The first open of a workspace in this run pulls its blob. A failure is logged with its code and the page opens anyway: sign-ins are a convenience, not a precondition.
pub async fn pull_once(app: &AppHandle, workspace: &str) {
    if !app.state::<SyncState>().pulled.lock().unwrap().insert(workspace.to_string()) {
        return;
    }
    if let Err(e) = pull(app, workspace).await {
        logutil::emit_with("warn", &format!("sync pull for workspace {workspace}: {e}"), Some(e.split(':').next().unwrap_or("sync_failed")));
    }
}

/// Seals this device's sign-ins, merged over what Nas holds, and stores them.
pub async fn push(app: &AppHandle, workspace: &str) -> Result<SyncReport, String> {
    let local = collect(app, workspace).await?;
    let k = key(app).await?;
    let state = app.state::<SyncState>();
    let nas = base(app, "nas.dadi", "THAALI_NAS_BASE")?;
    for attempt in 0..2 {
        let remote = fetch(app, workspace, &k).await?;
        let (merged, version) = match remote {
            Some((r, v)) => (merge(r, local.clone()), Some(v)),
            None => (local.clone(), None),
        };
        let body = seal(&k, workspace, &serde_json::to_vec(&merged).map_err(|e| e.to_string())?)?;
        let mut req = client()?.put(format!("{nas}/web/workspaces/{workspace}/sync")).header("Content-Type", "application/octet-stream").header("X-Dadi-Device", "thaali").body(body);
        req = match version {
            Some(v) => req.header("If-Match", v.to_string()),
            None => req.header("If-None-Match", "*"),
        };
        let response = req.send().await.map_err(|e| format!("nas_unreachable: {e}"))?;
        if response.status() == reqwest::StatusCode::PRECONDITION_FAILED && attempt == 0 {
            continue;
        }
        if !response.status().is_success() {
            return Err(format!("sync_failed: Nas answered {}", response.status()));
        }
        let new_version = etag_version(response.headers()).unwrap_or(0);
        state.versions.lock().unwrap().insert(workspace.to_string(), new_version);
        state.dirty.lock().unwrap().remove(workspace);
        return Ok(report(&merged, new_version));
    }
    Err("sync_conflict: the blob changed twice while pushing".into())
}

/// One DevTools call on `wv`, answered with its raw result. The browser is created asynchronously, so
/// the first send is retried for up to two seconds.
pub(crate) async fn cdp(wv: &tauri::Webview, method: &str, params: Value) -> Result<Vec<u8>, String> {
    use tauri_runtime_cef::{allocate_devtools_message_id, DevToolsProtocol, WebviewCefExt};
    let id = allocate_devtools_message_id().map_err(|e| format!("cdp: {e}"))?;
    let (tx, rx) = tokio::sync::oneshot::channel::<(bool, Vec<u8>)>();
    let tx = Mutex::new(Some(tx));
    wv.on_dev_tools_protocol(move |p| {
        if let DevToolsProtocol::MethodResult { message_id, success, result } = p {
            if message_id == id {
                if let Some(tx) = tx.lock().unwrap().take() {
                    let _ = tx.send((success, result));
                }
            }
        }
    })
    .map_err(|e| format!("cdp: {e}"))?;
    let message = json!({"id": id, "method": method, "params": params}).to_string();
    let mut sent = false;
    for _ in 0..20 {
        if wv.send_dev_tools_message(message.as_bytes()).is_ok() {
            sent = true;
            break;
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    if !sent {
        return Err(format!("cdp: {method} could not be sent, the page's browser never became ready"));
    }
    match tokio::time::timeout(Duration::from_secs(5), rx).await {
        Ok(Ok((true, result))) => Ok(result),
        Ok(Ok((false, result))) => Err(format!("cdp: {method} failed: {}", String::from_utf8_lossy(&result))),
        _ => Err(format!("cdp: {method} got no answer")),
    }
}

/// Puts the blob's cookies into the profile of `wv` (still on a blank page) with `Network.setCookies`,
/// which takes each cookie's own domain and path, then opens `then_open`.
pub async fn restore_cookies(wv: &tauri::Webview, payload: &Payload, then_open: &str) -> Result<(), String> {
    set_cookies(wv, payload).await?;
    // Let the blank page commit first, or its own load cancels this navigation.
    tokio::time::sleep(Duration::from_millis(400)).await;
    let answer = cdp(wv, "Page.navigate", json!({"url": then_open})).await?;
    logutil::emit("info", format!("sync: restored {} cookies ({} bytes of navigation result)", payload.cookies.len(), answer.len()));
    Ok(())
}

/// Puts the blob's cookies into the profile of `wv` with `Network.setCookies`.
async fn set_cookies(wv: &tauri::Webview, payload: &Payload) -> Result<(), String> {
    let cookies: Vec<Value> = payload
        .cookies
        .iter()
        .map(|c| {
            let mut v = json!({"name": c.name, "value": c.value, "domain": c.domain, "path": c.path, "secure": c.secure, "httpOnly": c.http_only});
            if let Some(site) = c.same_site.as_deref().filter(|s| matches!(*s, "Strict" | "Lax" | "None")) {
                v["sameSite"] = json!(site);
            }
            if let Some(expires) = c.expires {
                v["expires"] = json!(expires);
            }
            v
        })
        .collect();
    cdp(wv, "Network.setCookies", json!({"cookies": cookies})).await.map(|_| ())
}

/// A document-start script that fills localStorage for an origin from the blob, keeping any key the page already set.
pub fn restore_script(payload: &Payload) -> Option<String> {
    if payload.local_storage.is_empty() {
        return None;
    }
    let map = serde_json::to_string(&payload.local_storage).ok()?;
    Some(format!("(()=>{{try{{const m={map}[location.origin];if(!m)return;for(const k in m){{if(localStorage.getItem(k)===null)localStorage.setItem(k,m[k]);}}}}catch(e){{}}}})();"))
}

#[tauri::command]
pub async fn browser_sync_pull(app: AppHandle, workspace: String) -> Result<SyncReport, String> {
    pull(&app, &workspace).await
}

#[tauri::command]
pub async fn browser_sync_push(app: AppHandle, workspace: String) -> Result<SyncReport, String> {
    push(&app, &workspace).await
}

/// Pushes every workspace that changed since its last push; called every few minutes and on quit.
pub async fn flush_dirty(app: &AppHandle) {
    let dirty: Vec<String> = app.state::<SyncState>().dirty.lock().unwrap().iter().cloned().collect();
    for ws in dirty {
        if let Err(e) = push(app, &ws).await {
            logutil::emit_with("warn", &format!("sync push for workspace {ws}: {e}"), Some(e.split(':').next().unwrap_or("sync_failed")));
        }
    }
}

/// Pushes `workspace` if it changed since its last push, giving up after `limit`. Used when its last page closes, when the person leaves it, and at quit.
pub async fn flush_workspace(app: &AppHandle, workspace: &str, limit: Duration) {
    if !app.state::<SyncState>().dirty.lock().unwrap().contains(workspace) {
        return;
    }
    match tokio::time::timeout(limit, push(app, workspace)).await {
        Ok(Ok(_)) => {}
        Ok(Err(e)) => logutil::emit_with("warn", &format!("sync push for workspace {workspace}: {e}"), Some(e.split(':').next().unwrap_or("sync_failed"))),
        Err(_) => logutil::emit_with("warn", &format!("sync push for workspace {workspace} timed out"), Some("sync_timeout")),
    }
}

/// Every changed workspace, in order, for quit.
pub async fn flush_all(app: &AppHandle, limit: Duration) {
    let dirty: Vec<String> = app.state::<SyncState>().dirty.lock().unwrap().iter().cloned().collect();
    for ws in dirty {
        flush_workspace(app, &ws, limit).await;
    }
}

/// Another device pushed `workspace` at `version`. A push of ours is ignored; otherwise the blob is pulled, and the cookies go into the profile running here at once (localStorage is applied the next time a page opens).
#[tauri::command]
pub async fn browser_sync_apply(app: AppHandle, workspace: String, version: u64) -> Result<(), String> {
    if app.state::<SyncState>().versions.lock().unwrap().get(&workspace) == Some(&version) {
        return Ok(());
    }
    pull(&app, &workspace).await?;
    let Some(tab) = crate::browser::lit_tabs_of(&app, &workspace).into_iter().next() else {
        return Ok(());
    };
    let payload = app.state::<SyncState>().restore.lock().unwrap().get(&workspace).cloned();
    if let (Some(payload), Some(wv)) = (payload, app.get_webview(&crate::browser::label(&tab))) {
        set_cookies(&wv, &payload).await?;
    }
    Ok(())
}

/// Favicons already sent to Nas, by tab, so a page that reloads does not upload its icon again.
pub async fn upload_favicon(app: &AppHandle, tab: &str, icon_url: &str) {
    {
        let state = app.state::<SyncState>();
        let mut sent = state.favicons.lock().unwrap();
        if sent.get(tab).map(String::as_str) == Some(icon_url) {
            return;
        }
        sent.insert(tab.to_string(), icon_url.to_string());
    }
    if let Err(e) = try_upload_favicon(app, tab, icon_url).await {
        logutil::emit_with("warn", &format!("favicon of tab {tab}: {e}"), Some(e.split(':').next().unwrap_or("favicon_failed")));
    }
}

async fn try_upload_favicon(app: &AppHandle, tab: &str, icon_url: &str) -> Result<(), String> {
    // The page fetches its own icon, so the request carries the site's cookies and no other host is contacted.
    let script = format!(
        "fetch({}).then(r=>r.ok?r.blob():Promise.reject(r.status)).then(b=>new Promise(res=>{{const f=new FileReader();f.onload=()=>res(JSON.stringify({{type:b.type,data:String(f.result).split(',')[1]||''}}));f.readAsDataURL(b)}})).catch(e=>JSON.stringify({{error:String(e)}}))",
        serde_json::to_string(icon_url).map_err(|e| e.to_string())?
    );
    let wv = app.get_webview(&crate::browser::label(tab)).ok_or("favicon_failed: the tab is not lit")?;
    let raw = cdp(&wv, "Runtime.evaluate", json!({"expression": script, "awaitPromise": true, "returnByValue": true})).await?;
    let answer: Value = serde_json::from_slice(&raw).map_err(|_| "favicon_failed: unreadable answer".to_string())?;
    let v: Value = serde_json::from_str(answer["result"]["value"].as_str().unwrap_or_default()).map_err(|_| "favicon_failed: unreadable answer".to_string())?;
    if let Some(e) = v["error"].as_str() {
        return Err(format!("favicon_failed: the page could not fetch it ({e})"));
    }
    let kind = v["type"].as_str().unwrap_or_default().to_string();
    let bytes = base64::engine::general_purpose::STANDARD.decode(v["data"].as_str().unwrap_or_default()).map_err(|_| "favicon_failed: bad icon data".to_string())?;
    if bytes.is_empty() || bytes.len() > 256 * 1024 || !matches!(kind.as_str(), "image/png" | "image/x-icon" | "image/vnd.microsoft.icon" | "image/svg+xml" | "image/jpeg") {
        return Err(format!("favicon_skipped: {} bytes of {kind}", bytes.len()));
    }
    let nas = base(app, "nas.dadi", "THAALI_NAS_BASE")?;
    let response = client()?.put(format!("{nas}/web/tabs/{tab}/favicon")).header("Content-Type", kind).body(bytes).send().await.map_err(|e| format!("nas_unreachable: {e}"))?;
    if !response.status().is_success() {
        return Err(format!("favicon_failed: Nas answered {}", response.status()));
    }
    Ok(())
}
