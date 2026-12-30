//! Sign-in sync for a workspace: its cookie jar and localStorage, encrypted on this device and kept
//! as one blob per workspace on Nas (`PUT /web/workspaces/{id}/sync`, see browser-spec nas-sync-api.md).
//!
//! Everything happens in this process: the cookies are read from the profile, sealed with AES-256-GCM
//! under a key derived from a Chaavi login (`dadi-browser-sync`, its generated password is the key
//! material) and sent to Nas; React only asks for a push or a pull and hears counts back. Merge is
//! last write wins per site: on a push, every domain (and localStorage origin) this device holds replaces
//! the blob's copy of that domain, so signing out here drops the site's sign-in from the blob; sites this
//! device holds nothing for are kept as the other devices left them. On the first open of a workspace the
//! blob only fills what the profile lacks and never overwrites a newer local cookie. A site this device
//! never visited, signed out of elsewhere, is not removed (no tombstones).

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
/// Nas refuses a sealed blob over 8 MiB.
const BLOB_CAP: usize = 8 * 1024 * 1024;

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
    /// The first open of each workspace in this run pulls once; every tab opened meanwhile waits on the same cell.
    cells: Mutex<HashMap<String, std::sync::Arc<tokio::sync::OnceCell<()>>>>,
    /// How each workspace's sign-ins stand: not tried yet, in step with Nas, or not (with the error code). Never waited on twice.
    status: Mutex<HashMap<String, crate::warm::SyncReady>>,
    pub favicons: Mutex<HashMap<String, String>>,
    /// Workspaces with page loads since their last push, with a counter that tells a push whether more loads came during it.
    dirty: Mutex<HashMap<String, u64>>,
}

impl SyncState {
    /// Notes that a page of `workspace` loaded, so its sign-ins may have changed.
    pub fn mark_dirty(&self, workspace: &str) {
        *self.dirty.lock().unwrap().entry(workspace.to_string()).or_insert(0) += 1;
    }

    fn is_dirty(&self, workspace: &str) -> bool {
        self.dirty.lock().unwrap().contains_key(workspace)
    }

    fn dirty_list(&self) -> Vec<String> {
        self.dirty.lock().unwrap().keys().cloned().collect()
    }

    pub fn status_of(&self, workspace: &str) -> crate::warm::SyncReady {
        self.status.lock().unwrap().get(workspace).cloned().unwrap_or(crate::warm::SyncReady::Pending)
    }

    pub(crate) fn set_status(&self, workspace: &str, status: crate::warm::SyncReady) {
        self.status.lock().unwrap().insert(workspace.to_string(), status);
    }
}

