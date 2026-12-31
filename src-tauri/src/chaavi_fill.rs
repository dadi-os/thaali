//! Chaavi fill for local pages: one command for every item type, run only when the person asks for it. The
//! values are read from Chaavi here, in the Thaali process, and written straight into the page by a script;
//! React only ever names the item. The values are never logged, never returned and never sent as an event:
//! the command answers with the names of the fields it filled. Nothing is ever filled by itself.

use serde::Serialize;
use serde_json::Value;
use tauri::{AppHandle, Manager, State};

use crate::net::MeshState;

const CHAAVI_HOST: &str = "chaavi.dadi";

#[derive(Serialize)]
pub struct FillResult {
    pub filled: Vec<String>,
    pub skipped: Vec<String>,
}

/// The shared reading of a page's sign-in fields (`login_form.js`): the fill below, the page's form watcher and the save capture all use it.
pub(crate) const LOGIN_FORM: &str = include_str!("login_form.js");

/// The page-side half of a fill (`fill_page.js`): one script for every item type. It answers with field names only.
const FILL_PAGE: &str = include_str!("fill_page.js");

/// The page script for one fill, with its placeholders filled in. `values` null asks which fields the page has for `kind`; no `kind` asks which item types
/// the page has fields for. The values go in last, so nothing in them is read as a placeholder.
fn page_script(host: Option<&str>, kind: Option<&str>, values: &Value, custom: &[String]) -> String {
    FILL_PAGE
        .replace("__LOGIN_FORM__", LOGIN_FORM)
        .replace("__HOST__", &serde_json::json!(host).to_string())
        .replace("__TYPE__", &serde_json::json!(kind).to_string())
        .replace("__CUSTOM__", &serde_json::json!(custom).to_string())
        .replace("__VALUES__", &values.to_string())
}

pub(crate) fn proxy_url(app: &AppHandle, path: &str) -> Result<String, String> {
    // Development builds only: a stand-in vault on loopback for the fill check, never a real one.
    if cfg!(debug_assertions) {
        if let Ok(base) = std::env::var("THAALI_CHAAVI_BASE") {
            return Ok(format!("{base}{path}"));
        }
    }
    let port = app.state::<MeshState>().port.lock().map_err(|e| format!("internal_error: {e}"))?.ok_or("mesh_offline: the mesh is not connected, so Chaavi cannot be reached")?;
    Ok(format!("http://127.0.0.1:{port}/@{CHAAVI_HOST}{path}"))
}

pub(crate) async fn chaavi_post(app: &AppHandle, path: &str) -> Result<Value, String> {
    // reqwest is built without a bundled TLS provider (the HTTP plugin uses ring); install it once.
    let _ = rustls::crypto::ring::default_provider().install_default();
    let response = reqwest::Client::new()
        .post(proxy_url(app, path)?)
        .header("X-Dadi-Actor", "thaali")
        .timeout(std::time::Duration::from_secs(8))
        .send()
        .await
        .map_err(|e| format!("chaavi_unreachable: {e}"))?;
    let status = response.status();
    if !status.is_success() {
        return Err(format!("chaavi_error: Chaavi answered {status}"));
    }
    response.json::<Value>().await.map_err(|_| "chaavi_error: Chaavi sent an unreadable answer".to_string())
}

fn text(value: &Value, key: &str) -> String {
    value.get(key).and_then(Value::as_str).unwrap_or_default().to_string()
}

