//! Chaavi's passkeys for local pages. A page's WebAuthn request waits in the page (`login_capture.js`) while React asks the person. Both
//! kinds of request are answered by a virtual authenticator of the engine (DevTools `WebAuthn`) that exists for that one request, so the
//! engine checks the page's origin against the passkey's site and builds the answer itself:
//!
//! - a sign-in: the passkey they choose is read from Chaavi here, in the Thaali process, and loaded into the authenticator;
//! - a new passkey: the authenticator makes the key, the engine reports it here, and it is kept in Chaavi (`POST /v1/passkeys`) before the
//!   page is given its answer. A passkey Chaavi did not keep is never handed to the site: the page's request fails instead.
//!
//! The key never reaches React, a log or the page, and the authenticator is taken away as soon as the request ends, the page moves on or
//! the tab goes.
//!
//! This is the one passkey source an ad hoc signed build can have: iCloud Keychain needs an entitlement Apple grants, and the engine as
//! embedded draws no prompt for a security key or a phone.

use serde::Deserialize;
use serde_json::{json, Value};
use tauri::AppHandle;

/// What the waiting request is for.
enum Wanted {
    /// A sign-in. The credential ids the site accepts (standard base64, as Chaavi lists them); empty when it accepts any passkey of the site.
    SignIn { allow: Vec<String> },
    /// A new passkey for the account the site names.
    New { rp_name: String, user_name: String, user_display_name: String },
}

/// The request waiting in a page: its id there, and the page's DevTools binding, which names the event it listens on for answers.
#[derive(Clone)]
struct Waiting {
    request: String,
    binding: String,
}

/// A page's request that is waiting for an answer.
struct Asked {
    page: Waiting,
    rp_id: String,
    wanted: Wanted,
}

/// Where a new passkey is kept: on a Chaavi login that holds none, or on a new login of this name.
#[derive(Deserialize)]
#[serde(tag = "to", rename_all = "snake_case")]
pub enum Keep {
    Item { item: String },
    New { name: String },
    /// Chaavi already holds a passkey the site excluded: the page is told the account has one, as an authenticator would say.
    Held,
    Refuse,
}

/// A new passkey the engine was asked to make and has not reported yet.
struct Making {
    asked: Asked,
    keep: Keep,
    /// Ends `browser_passkey_make`: the passkey was kept, or why it was not.
    kept: tokio::sync::oneshot::Sender<Result<(), String>>,
}

#[derive(Default)]
struct TabPasskeys {
    asked: Option<Asked>,
    /// The virtual authenticator answering the request.
    authenticator: Option<String>,
    making: Option<Making>,
}

static TABS: std::sync::LazyLock<std::sync::Mutex<std::collections::HashMap<String, TabPasskeys>>> = std::sync::LazyLock::new(Default::default);

/// How long a loaded passkey may stay in the engine when the page never reports the end of its request.
const HELD_FOR: std::time::Duration = std::time::Duration::from_secs(120);

/// How long the engine is given to make a passkey once the page's request was let through.
const MADE_WITHIN: std::time::Duration = std::time::Duration::from_secs(60);

fn tabs() -> std::sync::MutexGuard<'static, std::collections::HashMap<String, TabPasskeys>> {
    TABS.lock().unwrap_or_else(|e| e.into_inner())
}

/// Whether a page on `host` may ask for a passkey of `rp_id`: the site itself or a parent domain of it. The engine applies the full rule
/// (public suffixes, related origins) when it answers; this only keeps a request for some other site from being asked about at all.
fn covers(host: &str, rp_id: &str) -> bool {
    !rp_id.is_empty() && (host == rp_id || host.ends_with(&format!(".{rp_id}")))
}

/// Tells the waiting request in the page how one of its two waits ended. `go`: the engine is ready and the request goes on to it
/// (`proceed`), or it fails, as a refused request does or with `error` (a DOMException name). `saved`, for a new passkey only: Chaavi
/// keeps the passkey and the page gets it, or it does not and the request fails.
async fn answer(app: &AppHandle, tab: &str, asked: &Waiting, stage: &str, proceed: bool, error: Option<&str>) {
    let detail = json!({ "id": asked.request, "stage": stage, "proceed": proceed, "error": error });
    let script = format!("window.dispatchEvent(new CustomEvent({}, {{ detail: {detail} }})); 0", json!(format!("{}:passkey", asked.binding)));
    if let Err(e) = crate::browser::browser_eval(app.clone(), tab.to_string(), script).await {
        crate::logutil::emit_with("warn", &format!("passkey answer did not reach the page: {e}"), Some("passkey_answer_lost"));
    }
}