/// Merges two payloads: `over` (this device) replaces `base` (the blob) for every domain and origin it holds anything for, and `base` is kept for the rest.
pub fn merge(base: Payload, over: Payload) -> Payload {
    let held: std::collections::HashSet<&str> = over.cookies.iter().map(|c| c.domain.as_str()).collect();
    let mut cookies: Vec<SavedCookie> = base.cookies.into_iter().filter(|c| !held.contains(c.domain.as_str())).collect();
    cookies.extend(over.cookies.iter().cloned());
    let mut local_storage = base.local_storage;
    for (origin, items) in over.local_storage {
        local_storage.insert(origin, items);
    }
    Payload { v: 1, cookies, local_storage }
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
    let wv = crate::browser::webview(app, first).ok_or("tab is not lit")?;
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

static KEY_LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

/// The ids of the Chaavi logins named `dadi-browser-sync`.
async fn key_items(http: &reqwest::Client, chaavi: &str) -> Result<Vec<String>, String> {
    let found: Value = http.get(format!("{chaavi}/v1/items?q={KEY_ITEM}&type=login")).header("X-Dadi-Actor", "thaali").send().await.map_err(|e| format!("chaavi_unreachable: {e}"))?.json().await.map_err(|_| "chaavi_error: unreadable item list".to_string())?;
    let mut ids: Vec<String> = found["items"].as_array().map(|a| a.iter().filter(|i| i["name"] == KEY_ITEM).filter_map(|i| i["id"].as_str().map(str::to_string)).collect()).unwrap_or_default();
    ids.sort();
    Ok(ids)
}

/// The sync key: derived from the generated password of the Chaavi login `dadi-browser-sync`, which is
/// created on first use. The device holds it only for the length of one push or pull. Creation is
/// serialised in this process, and the item is looked up again after creating: when two devices
/// created one at the same time, every device settles on the smallest id, so they derive one key.
async fn key(app: &AppHandle) -> Result<[u8; 32], String> {
    let chaavi = base(app, "chaavi.dadi", "THAALI_CHAAVI_BASE")?;
    let http = client()?;
    let actor = ("X-Dadi-Actor", "thaali");
    let _one_at_a_time = KEY_LOCK.lock().await;
    let mut ids = key_items(&http, &chaavi).await?;
    if ids.is_empty() {
        let made: Value = http.post(format!("{chaavi}/v1/items")).header(actor.0, actor.1).json(&json!({"type":"login","name":KEY_ITEM,"login":{"username":"browser-sync"}})).send().await.map_err(|e| format!("chaavi_unreachable: {e}"))?.json().await.map_err(|_| "chaavi_error: unreadable create answer".to_string())?;
        made["id"].as_str().ok_or("chaavi_error: the created item has no id")?;
        ids = key_items(&http, &chaavi).await?;
    }
    let id = ids.into_iter().next().ok_or("chaavi_error: the key item is missing after creating it")?;
    let revealed: Value = http.post(format!("{chaavi}/v1/items/{id}/reveal")).header(actor.0, actor.1).json(&json!({"field":"password"})).send().await.map_err(|e| format!("chaavi_unreachable: {e}"))?.json().await.map_err(|_| "chaavi_error: unreadable reveal".to_string())?;
    let secret = revealed["value"].as_str().ok_or("chaavi_error: the key item has no password")?;
    Ok(Sha256::digest(format!("dadi-browser-sync/v1\0{secret}").as_bytes()).into())
}

/// Tells React a workspace's sign-ins went through, so a problem told earlier is over.
fn recovered(app: &AppHandle, workspace: &str) {
    crate::browser::emit_event(app, crate::browser::BrowserEvent::SyncRecovered { workspace: workspace.to_string() });
}

/// Tells React sign-in sync has a problem it cannot fix itself, by its error code.
fn problem(app: &AppHandle, workspace: &str, error: &str) {
    let code = error.split(':').next().unwrap_or("sync_failed");
    let code = if code == "sync_crypto" { "sync_key_mismatch" } else { code };
    if matches!(code, "sync_key_mismatch" | "sync_too_large" | "chaavi_unreachable" | "nas_unreachable" | "mesh_offline" | "sync_failed" | "sync_conflict") {
        crate::browser::emit_event(app, crate::browser::BrowserEvent::SyncProblem { workspace: workspace.to_string(), code: code.to_string() });
    }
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

/// Reads the workspace's blob, remembers its version, and keeps the payload for lit pages and `browser_sync_apply`.
async fn pull_payload(app: &AppHandle, workspace: &str) -> Result<Option<(Payload, u64)>, String> {
    let k = key(app).await?;
    let state = app.state::<SyncState>();
    let Some((payload, version)) = fetch(app, workspace, &k).await? else {
        return Ok(None);
    };
    state.versions.lock().unwrap().insert(workspace.to_string(), version);
    state.restore.lock().unwrap().insert(workspace.to_string(), payload.clone());
    Ok(Some((payload, version)))
}

pub async fn pull(app: &AppHandle, workspace: &str) -> Result<SyncReport, String> {
    Ok(match pull_payload(app, workspace).await? {
        Some((p, v)) => report(&p, v),
        None => SyncReport { cookies: 0, origins: 0, version: 0 },
    })
}

/// What the last successful pull of `workspace` brought (the blob's localStorage reaches pages as they open).
pub fn payload_of(app: &AppHandle, workspace: &str) -> Option<Payload> {
    app.state::<SyncState>().restore.lock().unwrap().get(workspace).cloned()
}

/// One try at bringing `workspace`'s sign-ins in: the pull (3 s at most) and the cookies the profile lacks, put in through `wv`.
async fn attempt(app: &AppHandle, wv: &tauri::Webview, workspace: &str) -> crate::warm::SyncReady {
    use crate::warm::SyncReady;
    let pulled = match tokio::time::timeout(Duration::from_secs(3), pull_payload(app, workspace)).await {
        Ok(r) => r,
        Err(_) => Err("sync_timeout: the pull took longer than 3 seconds".into()),
    };
    let ready = match pulled {
        Ok(Some((p, _))) => match set_absent_cookies(wv, &p).await {
            Ok(()) => SyncReady::Synced,
            Err(e) => SyncReady::Unsynced { code: e.split(':').next().unwrap_or("cdp").to_string() },
        },
        Ok(None) => SyncReady::Synced,
        Err(e) => {
            logutil::emit_with("warn", &format!("sync pull for workspace {workspace}: {e}"), Some(e.split(':').next().unwrap_or("sync_failed")));
            problem(app, workspace, &e);
            SyncReady::Unsynced { code: e.split(':').next().unwrap_or("sync_failed").to_string() }
        }
    };
    if matches!(ready, SyncReady::Synced) {
        recovered(app, workspace);
    }
    app.state::<SyncState>().set_status(workspace, ready.clone());
    crate::warm::announce(app, workspace);
    ready
}

/// The first attempt for `workspace` in this run. Whoever asks first runs it and everyone else waits for that one answer; a failure is recorded
/// as `Unsynced` and not tried again by opens (the background retry does that), so a tab never waits on a dead Nas twice.
pub async fn settle(app: &AppHandle, wv: &tauri::Webview, workspace: &str) -> crate::warm::SyncReady {
    let cell = app.state::<SyncState>().cells.lock().unwrap().entry(workspace.to_string()).or_default().clone();
    cell.get_or_init(|| async {
        attempt(app, wv, workspace).await;
    })
    .await;
    app.state::<SyncState>().status_of(workspace)
}

/// Tries again for every workspace whose sign-ins did not come in, through any page of it that is running.
pub async fn retry_unsynced(app: &AppHandle) {
    let stuck: Vec<String> = app.state::<SyncState>().status.lock().unwrap().iter().filter(|(_, s)| matches!(s, crate::warm::SyncReady::Unsynced { .. })).map(|(w, _)| w.clone()).collect();
    for ws in stuck {
        if let Some(wv) = crate::warm::any_view(app, &ws) {
            attempt(app, &wv, &ws).await;
        }
    }
}

/// Seals this device's sign-ins, merged over what Nas holds, and stores them.
pub async fn push(app: &AppHandle, workspace: &str) -> Result<SyncReport, String> {
    let taken = take(app, workspace).await?;
    upload(app, workspace, taken).await
}

/// A workspace's sign-ins as read from its running pages, waiting to be stored on Nas.
pub(crate) struct Taken {
    seen: Option<u64>,
    local: Payload,
}

/// Reads the sign-ins of `workspace` from its running pages. It asks only this computer, so it is quick wherever Nas is.
async fn take(app: &AppHandle, workspace: &str) -> Result<Taken, String> {
    let seen = app.state::<SyncState>().dirty.lock().unwrap().get(workspace).copied();
    Ok(Taken { seen, local: collect(app, workspace).await? })
}

/// Stores sign-ins already read, merged over what Nas holds. It needs no running page.
async fn upload(app: &AppHandle, workspace: &str, Taken { seen, local }: Taken) -> Result<SyncReport, String> {
    let state = app.state::<SyncState>();
    let k = key(app).await?;
    let nas = base(app, "nas.dadi", "THAALI_NAS_BASE")?;
    for attempt in 0..2 {
        let remote = fetch(app, workspace, &k).await?;
        let (merged, version) = match remote {
            Some((r, v)) => (merge(r, local.clone()), Some(v)),
            None => (local.clone(), None),
        };
        let body = seal(&k, workspace, &serde_json::to_vec(&merged).map_err(|e| e.to_string())?)?;
        if body.len() > BLOB_CAP {
            return Err(format!("sync_too_large: the sign-ins of this workspace are {} bytes sealed, over Nas's {} byte limit", body.len(), BLOB_CAP));
        }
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
        {
            // Pages that loaded during the push leave the workspace dirty for the next one.
            let mut dirty = state.dirty.lock().unwrap();
            if dirty.get(workspace).copied() == seen {
                dirty.remove(workspace);
            }
        }
        recovered(app, workspace);
        return Ok(report(&merged, new_version));
    }
    Err("sync_conflict: the blob changed twice while pushing".into())
}

type Pending = std::sync::Arc<Mutex<HashMap<i32, tokio::sync::oneshot::Sender<(bool, Vec<u8>)>>>>;

/// One DevTools listener per page, routing answers to the call that is waiting by message id.
/// Registering one per call would leave a closure behind for every call, called for every later event on the page.
fn hubs() -> &'static Mutex<HashMap<String, Pending>> {
    static HUBS: std::sync::OnceLock<Mutex<HashMap<String, Pending>>> = std::sync::OnceLock::new();
    HUBS.get_or_init(Default::default)
}

/// Forgets a closed page's listener entry.
pub(crate) fn forget_page(label: &str) {
    hubs().lock().unwrap().remove(label);
}

fn hub_of(wv: &tauri::Webview) -> Result<Pending, String> {
    use tauri_runtime_cef::{DevToolsProtocol, WebviewCefExt};
    let mut all = hubs().lock().unwrap();
    if let Some(h) = all.get(wv.label()) {
        return Ok(h.clone());
    }
    let hub: Pending = Default::default();
    let routed = hub.clone();
    wv.on_dev_tools_protocol(move |p| {
        if let DevToolsProtocol::MethodResult { message_id, success, result } = p {
            if let Some(tx) = routed.lock().unwrap().remove(&message_id) {
                let _ = tx.send((success, result));
            }
        }
    })
    .map_err(|e| format!("cdp: {e}"))?;
    all.insert(wv.label().to_string(), hub.clone());
    Ok(hub)
}

/// One DevTools call on `wv`, answered with its raw result. The browser is created asynchronously, so
/// the first send is retried for up to two seconds.
pub(crate) async fn cdp(wv: &tauri::Webview, method: &str, params: Value) -> Result<Vec<u8>, String> {
    use tauri_runtime_cef::{allocate_devtools_message_id, WebviewCefExt};
    let id = allocate_devtools_message_id().map_err(|e| format!("cdp: {e}"))?;
    let hub = hub_of(wv)?;
    let (tx, rx) = tokio::sync::oneshot::channel::<(bool, Vec<u8>)>();
    hub.lock().unwrap().insert(id, tx);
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
        hub.lock().unwrap().remove(&id);
        return Err(format!("cdp: {method} could not be sent, the page's browser never became ready"));
    }
    let answer = tokio::time::timeout(Duration::from_secs(5), rx).await;
    if answer.is_err() {
        hub.lock().unwrap().remove(&id);
    }
    match answer {
        Ok(Ok((true, result))) => Ok(result),
        Ok(Ok((false, result))) => Err(format!("cdp: {method} failed: {}", String::from_utf8_lossy(&result))),
        _ => Err(format!("cdp: {method} got no answer")),
    }
}