/// Asks Chaavi for JSON as Thaali. Chaavi answers a refusal as `{ error: { type, message } }`; its type is passed on (`vault_locked`, `not_found`, ...).
async fn chaavi_json(app: &AppHandle, method: reqwest::Method, path: &str, body: Option<&Value>) -> Result<Value, String> {
    let _ = rustls::crypto::ring::default_provider().install_default();
    let mut request = reqwest::Client::new().request(method, proxy_url(app, path)?).header("X-Dadi-Actor", "thaali").timeout(std::time::Duration::from_secs(8));
    if let Some(body) = body {
        request = request.json(body);
    }
    let response = request.send().await.map_err(|e| format!("chaavi_unreachable: {e}"))?;
    let status = response.status();
    let answer = response.json::<Value>().await;
    if !status.is_success() {
        let code = answer.ok().and_then(|v| v["error"]["type"].as_str().map(str::to_string)).unwrap_or_else(|| "chaavi_error".into());
        return Err(format!("{code}: Chaavi answered {status}"));
    }
    answer.map_err(|_| "chaavi_error: Chaavi sent an unreadable answer".to_string())
}

/// What each item type keeps behind a reveal: the type, the secret (named as the page script names the field it fills) and the catalog flag that says the
/// item holds one. A bank account's PIN is never written into a page.
const REVEALED: [(&str, &str, &str); 9] = [
    ("identity", "ssn", "hasSsn"),
    ("identity", "passportNumber", "hasPassportNumber"),
    ("identity", "licenseNumber", "hasLicenseNumber"),
    ("bankAccount", "accountNumber", "hasAccountNumber"),
    ("bankAccount", "iban", "hasIban"),
    ("driversLicense", "licenseNumber", "hasLicenseNumber"),
    ("passport", "passportNumber", "hasPassportNumber"),
    ("passport", "nationalIdentificationNumber", "hasNationalIdentificationNumber"),
    ("note", "notes", "hasNotes"),
];

/// One secret of item `id`, revealed.
async fn reveal(app: &AppHandle, id: &str, body: Value) -> Result<Value, String> {
    Ok(text(&chaavi_json(app, reqwest::Method::POST, &format!("/v1/items/{id}/reveal"), Some(&body)).await?, "value").into())
}

/// The values one fill writes, as a flat object of strings keyed as the page script names them. `entry` is the item as Chaavi lists it (no secret), `wants`
/// the fields the page has for it: only a secret the page has a field for is read. A login is read from Chaavi's login and one-time-code routes and a card
/// from its card route (each records the use); every other type from what the catalog lists, with its secrets revealed one at a time.
async fn values(app: &AppHandle, id: &str, entry: &Value, kind: &str, wants: &[String]) -> Result<Value, String> {
    let wanted = |name: &str| wants.iter().any(|w| w == name);
    let mut out = serde_json::Map::new();
    match kind {
        "login" => {
            if wanted("username") || wanted("password") {
                let v = chaavi_post(app, &format!("/v1/items/{id}/login")).await?;
                out.insert("username".into(), text(&v, "username").into());
                out.insert("password".into(), text(&v, "password").into());
            }
            if wanted("code") && entry["login"]["hasTotp"].as_bool().unwrap_or(false) {
                let v = chaavi_post(app, &format!("/v1/items/{id}/totp")).await?;
                out.insert("code".into(), text(&v, "code").into());
            }
        }
        "card" => {
            let v = chaavi_post(app, &format!("/v1/items/{id}/card")).await?;
            for key in ["number", "cardholderName", "code", "expMonth", "expYear", "brand"] {
                out.insert(key.into(), text(&v, key).into());
            }
        }
        _ => {
            if let Some(listed) = entry[kind].as_object() {
                for (key, value) in listed {
                    if let Some(said) = value.as_str() {
                        out.insert(key.clone(), said.into());
                    }
                }
            }
            for (_, secret, held) in REVEALED.iter().filter(|(of, secret, _)| *of == kind && wanted(secret)) {
                let has = if *held == "hasNotes" { &entry[*held] } else { &entry[kind][*held] };
                if has.as_bool().unwrap_or(false) {
                    out.insert((*secret).into(), reveal(app, id, serde_json::json!({ "field": secret })).await?);
                }
            }
        }
    }
    for field in entry["fields"].as_array().into_iter().flatten() {
        let name = text(field, "name");
        let key = format!("custom:{name}");
        if !wanted(&key) {
            continue;
        }
        match field["type"].as_str() {
            Some("text") => {
                out.insert(key, text(field, "value").into());
            }
            Some("hidden") if field["hasValue"].as_bool().unwrap_or(false) => {
                out.insert(key, reveal(app, id, serde_json::json!({ "field": "custom", "name": name })).await?);
            }
            _ => {}
        }
    }
    Ok(Value::Object(out))
}

