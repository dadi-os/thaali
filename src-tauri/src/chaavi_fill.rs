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

/// The page-side half. It runs once, leaves no globals, refuses unless the page is still on `host`
/// (or a subdomain of it), and returns only field names. `secrets` is a flat object of strings.
const PAGE_SCRIPT: &str = r#"(() => {
  const host = __HOST__, kind = __KIND__, secrets = __SECRETS__;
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
  const inputs = collect(document, []).filter(visible);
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
    const pw = inputs.find((el) => el.type === "password");
    const before = pw ? inputs.filter((el) => text(el) && (el.compareDocumentPosition(pw) & Node.DOCUMENT_POSITION_FOLLOWING)) : inputs.filter(text);
    const user = before.find((el) => token(el).some((t) => t === "username" || t === "email")) || before[before.length - 1];
    put("username", user, secrets.username);
    put("password", pw, secrets.password);
  } else if (kind === "totp") {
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

async fn chaavi_post(app: &AppHandle, path: &str) -> Result<Value, String> {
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

fn urlencode(s: &str) -> String {
    s.bytes().map(|b| if b.is_ascii_alphanumeric() || b == b'-' || b == b'_' || b == b'.' { (b as char).to_string() } else { format!("%{b:02X}") }).collect()
}

/// Fills `item` into the lit tab `tab`, which must still be on `host` (or a subdomain). Never submits.
#[tauri::command]
pub async fn browser_fill(app: AppHandle, _mesh: State<'_, MeshState>, tab: String, item: String, kind: FillKind, host: String) -> Result<FillResult, String> {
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
    let values = secrets(&app, &item, kind).await?;
    let script = PAGE_SCRIPT
        .replace("__HOST__", &serde_json::to_string(&host).map_err(|e| e.to_string())?)
        .replace("__KIND__", &serde_json::to_string(&format!("{kind:?}").to_lowercase()).map_err(|e| e.to_string())?)
        .replace("__SECRETS__", &values.to_string());
    let answer = crate::browser::browser_eval(app, tab, script).await?;
    // `answer` is the JSON-encoded string the script returned: names only.
    let inner: String = serde_json::from_str(&answer).map_err(|_| "fill_failed: the page gave no answer".to_string())?;
    let parsed: Value = serde_json::from_str(&inner).map_err(|_| "fill_failed: the page gave no answer".to_string())?;
    if let Some(error) = parsed.get("error").and_then(Value::as_str) {
        return Err(format!("{error}: the page is no longer on {host}"));
    }
    let names = |key: &str| parsed.get(key).and_then(Value::as_array).map(|a| a.iter().filter_map(|v| v.as_str().map(str::to_string)).collect()).unwrap_or_default();
    Ok(FillResult { filled: names("filled"), skipped: names("skipped") })
}

/// The frames of one page: which is the top one, and which frame each script context belongs to.
#[derive(Default)]
struct Frames {
    top: Option<String>,
    contexts: std::collections::HashMap<i64, String>,
}

/// A login a page submitted. The password is held only here until it is saved or dropped.
pub struct CapturedLogin {
    pub host: String,
    pub username: String,
    password: String,
}

/// Listens on the page's DevTools binding for submitted logins. When Chaavi has none for this site and username, the tab is told to offer saving it.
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
            "Page.frameNavigated" if v["frame"]["parentId"].is_null() => frames.lock().unwrap().top = v["frame"]["id"].as_str().map(str::to_string),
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
                    _ => {}
                }
                if c["t"] == "passkey" {
                    crate::browser::emit_passkey(&handle, &tab_id);
                    return;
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
                let (handle, tab_id) = (handle.clone(), tab_id.clone());
                tauri::async_runtime::spawn(async move {
                    match known(&handle, &host, &username).await {
                        Ok(true) => {}
                        Ok(false) => {
                            handle.state::<crate::browser::BrowserState>().logins.lock().unwrap().insert(tab_id.clone(), CapturedLogin { host: host.clone(), username: username.clone(), password });
                            crate::browser::emit_login(&handle, &tab_id, host, username);
                        }
                        Err(e) => crate::logutil::emit_with("warn", &format!("save-login check: {e}"), Some(e.split(':').next().unwrap_or("chaavi_error"))),
                    }
                });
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

/// Whether Chaavi already holds a login for `host` with this username.
async fn known(app: &AppHandle, host: &str, username: &str) -> Result<bool, String> {
    let response = reqwest::Client::new()
        .get(proxy_url(app, &format!("/v1/items?type=login&uri={}", urlencode(&format!("https://{host}"))))?)
        .header("X-Dadi-Actor", "thaali")
        .timeout(std::time::Duration::from_secs(8))
        .send()
        .await
        .map_err(|e| format!("chaavi_unreachable: {e}"))?;
    if !response.status().is_success() {
        return Err(format!("chaavi_error: Chaavi answered {}", response.status()));
    }
    let v: Value = response.json().await.map_err(|_| "chaavi_error: unreadable item list".to_string())?;
    Ok(v["items"].as_array().is_some_and(|items| items.iter().any(|i| i["login"]["username"].as_str().unwrap_or_default() == username && i["login"]["uris"].as_array().is_some_and(|u| u.iter().any(|u| u["uri"].as_str().and_then(|u| tauri::Url::parse(u).ok()).and_then(|u| u.host_str().map(str::to_string)).as_deref() == Some(host))))))
}

/// Saves the login the tab's page submitted as a new Chaavi item named for the site.
#[tauri::command]
pub async fn browser_save_login(app: AppHandle, tab: String) -> Result<(), String> {
    let captured = app.state::<crate::browser::BrowserState>().logins.lock().unwrap().remove(&tab).ok_or("no_pending_login: there is no login to save")?;
    let body = serde_json::json!({"type": "login", "name": captured.host, "login": {"username": captured.username, "password": captured.password, "uris": [{"uri": format!("https://{}", captured.host)}]}});
    let response = reqwest::Client::new()
        .post(proxy_url(&app, "/v1/items")?)
        .header("X-Dadi-Actor", "thaali")
        .json(&body)
        .timeout(std::time::Duration::from_secs(8))
        .send()
        .await
        .map_err(|e| format!("chaavi_unreachable: {e}"))?;
    if !response.status().is_success() {
        return Err(format!("chaavi_error: Chaavi answered {}", response.status()));
    }
    Ok(())
}

/// Drops the login the tab's page submitted without saving it.
#[tauri::command]
pub fn browser_drop_login(state: State<'_, crate::browser::BrowserState>, tab: String) {
    state.logins.lock().unwrap().remove(&tab);
}