/// Opens `then_open` in `wv`, which has finished loading its blank page, with the blob's localStorage ready for every document it loads.
pub async fn open_restored(wv: &tauri::Webview, payload: Option<&Payload>, then_open: &str) -> Result<(), String> {
    if let Some(script) = payload.and_then(restore_script) {
        cdp(wv, "Page.addScriptToEvaluateOnNewDocument", json!({"source": script})).await?;
    }
    cdp(wv, "Page.navigate", json!({"url": then_open})).await.map(|_| ())
}

/// Puts the blob's cookies that the profile does not hold yet into it. A cookie the profile has, newer or not, stays.
async fn set_absent_cookies(wv: &tauri::Webview, payload: &Payload) -> Result<(), String> {
    let raw = cdp(wv, "Network.getAllCookies", json!({})).await?;
    let have: Value = serde_json::from_slice(&raw).unwrap_or_default();
    let held: std::collections::HashSet<(String, String, String)> = have["cookies"].as_array().map(|a| a.iter().map(|c| (c["domain"].as_str().unwrap_or_default().to_string(), c["path"].as_str().unwrap_or_default().to_string(), c["name"].as_str().unwrap_or_default().to_string())).collect()).unwrap_or_default();
    let missing = Payload { v: 1, cookies: payload.cookies.iter().filter(|c| !held.contains(&(c.domain.clone(), c.path.clone(), c.name.clone()))).cloned().collect(), local_storage: Default::default() };
    if missing.cookies.is_empty() {
        return Ok(());
    }
    set_cookies(wv, &missing).await?;
    logutil::emit("info", format!("sync: restored {} cookies", missing.cookies.len()));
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
    for ws in app.state::<SyncState>().dirty_list() {
        if let Err(e) = push(app, &ws).await {
            logutil::emit_with("warn", &format!("sync push for workspace {ws}: {e}"), Some(e.split(':').next().unwrap_or("sync_failed")));
            problem(app, &ws, &e);
        }
    }
}