/// The top page of `tab` asked for a passkey (`c` is what `login_capture.js` sent): a sign-in, or a new one. A request for a site this
/// page may speak for is kept and React is told, to ask the person.
pub(crate) fn asked(app: &AppHandle, tab: &str, binding: &str, c: &Value) {
    let text = |key: &str| c[key].as_str().unwrap_or_default().to_string();
    let ids = |key: &str| -> Vec<String> { c[key].as_array().map(|a| a.iter().filter_map(|v| v.as_str().map(str::to_string)).collect()).unwrap_or_default() };
    let (op, request, rp_id) = (text("op"), text("id"), text("rp"));
    if (op != "get" && op != "create") || request.is_empty() {
        return;
    }
    // A request that will never be asked about (another site's, or one the page made a newer request over) is refused now.
    let refuse = |asked: Asked| {
        let (app, tab) = (app.clone(), tab.to_string());
        tauri::async_runtime::spawn(async move { answer(&app, &tab, &asked.page, "go", false, None).await });
    };
    let wanted = if op == "get" { Wanted::SignIn { allow: ids("allow") } } else { Wanted::New { rp_name: text("rp_name"), user_name: text("user"), user_display_name: text("display") } };
    let now = Asked { page: Waiting { request: request.clone(), binding: binding.to_string() }, rp_id: rp_id.clone(), wanted };
    let host = crate::browser::top_host(app, tab).unwrap_or_default();
    if !covers(&host, &rp_id) {
        crate::logutil::emit_with("warn", "a page asked for a passkey of a site it is not on; refused", Some("passkey_other_site"));
        return refuse(now);
    }
    let user_name = text("user");
    let before = tabs().entry(tab.to_string()).or_default().asked.replace(now);
    if let Some(before) = before {
        refuse(before);
    }
    crate::browser::emit_passkey(app, tab, &op, &rp_id, ids("allow"), ids("exclude"), &user_name, &request);
}

/// Takes the tab's virtual authenticator away, if it has one, and gives WebAuthn back to the engine's own handling.
async fn unload(app: &AppHandle, tab: &str) {
    let Some(authenticator) = tabs().get_mut(tab).and_then(|t| t.authenticator.take()) else { return };
    let Ok(wv) = crate::browser::page(app, tab) else { return };
    for (method, params) in [("WebAuthn.removeVirtualAuthenticator", json!({ "authenticatorId": authenticator })), ("WebAuthn.disable", json!({}))] {
        if let Err(e) = crate::sync::cdp(&wv, method, params).await {
            crate::logutil::emit_with("warn", &format!("passkey unload: {e}"), Some("passkey_unload_failed"));
        }
    }
}

/// Ends a passkey that was being made and never came: `browser_passkey_make` answers with `why`.
fn not_made(tab: &str, why: &str) {
    if let Some(making) = tabs().get_mut(tab).and_then(|t| t.making.take()) {
        let _ = making.kept.send(Err(why.to_string()));
    }
}

/// The page's request ended (answered, refused, failed or aborted): the authenticator leaves the engine, with any key in it.
pub(crate) fn done(app: &AppHandle, tab: &str) {
    not_made(tab, "passkey_not_made: the site's request ended without a passkey");
    let (app, tab) = (app.clone(), tab.to_string());
    tauri::async_runtime::spawn(async move { unload(&app, &tab).await });
}

/// The tab's top page moved on: a request the old page was waiting on is over, and React is told to stop asking.
pub(crate) fn navigated(app: &AppHandle, tab: &str) {
    let had = tabs().get_mut(tab).is_some_and(|t| t.asked.take().is_some());
    if had {
        crate::browser::emit_passkey_ended(app, tab);
    }
    done(app, tab);
}

/// Forgets what was kept about a tab's passkey requests, when the tab goes (its engine state goes with its page).
pub(crate) fn forget(tab: &str) {
    not_made(tab, "passkey_not_made: the tab closed");
    tabs().remove(tab);
}

