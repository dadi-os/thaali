//! The extensions of a workspace's profile. A page can install one from the Chrome Web Store (a proctoring extension for an exam is the standing case), and
//! the engine as embedded draws no toolbar and opens no `chrome://extensions` tab, so the app lists them and removes them itself.
//!
//! The engine has no call for either. Its own extensions page has: the runtime opens that page unseen in the workspace's profile, asks it through the page's
//! own API, and closes it (`tauri_runtime_cef::chrome_page_eval`).

use std::sync::Mutex;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::AppHandle;
use tauri_runtime_cef::WebviewCefExt;

use crate::logutil;

const MANAGER: &str = "chrome://extensions/";

/// One installed extension, as the list shows it.
#[derive(Serialize, Deserialize, Debug, PartialEq)]
pub struct Extension {
    id: String,
    name: String,
    version: String,
    description: String,
    enabled: bool,
    /// The extension's own picture, as a `data:` address; empty when it has none.
    icon: String,
    /// False for one the person cannot remove (a policy put it there).
    removable: bool,
}

/// What the manager page is asked: every extension a person could have installed (none of the engine's own parts), as JSON text.
const LIST: &str = r#"chrome.developerPrivate.getExtensionsInfo({ includeDisabled: true, includeTerminated: true }).then((all) => JSON.stringify(
  all.filter((e) => e.type === "EXTENSION" && e.location !== "COMPONENT" && e.location !== "EXTERNAL_COMPONENT")
    .map((e) => ({ id: e.id, name: e.name, version: e.version, description: e.description, enabled: e.state === "ENABLED", icon: e.iconUrl.startsWith("data:") ? e.iconUrl : "", removable: e.userMayModify && !e.mustRemainInstalled }))))"#;

/// What an extension is asked in a page of its own, to remove itself. The engine lets an extension do that without its confirmation window, which any other
/// removal raises (and which, under a page nobody sees, nobody could answer).
const REMOVE_SELF: &str = "chrome.management.uninstallSelf().then(() => '[]')";

/// Runs `script` in the engine's page `url`, opened unseen in `workspace`'s profile, and reads the list it answers with.
async fn ask(app: &AppHandle, workspace: &str, url: String, script: &'static str) -> Result<Vec<Extension>, String> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    let tx = Mutex::new(Some(tx));
    // The runtime reaches the profile through any page of it that is running.
    crate::warm::any_view(app, workspace)
        .ok_or_else(|| format!("engine_failed: workspace {workspace} has no page open to reach its extensions through"))?
        .with_cef_webview(move |webview| {
            tauri_runtime_cef::chrome_page_eval(&webview.browser(), &url, script, move |answer| {
                if let Some(tx) = tx.lock().unwrap().take() {
                    let _ = tx.send(answer);
                }
            });
        })
        .map_err(|e| format!("engine_failed: {e}"))?;
    let answer = tokio::time::timeout(Duration::from_secs(20), rx).await.map_err(|_| "engine_failed: the extensions page did not answer".to_string())?.map_err(|_| "engine_failed: the extensions page closed".to_string())?;
    let text: String = serde_json::from_str(&answer.map_err(|e| format!("extension_failed: {e}"))?).map_err(|e| format!("engine_failed: unreadable answer from the extensions page: {e}"))?;
    serde_json::from_str(&text).map_err(|e| format!("engine_failed: unreadable extension list: {e}"))
}

/// The extensions installed in `workspace`'s profile.
#[tauri::command]
pub async fn browser_extensions(app: AppHandle, workspace: String) -> Result<Vec<Extension>, String> {
    ask(&app, &workspace, MANAGER.to_string(), LIST).await
}

/// Removes the extension `id` from `workspace`'s profile and answers with what is left. The extension's page goes with the extension, often before it has
/// answered, so what says it is removed is the list that follows.
#[tauri::command]
pub async fn browser_extension_remove(app: AppHandle, workspace: String, id: String) -> Result<Vec<Extension>, String> {
    if !is_extension_id(&id) {
        return Err(format!("invalid_request: {id} is not an extension id"));
    }
    let asked = ask(&app, &workspace, format!("chrome-extension://{id}/manifest.json"), REMOVE_SELF).await;
    let left = browser_extensions(app, workspace.clone()).await?;
    if left.iter().any(|extension| extension.id == id) {
        return Err(asked.err().unwrap_or_else(|| "extension_failed: the extension is still installed".into()));
    }
    logutil::emit_with("info", &format!("extension {id} removed from workspace {workspace}"), Some("extension_removed"));
    Ok(left)
}

/// An extension id is 32 letters a to p; nothing else is put into the script.
fn is_extension_id(id: &str) -> bool {
    id.len() == 32 && id.bytes().all(|b| (b'a'..=b'p').contains(&b))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_an_extension_id_reaches_the_script() {
        assert!(is_extension_id("fclddkabjpamnehflpikbghlfhblbjie"));
        assert!(!is_extension_id("fclddkabjpamnehflpikbghlfhblbji"));
        assert!(!is_extension_id("fclddkabjpamnehflpikbghlfhblbjiz"));
        assert!(!is_extension_id("\"+alert(1)+\"aaaaaaaaaaaaaaaaaaaaa"));
    }

    #[test]
    fn the_list_the_page_answers_with_is_read() {
        let text = r#"[{"id":"fclddkabjpamnehflpikbghlfhblbjie","name":"Proctoring","version":"0.0.1","description":"d","enabled":true,"icon":"","removable":true}]"#;
        let list: Vec<Extension> = serde_json::from_str(text).unwrap();
        assert_eq!(list[0].name, "Proctoring");
        assert!(list[0].removable);
    }
}