pub(crate) fn urlencode(s: &str) -> String {
    s.bytes().map(|b| if b.is_ascii_alphanumeric() || b == b'-' || b == b'_' || b == b'.' { (b as char).to_string() } else { format!("%{b:02X}") }).collect()
}

/// Runs `script` in the tab's top document and reads back the JSON object it returned.
async fn run_page(app: &AppHandle, tab: &str, script: String) -> Result<Value, String> {
    let answer = crate::browser::browser_eval(app.clone(), tab.to_string(), script).await?;
    // `answer` is the JSON-encoded string the script returned: names only.
    let inner: String = serde_json::from_str(&answer).map_err(|_| "fill_failed: the page gave no answer".to_string())?;
    let parsed: Value = serde_json::from_str(&inner).map_err(|_| "fill_failed: the page gave no answer".to_string())?;
    match parsed.get("error").and_then(Value::as_str) {
        Some("insecure_page") => Err("insecure_page: Chaavi fills only pages served over https".into()),
        Some(error) => Err(format!("{error}: the page moved to another site")),
        None => Ok(parsed),
    }
}

fn names(parsed: &Value, key: &str) -> Vec<String> {
    parsed.get(key).and_then(Value::as_array).map(|a| a.iter().filter_map(|v| v.as_str().map(str::to_string)).collect()).unwrap_or_default()
}

/// The Chaavi item types the lit tab's page has fields for (`login`, `card`, `identity`, ...), read from the page without any secret, so the fill list can
/// put what the page asks for first.
#[tauri::command]
pub async fn browser_fillable(app: AppHandle, tab: String) -> Result<Vec<String>, String> {
    Ok(names(&run_page(&app, &tab, page_script(None, None, &Value::Null, &[])).await?, "has"))
}

/// Fills the Chaavi item `item`, of whatever type, into the lit tab `tab`, which must still be on `host` (or a subdomain): the site the person was shown.
/// The page is first asked, without any secret, which fields it has for the item; only those are read from Chaavi and written straight into the page, and
/// the use is recorded. A page with no field for the item reads nothing and answers with nothing filled. Never submits.
#[tauri::command]
pub async fn browser_fill(app: AppHandle, _mesh: State<'_, MeshState>, tab: String, item: String, host: String) -> Result<FillResult, String> {
    if host.is_empty() || host.contains('"') {
        return Err("invalid_request: the page host is missing".into());
    }
    // Check the page before asking Chaavi: a refused fill must not count as a use of the secret.
    let page: String = serde_json::from_str(&crate::browser::browser_eval(app.clone(), tab.clone(), "location.hostname".into()).await?).unwrap_or_default();
    let https: String = serde_json::from_str(&crate::browser::browser_eval(app.clone(), tab.clone(), "location.protocol".into()).await?).unwrap_or_default();
    if https != "https:" && page != "localhost" && page != "127.0.0.1" {
        return Err("insecure_page: Chaavi fills only pages served over https".into());
    }
    if page != host && !page.ends_with(&format!(".{host}")) {
        return Err(format!("origin_changed: the page is no longer on {host}"));
    }
    let id = urlencode(&item);
    let entry = chaavi_json(&app, reqwest::Method::GET, &format!("/v1/items/{id}"), None).await?;
    let kind = text(&entry, "type");
    let custom: Vec<String> = entry["fields"].as_array().into_iter().flatten().filter(|f| matches!(f["type"].as_str(), Some("text" | "hidden"))).map(|f| text(f, "name")).collect();
    let probe = run_page(&app, &tab, page_script(Some(&host), Some(&kind), &Value::Null, &custom)).await?;
    let wants = names(&probe, "wants");
    if wants.is_empty() {
        return Ok(FillResult { filled: Vec::new(), skipped: Vec::new() });
    }
    let values = values(&app, &id, &entry, &kind, &wants).await?;
    let parsed = run_page(&app, &tab, page_script(Some(&host), Some(&kind), &values, &custom)).await?;
    let filled = names(&parsed, "filled");
    if kind == "login" && filled.iter().any(|f| f == "password") {
        remember_fill(&tab, &item, text(&values, "password").as_str());
    }
    // Chaavi's login, card and one-time-code routes record the use themselves; a fill of any other type is recorded here, as a fill.
    if !filled.is_empty() && kind != "login" && kind != "card" {
        if let Err(e) = chaavi_json(&app, reqwest::Method::POST, &format!("/v1/items/{id}/used"), Some(&serde_json::json!({ "how": "autofill" }))).await {
            crate::logutil::emit_with("warn", &format!("the fill was not recorded as a use: {e}"), Some("fill_use_unrecorded"));
        }
    }
    Ok(FillResult { filled, skipped: names(&parsed, "skipped") })
}

