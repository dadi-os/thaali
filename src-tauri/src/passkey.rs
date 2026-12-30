//! Chaavi's passkeys for local pages. A page's WebAuthn request waits in the page (`login_capture.js`) while React asks the person; the passkey
//! they choose is read from Chaavi here, in the Thaali process, and loaded into a virtual authenticator of the engine (DevTools `WebAuthn`) for
//! that one request, so the engine checks the page's origin against the passkey's site and builds the answer itself. The key never reaches
//! React, a log or the page, and the authenticator is taken away as soon as the request ends, the page moves on or the tab goes.
//!
//! This is the one passkey source an ad hoc signed build can have: iCloud Keychain needs an entitlement Apple grants, and the engine as
//! embedded draws no prompt for a security key or a phone.

use serde_json::{json, Value};
use tauri::AppHandle;

/// A page's request that is waiting for an answer.
struct Asked {
    request: String,
    rp_id: String,
    /// The credential ids the site accepts (standard base64, as Chaavi lists them); empty when it accepts any passkey of the site.
    allow: Vec<String>,
    /// The page's DevTools binding, which names the event its waiting request listens for.
    binding: String,
}

#[derive(Default)]
struct TabPasskeys {
    asked: Option<Asked>,
    /// The virtual authenticator holding a passkey for the request being answered.
    authenticator: Option<String>,
}

static TABS: std::sync::LazyLock<std::sync::Mutex<std::collections::HashMap<String, TabPasskeys>>> = std::sync::LazyLock::new(Default::default);

/// How long a loaded passkey may stay in the engine when the page never reports the end of its request.
const HELD_FOR: std::time::Duration = std::time::Duration::from_secs(120);

fn tabs() -> std::sync::MutexGuard<'static, std::collections::HashMap<String, TabPasskeys>> {
    TABS.lock().unwrap_or_else(|e| e.into_inner())
}

/// Whether a page on `host` may ask for a passkey of `rp_id`: the site itself or a parent domain of it. The engine applies the full rule
/// (public suffixes, related origins) when it answers; this only keeps a request for some other site from being asked about at all.
fn covers(host: &str, rp_id: &str) -> bool {
    !rp_id.is_empty() && (host == rp_id || host.ends_with(&format!(".{rp_id}")))
}

/// Tells the waiting request in the page to go on (`proceed`: the engine now holds the passkey) or to fail as a refused request does.
async fn answer(app: &AppHandle, tab: &str, binding: &str, request: &str, proceed: bool) {
    let detail = json!({ "id": request, "proceed": proceed });
    let script = format!("window.dispatchEvent(new CustomEvent({}, {{ detail: {detail} }})); 0", json!(format!("{binding}:passkey")));
    if let Err(e) = crate::browser::browser_eval(app.clone(), tab.to_string(), script).await {
        crate::logutil::emit_with("warn", &format!("passkey answer did not reach the page: {e}"), Some("passkey_answer_lost"));
    }
}