/// Removes the key and the credential id from an engine error before it is shown or logged.
fn scrub(message: String, secrets: &[&str]) -> String {
    secrets.iter().filter(|s| !s.is_empty()).fold(message, |m, s| m.replace(s, "***"))
}

/// One DevTools call on the tab's page, its error free of `secrets`.
async fn cdp(wv: &tauri::Webview, method: &str, params: Value, secrets: &[&str]) -> Result<Vec<u8>, String> {
    crate::sync::cdp(wv, method, params).await.map_err(|e| format!("passkey_engine: {}", scrub(e, secrets)))
}

/// Puts a new, empty virtual authenticator on the tab's page (replacing any it had) and remembers it. It answers as a platform
/// authenticator that has verified its user, which is what the owner check before every answer (`confirmOwner`) states, and says its
/// passkeys are backed up, which a passkey kept in a vault is and which a site compares between making a passkey and each sign-in.
async fn authenticator(app: &AppHandle, tab: &str, wv: &tauri::Webview) -> Result<String, String> {
    unload(app, tab).await;
    cdp(wv, "WebAuthn.enable", json!({ "enableUI": false }), &[]).await?;
    let options = json!({ "protocol": "ctap2", "transport": "internal", "hasResidentKey": true, "hasUserVerification": true, "isUserVerified": true, "automaticPresenceSimulation": true, "defaultBackupEligibility": true, "defaultBackupState": true });
    let added = cdp(wv, "WebAuthn.addVirtualAuthenticator", json!({ "options": options }), &[]).await.and_then(|raw| {
        serde_json::from_slice::<Value>(&raw).ok().and_then(|v| v["authenticatorId"].as_str().map(str::to_string)).ok_or_else(|| "passkey_engine: the engine made no authenticator".to_string())
    });
    match added {
        Ok(id) => {
            tabs().entry(tab.to_string()).or_default().authenticator = Some(id.clone());
            let (app, tab, held) = (app.clone(), tab.to_string(), id.clone());
            tauri::async_runtime::spawn(async move {
                tokio::time::sleep(HELD_FOR).await;
                if tabs().get(&tab).is_some_and(|t| t.authenticator.as_deref() == Some(held.as_str())) {
                    unload(&app, &tab).await;
                }
            });
            Ok(id)
        }
        Err(e) => {
            let _ = cdp(wv, "WebAuthn.disable", json!({}), &[]).await;
            Err(e)
        }
    }
}

/// Reads `item`'s passkey from Chaavi (which records the use) and loads it into a new virtual authenticator on the tab's page.
async fn load(app: &AppHandle, tab: &str, item: &str, asked: &Asked, allow: &[String]) -> Result<(), String> {
    let key = crate::chaavi_fill::chaavi_post(app, &format!("/v1/items/{}/passkey", crate::chaavi_fill::urlencode(item))).await?;
    let field = |name: &str| key[name].as_str().unwrap_or_default();
    let (credential_id, private_key) = (field("credentialId"), field("privateKey"));
    if field("rpId") != asked.rp_id || credential_id.is_empty() || private_key.is_empty() {
        return Err(format!("passkey_mismatch: that passkey is not for {}", asked.rp_id));
    }
    if !allow.is_empty() && !allow.iter().any(|id| id == credential_id) {
        return Err("passkey_mismatch: the site did not ask for that passkey".into());
    }
    // A passkey made by a Bitwarden client keeps no count: it is 0, every client signs 0, and `signCount: -1` is the engine's word for
    // that. A passkey made here counts from 1 (the engine's authenticator does), and Chaavi advances the stored count as it serves the
    // key (`counted`), to the count the engine signs next.
    let sign_count = match (key["signCount"].as_i64(), key["counted"].as_bool()) {
        (Some(0), _) => -1,
        (Some(count), Some(true)) if count > 0 => count,
        // BRIDGE: a Chaavi from before `counted` does not record the use, and signing a stale count would get the passkey refused
        // elsewhere later. Delete this arm once the box's Chaavi serves `counted` (the arm above then takes every count above 0).
        _ => return Err("passkey_counter: this passkey counts its uses, and the box's Chaavi is too old to record one; update Chaavi".into()),
    };
    let wv = crate::browser::page(app, tab)?;
    let authenticator = authenticator(app, tab, &wv).await?;
    let mut credential = json!({ "credentialId": credential_id, "isResidentCredential": key["resident"].as_bool().unwrap_or(false), "rpId": asked.rp_id, "privateKey": private_key, "signCount": sign_count, "backupEligibility": true, "backupState": true });
    if !field("userHandle").is_empty() {
        credential["userHandle"] = json!(field("userHandle"));
    }
    if let Err(e) = cdp(&wv, "WebAuthn.addCredential", json!({ "authenticatorId": authenticator, "credential": credential }), &[private_key, credential_id]).await {
        unload(app, tab).await;
        return Err(e);
    }
    Ok(())
}