/// What this process remembers of a page: the item last filled into it (with a digest of the password it filled, to tell a submitted
/// password is that one without reading Chaavi again) and whether its sign-in form is showing a password field.
#[derive(Default)]
struct PageMemory {
    filled: Option<(String, [u8; 32])>,
    password_shown: bool,
}

static PAGES: std::sync::LazyLock<std::sync::Mutex<std::collections::HashMap<String, PageMemory>>> = std::sync::LazyLock::new(Default::default);

fn digest(password: &str) -> [u8; 32] {
    use sha2::Digest;
    sha2::Sha256::digest(password.as_bytes()).into()
}

fn remember_fill(tab: &str, item: &str, password: &str) {
    PAGES.lock().unwrap_or_else(|e| e.into_inner()).entry(tab.to_string()).or_default().filled = Some((item.to_string(), digest(password)));
}

/// Forgets what was kept about a tab's page, when the tab goes.
pub(crate) fn forget(tab: &str) {
    PAGES.lock().unwrap_or_else(|e| e.into_inner()).remove(tab);
    crate::passkey::forget(tab);
}

/// The frames of one page: which is the top one, and which frame each script context belongs to.
#[derive(Default)]
struct Frames {
    top: Option<String>,
    contexts: std::collections::HashMap<i64, String>,
}

/// A login a page submitted. The password is held only here until it is saved, compared or dropped.
pub struct CapturedLogin {
    pub host: String,
    pub username: String,
    password: String,
    /// The page was a password change: `password` is the new password.
    change: bool,
    /// The top frame navigated since the submit.
    navigated: bool,
    /// React was told; from then the capture waits for an answer.
    offered: bool,
}

/// How long after a submit's navigation the new page is looked at: a login page that comes back with a password field means the login failed.
const SETTLE: std::time::Duration = std::time::Duration::from_millis(2500);

/// Tells React of the tab's captured login, once: the page moved on from the form.
fn offer(app: &AppHandle, tab: &str) {
    let told = {
        let state = app.state::<crate::browser::BrowserState>();
        let mut logins = state.logins.lock().unwrap();
        match logins.get_mut(tab) {
            Some(c) if !c.offered => {
                c.offered = true;
                Some((c.host.clone(), c.username.clone(), c.change))
            }
            _ => None,
        }
    };
    if let Some((host, username, change)) = told {
        crate::browser::emit_login(app, tab, host, username, change);
    }
}

