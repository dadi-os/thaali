//! Chaavi fill for local pages. The secret is read from Chaavi here, in the Thaali process, and
//! written straight into the page by a script; React only ever names the item and the kind. The
//! values are never logged, never returned and never sent as an event: the command answers with
//! the names of the fields it filled.

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::{AppHandle, Manager, State};

use crate::net::MeshState;

const CHAAVI_HOST: &str = "chaavi.dadi";

#[derive(Deserialize, Debug, Clone, Copy)]
#[serde(rename_all = "snake_case")]
pub enum FillKind {
    Login,
    Card,
    Totp,
}

#[derive(Serialize)]
pub struct FillResult {
    pub filled: Vec<String>,
    pub skipped: Vec<String>,
}

/// The shared reading of a page's sign-in fields (`login_form.js`): the fill below, the page's form watcher and the save capture all use it.
pub(crate) const LOGIN_FORM: &str = include_str!("login_form.js");

/// The page-side half. It runs once, leaves no globals, refuses unless the page is still on `host`
/// (or a subdomain of it), and returns only field names. `secrets` is a flat object of strings, or null to ask which login
/// fields are there and still empty without filling anything. `auto` is a fill nobody asked for: it fills only a sign-in form
/// (never a sign-up or change form), only empty fields, nothing when a field already holds something else, and nothing when the
/// form posts to another site. No fill ever submits.
const PAGE_SCRIPT: &str = r#"(() => {
  const host = __HOST__, kind = __KIND__, secrets = __SECRETS__, auto = __AUTO__;
  const page = location.hostname;
  if (location.protocol !== "https:" && page !== "localhost" && page !== "127.0.0.1") return JSON.stringify({ error: "insecure_page" });
  if (page !== host && !page.endsWith("." + host)) return JSON.stringify({ error: "origin_changed" });
  const visible = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 4 && r.height > 4 && s.visibility !== "hidden" && s.display !== "none" && !el.disabled && !el.readOnly; };
  // The fields of the page, also in open shadow roots and in frames of the same origin (a frame of another origin is not reachable from here).
  const collect = (root, out) => {
    for (const el of root.querySelectorAll("input,select,textarea")) out.push(el);
    for (const el of root.querySelectorAll("*")) {
      if (el.shadowRoot) collect(el.shadowRoot, out);
      if (el.tagName === "IFRAME") { try { if (el.contentDocument) collect(el.contentDocument, out); } catch (e) { /* another origin */ } }
    }
    return out;
  };
  const token = (el) => (el.getAttribute("autocomplete") || "").toLowerCase().split(/\s+/);
  const hint = (el) => ((el.name || "") + " " + (el.id || "") + " " + (el.getAttribute("aria-label") || "") + " " + (el.placeholder || "")).toLowerCase();
  const set = (el, value) => {
    const win = el.ownerDocument.defaultView || window;
    const proto = el.tagName === "SELECT" ? win.HTMLSelectElement.prototype : el.tagName === "TEXTAREA" ? win.HTMLTextAreaElement.prototype : win.HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value").set.call(el, value);
    el.dispatchEvent(new win.Event("input", { bubbles: true, composed: true }));
    el.dispatchEvent(new win.Event("change", { bubbles: true, composed: true }));
  };
  const filled = [], skipped = [];
  const put = (name, el, value) => { if (el && value) { set(el, value); filled.push(name); } else { skipped.push(name); } };
  const text = (el) => el.tagName === "INPUT" && ["text", "email", "tel", "search", ""].includes((el.type || "").toLowerCase());
  if (kind === "login") {
    const form = (__LOGIN_FORM__)(document);
    const site = (h) => { const l = h.toLowerCase().split("."); return l.slice(l.length > 2 && l[l.length - 1].length === 2 && ["co", "com", "org", "net", "ac", "edu", "gov"].includes(l[l.length - 2]) ? -3 : -2).join("."); };
    if (auto && ((form.kind !== "login" && form.kind !== "username") || (form.action !== null && site(form.action) !== site(page)))) return JSON.stringify({ filled, skipped: ["form"] });
    const user = form.user && !form.user.readOnly ? form.user : null;
    const pw = form.password || (auto ? null : form.current || form.fresh[0] || null);
    if (secrets === null) return JSON.stringify({ empty: [["username", user], ["password", pw]].filter(([, el]) => el && el.value === "").map(([name]) => name) });
    if (auto) {
      // A field the person already typed in is theirs: a different value there means another account, and nothing is filled.
      if ((user && user.value !== "" && user.value !== secrets.username) || (pw && pw.value !== "" && pw.value !== secrets.password)) return JSON.stringify({ filled, skipped: ["typed"] });
      if (user && user.value === "") put("username", user, secrets.username);
      if (pw && pw.value === "") put("password", pw, secrets.password);
      return JSON.stringify({ filled, skipped });
    }
    put("username", user, secrets.username);
    put("password", pw, secrets.password);
    return JSON.stringify({ filled, skipped });
  }
  const inputs = collect(document, []).filter(visible);
  if (kind === "totp") {
    const code = inputs.find((el) => token(el).includes("one-time-code")) || inputs.find((el) => text(el) && /otp|code|token|verif/.test(hint(el)));
    put("code", code, secrets.code);
  } else if (kind === "card") {
    const by = (t, re) => inputs.find((el) => token(el).includes(t)) || inputs.find((el) => re.test(hint(el)));
    put("number", by("cc-number", /card.?num|cardnumber/), secrets.number);
    put("name", by("cc-name", /card.?holder|name.?on/), secrets.name);
    put("code", by("cc-csc", /cvv|cvc|csc|security.?code/), secrets.code);
    const month = by("cc-exp-month", /exp.*month|month/), year = by("cc-exp-year", /exp.*year|year/), both = by("cc-exp", /expir|exp.?date|mm.?\/?.?yy/);
    if (month && year) { put("month", month, secrets.month); put("year", year, secrets.year); }
    else if (both) { put("expiry", both, secrets.month + "/" + secrets.year.slice(-2)); }
  }
  return JSON.stringify({ filled, skipped });
})()"#;

