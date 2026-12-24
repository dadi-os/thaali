//! The browser starts with Thaali. At start every workspace gets its request context and a hidden spare page, ready before
//! any tab asks: the profile is open, the DevTools listener and the login-capture binding are running, and the workspace's
//! sign-ins have been pulled (or the pull has failed, recorded). Opening a tab then claims the spare and navigates it, so it
//! never waits for a cold engine, and never waits on Nas or Chaavi more than once.
//!
//! Each workspace has two typed states, told to React as `warm` events: its [`Engine`] (spare page: warming, ready, failed with a code)
//! and its [`SyncReady`] (sign-ins: pending, synced, unsynced with a code).

use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

use serde::Serialize;
use tauri::{AppHandle, Manager, State, Webview};

use crate::browser::{BrowserEvent, BrowserState, PageRect, TabId};
use crate::logutil;

#[derive(Clone, Serialize, Debug, PartialEq)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum Engine {
    Warming,
    Ready,
    Failed { code: String, message: String },
}

#[derive(Clone, Serialize, Debug, PartialEq)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum SyncReady {
    Pending,
    Synced,
    Unsynced { code: String },
}

#[derive(Default)]
pub struct WarmState {
    engines: Mutex<HashMap<String, Engine>>,
    spares: Mutex<HashMap<String, (Webview, TabId)>>,
    locks: Mutex<HashMap<String, Arc<tokio::sync::Mutex<()>>>>,
    counter: AtomicU64,
}

/// One workspace's readiness, as React sees it.
#[derive(Serialize)]
pub struct WarmStatus {
    workspace: String,
    engine: Engine,
    sync: SyncReady,
}

/// The lock that keeps warming, claiming and creating a workspace's pages one at a time.
pub(crate) fn workspace_lock(app: &AppHandle, workspace: &str) -> Arc<tokio::sync::Mutex<()>> {
    app.state::<BrowserState>().warm.locks.lock().unwrap().entry(workspace.to_string()).or_default().clone()
}

pub(crate) fn next_id(app: &AppHandle) -> u64 {
    app.state::<BrowserState>().warm.counter.fetch_add(1, Ordering::SeqCst)
}

/// The workspace's spare page, if it has one; the caller owns it from here.
pub(crate) fn take_spare(app: &AppHandle, workspace: &str) -> Option<(Webview, TabId)> {
    app.state::<BrowserState>().warm.spares.lock().unwrap().remove(workspace)
}

/// Every spare page, whichever workspace it waits for.
pub(crate) fn spare_views(app: &AppHandle) -> Vec<Webview> {
    app.state::<BrowserState>().warm.spares.lock().unwrap().values().map(|(wv, _)| wv.clone()).collect()
}

/// Any page of `workspace` that is running: a lit tab's, or its spare.
pub(crate) fn any_view(app: &AppHandle, workspace: &str) -> Option<Webview> {
    crate::browser::lit_tabs_of(app, workspace).first().and_then(|t| crate::browser::webview(app, t)).or_else(|| app.state::<BrowserState>().warm.spares.lock().unwrap().get(workspace).map(|(w, _)| w.clone()))
}

fn status_of(app: &AppHandle, workspace: &str) -> WarmStatus {
    let engine = app.state::<BrowserState>().warm.engines.lock().unwrap().get(workspace).cloned().unwrap_or(Engine::Warming);
    WarmStatus { workspace: workspace.to_string(), engine, sync: app.state::<crate::sync::SyncState>().status_of(workspace) }
}

/// Tells React where `workspace` stands.
pub(crate) fn announce(app: &AppHandle, workspace: &str) {
    let s = status_of(app, workspace);
    crate::browser::emit_event(app, BrowserEvent::Warm { workspace: s.workspace, engine: s.engine, sync: s.sync });
}

fn set_engine(app: &AppHandle, workspace: &str, engine: Engine) {
    app.state::<BrowserState>().warm.engines.lock().unwrap().insert(workspace.to_string(), engine);
    announce(app, workspace);
}

/// The sign-ins of `workspace` settled through `wv`, for a tab that is being opened.
pub(crate) async fn settle_sync(app: &AppHandle, wv: &Webview, workspace: &str) -> SyncReady {
    crate::sync::settle(app, wv, workspace).await
}