/// A navigation of the top frame after a submit: once the new page has settled, a password field on it means the sign-in failed (or asks again) and the
/// capture is dropped; no password field means it went through, and React is told.
fn after_navigation(app: &AppHandle, tab: &str) {
    {
        let state = app.state::<crate::browser::BrowserState>();
        let mut logins = state.logins.lock().unwrap();
        let Some(c) = logins.get_mut(tab).filter(|c| !c.offered && !c.navigated) else { return };
        c.navigated = true;
    }
    let (app, tab) = (app.clone(), tab.to_string());
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(SETTLE).await;
        let shown = PAGES.lock().unwrap_or_else(|e| e.into_inner()).get(&tab).is_some_and(|p| p.password_shown);
        if shown {
            let state = app.state::<crate::browser::BrowserState>();
            let mut logins = state.logins.lock().unwrap();
            if logins.get(&tab).is_some_and(|c| !c.offered) {
                logins.remove(&tab);
            }
            return;
        }
        offer(&app, &tab);
    });
}

/// Listens on the page's DevTools binding for submitted logins and for the page's sign-in form. A submitted login is held until the page moves on from
/// its form; React is then told the site and username, and decides whether to offer saving or updating it.
pub async fn watch_logins(app: &AppHandle, wv: &tauri::Webview, tab: &crate::browser::TabId, binding: &str, nonce: &str) {
    use tauri_runtime_cef::{DevToolsProtocol, WebviewCefExt};
    let (handle, tab, name, nonce) = (app.clone(), tab.clone(), binding.to_string(), nonce.to_string());
    // The binding is a global every frame of the page can call. Only a call from the top document counts, and the site it is
    // about is the one this process tracked for the tab, never the one the call claims.
    let frames = std::sync::Arc::new(std::sync::Mutex::new(Frames::default()));
    let known_frames = frames.clone();
    let registered = wv.on_dev_tools_protocol(move |p| {
        let DevToolsProtocol::Event { method, params } = p else { return };
        let Ok(v) = serde_json::from_slice::<Value>(&params) else { return };
        match method.as_str() {
            "Page.frameNavigated" if v["frame"]["parentId"].is_null() => {
                frames.lock().unwrap().top = v["frame"]["id"].as_str().map(str::to_string);
                if let Some(tab_id) = tab.get() {
                    PAGES.lock().unwrap_or_else(|e| e.into_inner()).entry(tab_id.clone()).or_default().password_shown = false;
                    crate::passkey::navigated(&handle, &tab_id);
                    after_navigation(&handle, &tab_id);
                }
            }
            "Runtime.executionContextCreated" if v["context"]["auxData"]["isDefault"].as_bool().unwrap_or(false) => {
                if let (Some(id), Some(frame)) = (v["context"]["id"].as_i64(), v["context"]["auxData"]["frameId"].as_str()) {
                    frames.lock().unwrap().contexts.insert(id, frame.to_string());
                }
            }
            "Runtime.executionContextDestroyed" => {
                if let Some(id) = v["executionContextId"].as_i64() {
                    frames.lock().unwrap().contexts.remove(&id);
                }
            }
            "Runtime.executionContextsCleared" => frames.lock().unwrap().contexts.clear(),
            "WebAuthn.credentialAdded" => {
                if let Some(tab_id) = tab.get() {
                    crate::passkey::made(&handle, &tab_id, &v);
                }
            }
            "Runtime.bindingCalled" => {
                if v["name"] != name {
                    return;
                }
                let from_top = {
                    let f = frames.lock().unwrap();
                    v["executionContextId"].as_i64().and_then(|id| f.contexts.get(&id)).is_some_and(|frame| Some(frame) == f.top.as_ref())
                };
                let Ok(c) = serde_json::from_str::<Value>(v["payload"].as_str().unwrap_or_default()) else { return };
                let Some(tab_id) = tab.get() else { return };
                // A press in any frame of the page counts (a link inside an embedded frame is still clicked); all it decides is whether a window the
                // page then opens takes the screen or opens behind.
                if c["t"] == "press" {
                    return crate::browser::note_press(&tab_id);
                }
                if !from_top {
                    return;
                }
                if c["t"] == "key" {
                    if let Some(key) = c["key"].as_str().filter(|k| c["n"] == nonce.as_str() && (crate::browser::PAGE_CHORDS.contains(k) || *k == crate::browser::UNDO_CHORD || *k == crate::browser::KEY_UP)) {
                        crate::browser::emit_key(&handle, &tab_id, key);
                    }
                    return;
                }
                match c["t"].as_str() {
                    Some("paint") => return crate::browser::mark_painted(&handle, &tab_id),
                    Some("pagedown") => return crate::browser::emit_page_down(&handle, &tab_id),
                    Some("pagescroll") => return crate::browser::emit_page_scroll(&handle, &tab_id),
                    // Carries the nonce, as a chord does: a page that found the binding cannot claim the window by saying it is full screen.
                    Some("fullscreen") if c["n"] == nonce.as_str() => return crate::browser::emit_page_fullscreen(&handle, &tab_id, c["on"].as_bool().unwrap_or(false)),
                    Some("form") => {
                        PAGES.lock().unwrap_or_else(|e| e.into_inner()).entry(tab_id.clone()).or_default().password_shown = c["password"].as_bool().unwrap_or(false);
                        return;
                    }
                    // The submitted form went away without a navigation (a single-page sign-in moved on).
                    Some("login_done") => return offer(&handle, &tab_id),
                    _ => {}
                }
                if c["t"] == "passkey" {
                    return crate::passkey::asked(&handle, &tab_id, &name, &c);
                }
                if c["t"] == "passkey_done" {
                    return crate::passkey::done(&handle, &tab_id);
                }
                if c["t"] == "audio" {
                    crate::browser::emit_audio(&handle, &tab_id, c["playing"].as_bool().unwrap_or(false));
                    return;
                }
                let Some(host) = crate::browser::top_host(&handle, &tab_id) else { return };
                let (claimed, username, password) = (text(&c, "host"), text(&c, "username"), text(&c, "password"));
                if claimed != host || password.is_empty() {
                    return;
                }
                let change = c["change"].as_bool().unwrap_or(false);
                handle.state::<crate::browser::BrowserState>().logins.lock().unwrap().insert(tab_id, CapturedLogin { host, username, password, change, navigated: false, offered: false });
            }
            _ => {}
        }
    });
    if registered.is_err() {
        return;
    }
    for (method, params) in [("Page.enable", serde_json::json!({})), ("Runtime.enable", serde_json::json!({})), ("Runtime.addBinding", serde_json::json!({ "name": binding }))] {
        if let Err(e) = crate::sync::cdp(wv, method, params).await {
            crate::logutil::emit_with("warn", &format!("save-login capture is off for this tab: {e}"), Some("login_capture_off"));
            return;
        }
    }
    // A page already loading when the listener began has announced its top frame already.
    if let Ok(raw) = crate::sync::cdp(wv, "Page.getFrameTree", serde_json::json!({})).await {
        if let Some(id) = serde_json::from_slice::<Value>(&raw).ok().and_then(|v| v["frameTree"]["frame"]["id"].as_str().map(str::to_string)) {
            known_frames.lock().unwrap().top.get_or_insert(id);
        }
    }
}