/// How long an upload behind a closed page may take.
const UPLOAD_LIMIT: Duration = Duration::from_secs(60);

/// Before the last page of `workspace` closes: reads its sign-ins, if they changed, while the page can still be asked. Hand the answer to [`upload_behind`].
pub(crate) async fn take_before_close(app: &AppHandle, workspace: &str) -> Option<Taken> {
    if !app.state::<SyncState>().is_dirty(workspace) {
        return None;
    }
    match tokio::time::timeout(Duration::from_secs(2), take(app, workspace)).await {
        Ok(Ok(taken)) => Some(taken),
        Ok(Err(e)) => {
            logutil::emit_with("warn", &format!("sync read for workspace {workspace}: {e}"), Some(e.split(':').next().unwrap_or("sync_failed")));
            None
        }
        Err(_) => {
            logutil::emit_with("warn", &format!("sync read for workspace {workspace} timed out"), Some("sync_timeout"));
            None
        }
    }
}

/// Stores what [`take_before_close`] read without holding anything up: the page it came from may already be gone.
pub(crate) fn upload_behind(app: &AppHandle, workspace: String, taken: Taken) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        match tokio::time::timeout(UPLOAD_LIMIT, upload(&app, &workspace, taken)).await {
            Ok(Ok(_)) => {}
            Ok(Err(e)) => {
                logutil::emit_with("warn", &format!("sync push for workspace {workspace}: {e}"), Some(e.split(':').next().unwrap_or("sync_failed")));
                problem(&app, &workspace, &e);
            }
            Err(_) => logutil::emit_with("warn", &format!("sync push for workspace {workspace} timed out"), Some("sync_timeout")),
        }
    });
}