/// Takes the tab's waiting request `request`, if it is still the one waiting.
fn take_asked(tab: &str, request: &str) -> Result<Asked, String> {
    let asked = tabs().get_mut(tab).and_then(|t| if t.asked.as_ref().is_some_and(|a| a.page.request == request) { t.asked.take() } else { None });
    asked.ok_or_else(|| "no_pending_passkey: the page is no longer asking for a passkey".to_string())
}

/// Answers the passkey sign-in `request` that `tab`'s page is waiting on: with the passkey of the Chaavi login `item`, or, given none, by
/// refusing it so the site offers its other ways to sign in. A passkey that cannot be loaded refuses the request too, and says why.
#[tauri::command]
pub async fn browser_passkey(app: AppHandle, tab: String, request: String, item: Option<String>) -> Result<(), String> {
    let asked = take_asked(&tab, &request)?;
    let loaded = match (&item, &asked.wanted) {
        (Some(item), Wanted::SignIn { allow }) => load(&app, &tab, item, &asked, allow).await,
        (Some(_), Wanted::New { .. }) => Err("invalid_request: the page asked for a new passkey, not a sign-in".into()),
        (None, _) => Ok(()),
    };
    answer(&app, &tab, &asked.page, "go", item.is_some() && loaded.is_ok(), None).await;
    loaded
}

/// Sends a passkey the engine made to Chaavi, to keep on a login or as a new one. Chaavi answers 201 with the item.
async fn keep_in_chaavi(app: &AppHandle, body: &Value) -> Result<(), String> {
    let _ = rustls::crypto::ring::default_provider().install_default();
    let response = reqwest::Client::new()
        .post(crate::chaavi_fill::proxy_url(app, "/v1/passkeys")?)
        .header("X-Dadi-Actor", "thaali")
        .json(body)
        .timeout(std::time::Duration::from_secs(8))
        .send()
        .await
        .map_err(|e| format!("chaavi_unreachable: {}", e.without_url()))?;
    let status = response.status();
    if status.is_success() {
        return Ok(());
    }
    // Chaavi answers `{ error: { type, message } }`; a 404 without one is a Chaavi from before this route.
    match response.json::<Value>().await.ok().and_then(|v| v["error"]["type"].as_str().map(str::to_string)) {
        Some(code) => Err(format!("{code}: Chaavi answered {status}")),
        None if status == reqwest::StatusCode::NOT_FOUND => Err("chaavi_outdated: the box's Chaavi cannot keep a new passkey yet; update Chaavi".into()),
        None => Err(format!("chaavi_error: Chaavi answered {status}")),
    }
}

/// The engine made a credential on `tab`'s page (`WebAuthn.credentialAdded`). When it is the passkey this tab is making, it is kept in
/// Chaavi and only then is the page given its answer; a passkey that was not kept fails the page's request, so the site registers nothing.
pub(crate) fn made(app: &AppHandle, tab: &str, event: &Value) {
    let ours = tabs().get(tab).is_some_and(|t| t.authenticator.as_deref() == event["authenticatorId"].as_str() && t.authenticator.is_some());
    let Some(making) = (if ours { tabs().get_mut(tab).and_then(|t| t.making.take()) } else { None }) else { return };
    let credential = event["credential"].clone();
    let (app, tab) = (app.clone(), tab.to_string());
    tauri::async_runtime::spawn(async move {
        let text = |name: &str| credential[name].as_str().unwrap_or_default();
        let Wanted::New { rp_name, user_name, user_display_name } = &making.asked.wanted else { return };
        let mut body = json!({
            "credentialId": text("credentialId"), "rpId": text("rpId"), "rpName": rp_name, "privateKey": text("privateKey"), "userHandle": text("userHandle"),
            "userName": user_name, "userDisplayName": user_display_name, "signCount": credential["signCount"], "resident": credential["isResidentCredential"],
        });
        match &making.keep {
            Keep::Item { item } => body["item"] = json!(item),
            Keep::New { name } => body["name"] = json!(name),
            Keep::Held | Keep::Refuse => {}
        }
        let kept = if text("rpId") != making.asked.rp_id || text("privateKey").is_empty() {
            Err(format!("passkey_mismatch: the engine made a passkey that is not for {}", making.asked.rp_id))
        } else {
            keep_in_chaavi(&app, &body).await.map_err(|e| scrub(e, &[text("privateKey")]))
        };
        answer(&app, &tab, &making.asked.page, "saved", kept.is_ok(), None).await;
        let _ = making.kept.send(kept);
    });
}

