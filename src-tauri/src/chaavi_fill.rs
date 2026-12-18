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
  if (page !== host && !page.endsWith("." + host)) return JSON.stringify({ error: "origin_changed" });
  const visible = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 4 && r.height > 4 && s.visibility !== "hidden" && s.display !== "none" && !el.disabled && !el.readOnly; };
  const inputs = [...document.querySelectorAll("input,select,textarea")].filter(visible);
  const token = (el) => (el.getAttribute("autocomplete") || "").toLowerCase().split(/\s+/);
  const hint = (el) => ((el.name || "") + " " + (el.id || "") + " " + (el.getAttribute("aria-label") || "") + " " + (el.placeholder || "")).toLowerCase();
  const set = (el, value) => {
    const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value").set.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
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

fn proxy_url(app: &AppHandle, path: &str) -> Result<String, String> {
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