/// Which of `items` (Chaavi login ids React found for the submitted site and username) holds the password the tab's page submitted, if any. The item this
/// tab was last filled from is told by the digest kept at fill time; any other is read from Chaavi (which records it as used by Thaali).
#[tauri::command]
pub async fn browser_login_matches(app: AppHandle, tab: String, items: Vec<String>) -> Result<Option<String>, String> {
    let submitted = app.state::<crate::browser::BrowserState>().logins.lock().unwrap().get(&tab).map(|c| digest(&c.password)).ok_or("no_pending_login: there is no login to compare")?;
    let filled = PAGES.lock().unwrap_or_else(|e| e.into_inner()).get(&tab).and_then(|p| p.filled.clone());
    if let Some((item, fill)) = &filled {
        if items.contains(item) && *fill == submitted {
            return Ok(Some(item.clone()));
        }
    }
    for item in items.iter().filter(|i| filled.as_ref().is_none_or(|(f, _)| f != *i)) {
        let stored = chaavi_post(&app, &format!("/v1/items/{}/login", urlencode(item))).await?;
        if digest(&text(&stored, "password")) == submitted {
            return Ok(Some(item.clone()));
        }
    }
    Ok(None)
}

async fn chaavi_send(app: &AppHandle, method: reqwest::Method, path: &str, body: &Value) -> Result<(), String> {
    let _ = rustls::crypto::ring::default_provider().install_default();
    let response = reqwest::Client::new()
        .request(method, proxy_url(app, path)?)
        .header("X-Dadi-Actor", "thaali")
        .json(body)
        .timeout(std::time::Duration::from_secs(8))
        .send()
        .await
        .map_err(|e| format!("chaavi_unreachable: {e}"))?;
    let status = response.status();
    if status.is_success() {
        return Ok(());
    }
    // Chaavi answers `{ error: { type, message } }`; its type is passed on (`vault_locked`, `not_found`, ...).
    let code = response.json::<Value>().await.ok().and_then(|v| v["error"]["type"].as_str().map(str::to_string)).unwrap_or_else(|| "chaavi_error".into());
    Err(format!("{code}: Chaavi answered {status}"))
}