/// Pushes `workspace` if it changed since its last push, giving up after `limit`. Used when the person leaves it and at quit.
pub async fn flush_workspace(app: &AppHandle, workspace: &str, limit: Duration) {
    if !app.state::<SyncState>().is_dirty(workspace) {
        return;
    }
    match tokio::time::timeout(limit, push(app, workspace)).await {
        Ok(Ok(_)) => {}
        Ok(Err(e)) => {
            logutil::emit_with("warn", &format!("sync push for workspace {workspace}: {e}"), Some(e.split(':').next().unwrap_or("sync_failed")));
            problem(app, workspace, &e);
        }
        Err(_) => logutil::emit_with("warn", &format!("sync push for workspace {workspace} timed out"), Some("sync_timeout")),
    }
}

/// Every changed workspace at once, for quit: the whole flush ends within `limit`.
pub async fn flush_all(app: &AppHandle, limit: Duration) {
    let mut set = tokio::task::JoinSet::new();
    for ws in app.state::<SyncState>().dirty_list() {
        let app = app.clone();
        set.spawn(async move { flush_workspace(&app, &ws, limit).await });
    }
    while set.join_next().await.is_some() {}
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
    if let (Some(payload), Some(wv)) = (payload, crate::browser::webview(&app, &tab)) {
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
    let wv = crate::browser::webview(app, tab).ok_or("favicon_failed: the tab is not lit")?;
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

#[cfg(test)]
mod tests {
    use super::*;

    fn cookie(domain: &str, name: &str, value: &str) -> SavedCookie {
        SavedCookie { name: name.into(), value: value.into(), domain: domain.into(), path: "/".into(), secure: false, http_only: false, same_site: None, expires: None }
    }

    #[test]
    fn a_sealed_blob_opens_only_with_its_key_and_workspace() {
        let key = [7u8; 32];
        let sealed = seal(&key, "w1", b"hello").unwrap();
        assert_eq!(open(&key, "w1", &sealed).unwrap(), b"hello");
        assert!(open(&key, "w2", &sealed).is_err(), "a blob moved to another workspace must not open");
        assert!(open(&[8u8; 32], "w1", &sealed).is_err());
        assert!(open(&key, "w1", &sealed[..5]).is_err());
        assert_ne!(seal(&key, "w1", b"hello").unwrap(), sealed, "a fresh nonce every time");
    }

    #[test]
    fn this_device_replaces_the_domains_it_holds_and_keeps_the_rest() {
        let blob = Payload { v: 1, cookies: vec![cookie("a.test", "s", "old"), cookie("a.test", "gone", "x"), cookie("b.test", "s", "other")], local_storage: BTreeMap::from([("https://a.test".into(), BTreeMap::from([("k".into(), "old".into())]))]) };
        let local = Payload { v: 1, cookies: vec![cookie("a.test", "s", "new")], local_storage: BTreeMap::from([("https://a.test".into(), BTreeMap::from([("k2".into(), "v".into())]))]) };
        let merged = merge(blob, local);
        let values: Vec<_> = merged.cookies.iter().map(|c| (c.domain.as_str(), c.name.as_str(), c.value.as_str())).collect();
        assert!(values.contains(&("a.test", "s", "new")));
        assert!(!values.iter().any(|c| c.1 == "gone"), "a cookie signed out of here leaves the blob");
        assert!(values.contains(&("b.test", "s", "other")), "a site this device has nothing for stays");
        assert_eq!(merged.local_storage["https://a.test"].len(), 1);
    }

    #[test]
    fn the_version_comes_from_a_quoted_etag() {
        let mut h = reqwest::header::HeaderMap::new();
        h.insert(reqwest::header::ETAG, "\"12\"".parse().unwrap());
        assert_eq!(etag_version(&h), Some(12));
        assert_eq!(etag_version(&reqwest::header::HeaderMap::new()), None);
    }
}