/// The top page of `tab` asked for a passkey (`c` is what `login_capture.js` sent). Making one is refused by the page itself, since Chaavi
/// cannot store it; a sign-in for a site this page may speak for is kept and React is told, to ask the person.
pub(crate) fn asked(app: &AppHandle, tab: &str, binding: &str, c: &Value) {
    let text = |key: &str| c[key].as_str().unwrap_or_default().to_string();
    let (op, request, rp_id) = (text("op"), text("id"), text("rp"));
    if op == "create" {
        return crate::browser::emit_passkey(app, tab, "create", &rp_id, Vec::new(), "");
    }
    if op != "get" || request.is_empty() {
        return;
    }
    // A request that will never be asked about (another site's, or one the page made a newer request over) is refused now.
    let refuse = |request: String| {
        let (app, tab, binding) = (app.clone(), tab.to_string(), binding.to_string());
        tauri::async_runtime::spawn(async move { answer(&app, &tab, &binding, &request, false).await });
    };
    let host = crate::browser::top_host(app, tab).unwrap_or_default();
    if !covers(&host, &rp_id) {
        crate::logutil::emit_with("warn", "a page asked for a passkey of a site it is not on; refused", Some("passkey_other_site"));
        return refuse(request);
    }
    let allow: Vec<String> = c["allow"].as_array().map(|a| a.iter().filter_map(|v| v.as_str().map(str::to_string)).collect()).unwrap_or_default();
    let before = tabs().entry(tab.to_string()).or_default().asked.replace(Asked { request: request.clone(), rp_id: rp_id.clone(), allow: allow.clone(), binding: binding.to_string() });
    if let Some(before) = before {
        refuse(before.request);
    }
    crate::browser::emit_passkey(app, tab, "get", &rp_id, allow, &request);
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

/// The page's request ended (answered, refused or aborted): the passkey leaves the engine.
pub(crate) fn done(app: &AppHandle, tab: &str) {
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
    tabs().remove(tab);
}

/// Removes the key and the credential id from an engine error before it is shown or logged.
fn scrub(message: String, secrets: &[&str]) -> String {
    secrets.iter().filter(|s| !s.is_empty()).fold(message, |m, s| m.replace(s, "***"))
}

/// Reads `item`'s passkey from Chaavi (which records the use) and loads it into a new virtual authenticator on the tab's page.
async fn load(app: &AppHandle, tab: &str, item: &str, asked: &Asked) -> Result<(), String> {
    let key = crate::chaavi_fill::chaavi_post(app, &format!("/v1/items/{}/passkey", crate::chaavi_fill::urlencode(item))).await?;
    let field = |name: &str| key[name].as_str().unwrap_or_default();
    let (credential_id, private_key) = (field("credentialId"), field("privateKey"));
    if field("rpId") != asked.rp_id || credential_id.is_empty() || private_key.is_empty() {
        return Err(format!("passkey_mismatch: that passkey is not for {}", asked.rp_id));
    }
    if !asked.allow.is_empty() && !asked.allow.iter().any(|id| id == credential_id) {
        return Err("passkey_mismatch: the site did not ask for that passkey".into());
    }
    // A passkey made by a Bitwarden client keeps no use counter (it is 0 and every client signs 0). One that does count would have to be
    // counted on in Chaavi after each use, which Chaavi has no route for; signing a stale count would get it refused elsewhere later.
    if key["signCount"].as_u64() != Some(0) {
        return Err("passkey_counter: this passkey counts its uses, and Dadi cannot record a use in Chaavi yet".into());
    }
    let wv = crate::browser::page(app, tab)?;
    unload(app, tab).await;
    let cdp = |method: &'static str, params: Value| {
        let wv = wv.clone();
        async move { crate::sync::cdp(&wv, method, params).await.map_err(|e| format!("passkey_engine: {}", scrub(e, &[private_key, credential_id]))) }
    };
    cdp("WebAuthn.enable", json!({ "enableUI": false })).await?;
    // The owner of this computer was checked before the passkey was asked for (`confirmOwner`), which is what user verification states.
    let options = json!({ "protocol": "ctap2", "transport": "internal", "hasResidentKey": true, "hasUserVerification": true, "isUserVerified": true, "automaticPresenceSimulation": true, "defaultBackupEligibility": true, "defaultBackupState": true });
    let added = match cdp("WebAuthn.addVirtualAuthenticator", json!({ "options": options })).await {
        Ok(raw) => serde_json::from_slice::<Value>(&raw).ok().and_then(|v| v["authenticatorId"].as_str().map(str::to_string)),
        Err(e) => {
            let _ = cdp("WebAuthn.disable", json!({})).await;
            return Err(e);
        }
    };
    let Some(authenticator) = added else {
        let _ = cdp("WebAuthn.disable", json!({})).await;
        return Err("passkey_engine: the engine made no authenticator".into());
    };
    tabs().entry(tab.to_string()).or_default().authenticator = Some(authenticator.clone());
    // `signCount: -1` is the engine's word for a passkey without a counter: it signs 0, as the other clients of this passkey do. It is
    // marked as backed up, which a passkey kept in a vault is and which sites compare with what they saw when it was made.
    let mut credential = json!({ "credentialId": credential_id, "isResidentCredential": key["resident"].as_bool().unwrap_or(false), "rpId": asked.rp_id, "privateKey": private_key, "signCount": -1, "backupEligibility": true, "backupState": true });
    if !field("userHandle").is_empty() {
        credential["userHandle"] = json!(field("userHandle"));
    }
    if let Err(e) = cdp("WebAuthn.addCredential", json!({ "authenticatorId": authenticator, "credential": credential })).await {
        unload(app, tab).await;
        return Err(e);
    }
    let (app, tab) = (app.clone(), tab.to_string());
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(HELD_FOR).await;
        if tabs().get(&tab).is_some_and(|t| t.authenticator.as_deref() == Some(authenticator.as_str())) {
            unload(&app, &tab).await;
        }
    });
    Ok(())
}

/// Answers the passkey request `request` that `tab`'s page is waiting on: with the passkey of the Chaavi login `item`, or, given none, by
/// refusing it so the site offers its other ways to sign in. A passkey that cannot be loaded refuses the request too, and says why.
#[tauri::command]
pub async fn browser_passkey(app: AppHandle, tab: String, request: String, item: Option<String>) -> Result<(), String> {
    let asked = tabs().get_mut(&tab).and_then(|t| if t.asked.as_ref().is_some_and(|a| a.request == request) { t.asked.take() } else { None });
    let asked = asked.ok_or("no_pending_passkey: the page is no longer asking for a passkey")?;
    let loaded = match &item {
        Some(item) => load(&app, &tab, item, &asked).await,
        None => Ok(()),
    };
    answer(&app, &tab, &asked.binding, &request, item.is_some() && loaded.is_ok()).await;
    loaded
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
}