/// Makes sure `workspace` has a spare page, creating it if not. Failure is the workspace's `Engine::Failed`, never retried behind anyone's back:
/// the next open that needs a page creates one directly and reports what it hits.
async fn ensure_spare(app: &AppHandle, workspace: &str) {
    let lock = workspace_lock(app, workspace);
    let _guard = lock.lock().await;
    if app.state::<BrowserState>().warm.spares.lock().unwrap().contains_key(workspace) {
        return;
    }
    if !app.state::<BrowserState>().warm.engines.lock().unwrap().contains_key(workspace) {
        set_engine(app, workspace, Engine::Warming);
    }
    let label = format!("spare-{}", next_id(app));
    // Made at the page region's size (the window's until the app has reported one), outside the window: a view made at its working size is not resized on the way in.
    let size = app.get_window("main").and_then(|w| w.inner_size().ok().map(|s| s.to_logical::<f64>(w.scale_factor().unwrap_or(1.0)))).unwrap_or(tauri::LogicalSize::new(1280.0, 800.0));
    let rect = crate::browser::region(app).unwrap_or(PageRect { x: 0.0, y: 0.0, width: size.width, height: size.height });
    match crate::browser::build_page(app, workspace, label, rect).await {
        Ok(spare) => {
            app.state::<BrowserState>().warm.spares.lock().unwrap().insert(workspace.to_string(), spare);
            set_engine(app, workspace, Engine::Ready);
        }
        Err(message) => {
            logutil::emit_with("error", &format!("warm workspace {workspace}: {message}"), Some("engine_failed"));
            set_engine(app, workspace, Engine::Failed { code: "engine_failed".into(), message });
        }
    }
}

/// Warms `workspace`: its spare page, then its sign-ins through that page.
async fn warm_workspace(app: &AppHandle, workspace: &str) {
    ensure_spare(app, workspace).await;
    if !wait_for_mesh(app).await {
        // Not a failure: the background retry pulls once the mesh is up. The workspace is left unsynced and one line says why.
        logutil::emit("info", format!("sign-in sync for workspace {workspace} waits for the mesh"));
        app.state::<crate::sync::SyncState>().set_status(workspace, SyncReady::Unsynced { code: "mesh_offline".into() });
        announce(app, workspace);
        return;
    }
    if let Some(wv) = any_view(app, workspace) {
        settle_sync(app, &wv, workspace).await;
    }
}

/// Waits for the mesh to be connected, with a growing pause and a bound of about ten seconds; sign-ins are pulled through the mesh, so a pull before it is up can only fail.
async fn wait_for_mesh(app: &AppHandle) -> bool {
    let mut pause = std::time::Duration::from_millis(500);
    for _ in 0..5 {
        if app.state::<crate::net::MeshState>().port.lock().map(|p| p.is_some()).unwrap_or(false) {
            return true;
        }
        tokio::time::sleep(pause).await;
        pause = (pause * 2).min(std::time::Duration::from_secs(15));
    }
    false
}

/// Puts a new spare in place after a tab claimed the old one.
pub(crate) fn replenish(app: &AppHandle, workspace: &str) {
    let (app, workspace) = (app.clone(), workspace.to_string());
    tauri::async_runtime::spawn(async move { ensure_spare(&app, &workspace).await });
}

/// React names every workspace it shows; each not yet warm is warmed in the background. Answers with where each stands now.
#[tauri::command]
pub fn browser_warm(app: AppHandle, workspaces: Vec<String>) -> Vec<WarmStatus> {
    let cold: Vec<String> = workspaces.iter().filter(|w| !app.state::<BrowserState>().warm.engines.lock().unwrap().contains_key(*w)).cloned().collect();
    for workspace in cold {
        app.state::<BrowserState>().warm.engines.lock().unwrap().insert(workspace.clone(), Engine::Warming);
        let handle = app.clone();
        tauri::async_runtime::spawn(async move { warm_workspace(&handle, &workspace).await });
    }
    workspaces.iter().map(|w| status_of(&app, w)).collect()
}

/// Where every workspace the engine knows of stands.
#[tauri::command]
pub fn browser_warm_status(app: AppHandle, _state: State<'_, BrowserState>) -> Vec<WarmStatus> {
    let names: Vec<String> = app.state::<BrowserState>().warm.engines.lock().unwrap().keys().cloned().collect();
    names.iter().map(|w| status_of(&app, w)).collect()
}