/// Saves the login the tab's page submitted: as a new Chaavi item named for the site, or, given `item`, as that item's new password (Chaavi keeps the old one
/// in the item's password history). The username is set on the item only when it had none. The capture is kept when the write fails, so it can be tried again.
#[tauri::command]
pub async fn browser_save_login(app: AppHandle, tab: String, item: Option<String>, set_username: Option<bool>) -> Result<(), String> {
    let (host, username, password) = app.state::<crate::browser::BrowserState>().logins.lock().unwrap().get(&tab).map(|c| (c.host.clone(), c.username.clone(), c.password.clone())).ok_or("no_pending_login: there is no login to save")?;
    match &item {
        Some(id) => {
            let mut login = serde_json::json!({ "password": password });
            if set_username.unwrap_or(false) && !username.is_empty() {
                login["username"] = Value::String(username);
            }
            chaavi_send(&app, reqwest::Method::PATCH, &format!("/v1/items/{}", urlencode(id)), &serde_json::json!({ "login": login })).await?;
        }
        None => {
            let body = serde_json::json!({"type": "login", "name": host, "login": {"username": username, "password": password, "uris": [{"uri": format!("https://{host}")}]}});
            chaavi_send(&app, reqwest::Method::POST, "/v1/items", &body).await?;
        }
    }
    app.state::<crate::browser::BrowserState>().logins.lock().unwrap().remove(&tab);
    Ok(())
}

/// Drops the login the tab's page submitted without saving it.
#[tauri::command]
pub fn browser_drop_login(state: State<'_, crate::browser::BrowserState>, tab: String) {
    state.logins.lock().unwrap().remove(&tab);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn page_script_fills_every_placeholder_and_leaves_values_alone() {
        let values = serde_json::json!({ "password": "__HOST__ __TYPE__ __CUSTOM__" });
        let script = page_script(Some("example.test"), Some("login"), &values, &["Member id".to_string()]);
        assert!(script.contains(r#""password":"__HOST__ __TYPE__ __CUSTOM__""#));
        assert!(script.contains(r#"["Member id"]"#));
        let survey = page_script(None, None, &Value::Null, &[]);
        for placeholder in ["(__LOGIN_FORM__)", "__HOST__", "__TYPE__", "__CUSTOM__", "__VALUES__"] {
            assert!(!survey.contains(placeholder), "{placeholder} is left in the script");
        }
    }

    #[test]
    fn the_bank_pin_and_private_key_are_never_read_for_a_page() {
        assert!(REVEALED.iter().all(|(_, secret, _)| !["pin", "privateKey", "password", "totp", "number", "code"].contains(secret)));
    }
}