/// Answers the request for a new passkey that `tab`'s page is waiting on. `keep` names where it goes: the engine then makes the key, it is
/// kept in Chaavi, and the page gets its answer; this resolves once Chaavi has it. It rejects, and the page's request fails, when the
/// passkey was not made or not kept. `held` and `refuse` fail the page's request at once: with "this account has a passkey already", or as
/// a dismissed prompt does.
#[tauri::command]
pub async fn browser_passkey_make(app: AppHandle, tab: String, request: String, keep: Keep) -> Result<(), String> {
    let asked = take_asked(&tab, &request)?;
    if !matches!(asked.wanted, Wanted::New { .. }) {
        answer(&app, &tab, &asked.page, "go", false, None).await;
        return Err("invalid_request: the page asked for a sign-in, not a new passkey".into());
    }
    if let Keep::Held | Keep::Refuse = keep {
        answer(&app, &tab, &asked.page, "go", false, matches!(keep, Keep::Held).then_some("InvalidStateError")).await;
        return Ok(());
    }
    let ready = match crate::browser::page(&app, &tab) {
        Ok(wv) => authenticator(&app, &tab, &wv).await,
        Err(e) => Err(e),
    };
    if let Err(e) = ready {
        answer(&app, &tab, &asked.page, "go", false, None).await;
        return Err(e);
    }
    let (kept, wait) = tokio::sync::oneshot::channel();
    let go = asked.page.clone();
    tabs().entry(tab.clone()).or_default().making = Some(Making { asked, keep, kept });
    answer(&app, &tab, &go, "go", true, None).await;
    match tokio::time::timeout(MADE_WITHIN, wait).await {
        Ok(Ok(kept)) => kept,
        Ok(Err(_)) => Err("passkey_not_made: the tab closed".into()),
        Err(_) => {
            // The engine never reported a passkey. If the page is still waiting to hear it was kept, it hears no.
            not_made(&tab, "passkey_not_made: the engine made no passkey in time");
            answer(&app, &tab, &go, "saved", false, None).await;
            unload(&app, &tab).await;
            Err("passkey_not_made: the engine made no passkey in time".into())
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_page_speaks_for_its_own_site_and_parents_only() {
        assert!(covers("github.com", "github.com"));
        assert!(covers("login.example.co.uk", "example.co.uk"));
        assert!(!covers("github.com.evil.test", "github.com"));
        assert!(!covers("notgithub.com", "github.com"));
        assert!(!covers("github.com", "login.github.com"));
        assert!(!covers("github.com", ""));
    }

    #[test]
    fn engine_errors_lose_their_secrets() {
        assert_eq!(scrub("bad key AQID for id Zm9v".into(), &["AQID", "Zm9v", ""]), "bad key *** for id ***");
    }

    #[test]
    fn where_a_new_passkey_goes_is_read_from_the_answer() {
        let keep = |v: Value| serde_json::from_value::<Keep>(v).ok();
        assert!(matches!(keep(json!({ "to": "item", "item": "a" })), Some(Keep::Item { item }) if item == "a"));
        assert!(matches!(keep(json!({ "to": "new", "name": "example.test" })), Some(Keep::New { name }) if name == "example.test"));
        assert!(matches!(keep(json!({ "to": "held" })), Some(Keep::Held)));
        assert!(matches!(keep(json!({ "to": "refuse" })), Some(Keep::Refuse)));
        assert!(keep(json!({ "to": "item" })).is_none());
    }
}