/// The page script for one fill, with its placeholders filled in.
pub(crate) fn page_script(host: &str, kind: &str, secrets: &Value, auto: bool) -> Result<String, String> {
    Ok(PAGE_SCRIPT
        .replace("__LOGIN_FORM__", LOGIN_FORM)
        .replace("__HOST__", &serde_json::to_string(host).map_err(|e| e.to_string())?)
        .replace("__KIND__", &serde_json::to_string(kind).map_err(|e| e.to_string())?)
        .replace("__AUTO__", if auto { "true" } else { "false" })
        .replace("__SECRETS__", &secrets.to_string()))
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

/// The secrets one fill needs, as a flat object of strings, from the Chaavi route for `kind`.
async fn secrets(app: &AppHandle, item: &str, kind: FillKind) -> Result<Value, String> {
    let id = urlencode(item);
    Ok(match kind {
        FillKind::Login => {
            let v = chaavi_post(app, &format!("/v1/items/{id}/login")).await?;
            serde_json::json!({ "username": text(&v, "username"), "password": text(&v, "password") })
        }
        FillKind::Card => {
            let v = chaavi_post(app, &format!("/v1/items/{id}/card")).await?;
            serde_json::json!({ "number": text(&v, "number"), "name": text(&v, "cardholderName"), "code": text(&v, "code"), "month": text(&v, "expMonth"), "year": text(&v, "expYear") })
        }
        FillKind::Totp => {
            let v = chaavi_post(app, &format!("/v1/items/{id}/totp")).await?;
            serde_json::json!({ "code": text(&v, "code") })
        }
    })
}

pub(crate) fn urlencode(s: &str) -> String {
    s.bytes().map(|b| if b.is_ascii_alphanumeric() || b == b'-' || b == b'_' || b == b'.' { (b as char).to_string() } else { format!("%{b:02X}") }).collect()
}

/// Runs `script` in the tab's top document and reads back the JSON object it returned.
async fn run_page(app: &AppHandle, tab: &str, host: &str, script: String) -> Result<Value, String> {
    let answer = crate::browser::browser_eval(app.clone(), tab.to_string(), script).await?;
    // `answer` is the JSON-encoded string the script returned: names only.
    let inner: String = serde_json::from_str(&answer).map_err(|_| "fill_failed: the page gave no answer".to_string())?;
    let parsed: Value = serde_json::from_str(&inner).map_err(|_| "fill_failed: the page gave no answer".to_string())?;
    if let Some(error) = parsed.get("error").and_then(Value::as_str) {
        return Err(format!("{error}: the page is no longer on {host}"));
    }
    Ok(parsed)
}

fn names(parsed: &Value, key: &str) -> Vec<String> {
    parsed.get(key).and_then(Value::as_array).map(|a| a.iter().filter_map(|v| v.as_str().map(str::to_string)).collect()).unwrap_or_default()
}

/// Fills `item` into the lit tab `tab`, which must still be on `host` (or a subdomain). Never submits. `auto` is the fill a page's sign-in form gets by
/// itself: the page is first asked, without any secret, whether it has an empty username or password to fill, and Chaavi is read (and the use recorded)
/// only when it has; fields already holding something are never overwritten.
#[tauri::command]
pub async fn browser_fill(app: AppHandle, _mesh: State<'_, MeshState>, tab: String, item: String, kind: FillKind, host: String, auto: Option<bool>) -> Result<FillResult, String> {
    let auto = auto.unwrap_or(false) && matches!(kind, FillKind::Login);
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
    let kind_name = format!("{kind:?}").to_lowercase();
    if auto {
        let probe = run_page(&app, &tab, &host, page_script(&host, &kind_name, &Value::Null, true)?).await?;
        if names(&probe, "empty").is_empty() {
            return Ok(FillResult { filled: Vec::new(), skipped: names(&probe, "skipped") });
        }
    }
    let values = secrets(&app, &item, kind).await?;
    let parsed = run_page(&app, &tab, &host, page_script(&host, &kind_name, &values, auto)?).await?;
    let filled = names(&parsed, "filled");
    if matches!(kind, FillKind::Login) && filled.iter().any(|f| f == "password") {
        remember_fill(&tab, &item, text(&values, "password").as_str());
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
                    crate::browser::emit_login_form(&handle, &tab_id, "");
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
                    if let Some(key) = c["key"].as_str().filter(|k| c["n"] == nonce.as_str() && (crate::browser::PAGE_CHORDS.contains(k) || *k == crate::browser::UNDO_CHORD)) {
                        crate::browser::emit_key(&handle, &tab_id, key);
                    }
                    return;
                }
                match c["t"].as_str() {
                    Some("field") => return crate::browser::emit_field(&handle, &tab_id, &c),
                    Some("paint") => return crate::browser::mark_painted(&handle, &tab_id),
                    Some("pagedown") => return crate::browser::emit_page_down(&handle, &tab_id),
                    Some("field_blur") => return crate::browser::emit_field_blur(&handle, &tab_id),
                    Some("chipkey") => return crate::browser::emit_chip_key(&handle, &tab_id, c["key"].as_str().unwrap_or_default()),
                    // Carries the nonce, as a chord does: a page that found the binding cannot claim the window by saying it is full screen.
                    Some("fullscreen") if c["n"] == nonce.as_str() => return crate::browser::emit_page_fullscreen(&handle, &tab_id, c["on"].as_bool().unwrap_or(false)),
                    Some("form") => {
                        let form = c["form"].as_str().filter(|f| ["login", "username", "new"].contains(f)).unwrap_or_default();
                        PAGES.lock().unwrap_or_else(|e| e.into_inner()).entry(tab_id.clone()).or_default().password_shown = c["password"].as_bool().unwrap_or(false);
                        return crate::browser::emit_login_form(&handle, &tab_id, form);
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
