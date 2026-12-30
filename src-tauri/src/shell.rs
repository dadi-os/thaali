//! The recovery surface: update, disconnect, reload, logs and quit, all in Rust, so they work from the native menu and the
//! recovery panel even when the page is blank or crashed. Nothing here waits on the webview's state; the UI only reads
//! `shell_update_status` and the `shell-update` event.

use std::sync::Mutex;
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_opener::OpenerExt;
use tauri_plugin_updater::UpdaterExt;

use crate::logutil;
use crate::net::MeshState;

/// How long the feed may take to answer. The check runs wholly here, on its own client: it needs neither the tunnel, the box nor the page.
const CHECK_TIMEOUT: Duration = Duration::from_secs(20);
/// How long the download and install may take in all.
const INSTALL_TIMEOUT: Duration = Duration::from_secs(600);
/// How long taking the mesh down may take before Disconnect carries on without it (`tailscale down` waits on a daemon that may not answer).
const DOWN_TIMEOUT: Duration = Duration::from_secs(5);

/// Where an update check stands. The check, the download and the install run here, started only by a click.
#[derive(Clone, Debug, Default, PartialEq, Serialize)]
#[serde(tag = "phase", rename_all = "snake_case")]
pub enum UpdatePhase {
    #[default]
    Idle,
    Checking,
    UpToDate { version: String },
    Downloading { version: String, percent: Option<u8> },
    Installing { version: String },
    Failed { reason: String },
}

impl UpdatePhase {
    fn busy(&self) -> bool {
        matches!(self, Self::Checking | Self::Downloading { .. } | Self::Installing { .. })
    }
}

/// The update phase, kept in Rust so a reloaded page can ask where it stands.
#[derive(Default)]
pub struct ShellState {
    phase: Mutex<UpdatePhase>,
}

fn set_phase(app: &AppHandle, phase: UpdatePhase) {
    match app.state::<ShellState>().phase.lock() {
        Ok(mut held) => *held = phase.clone(),
        Err(e) => logutil::emit("error", format!("update phase lock: {e}")),
    }
    if let Err(e) = app.emit("shell-update", &phase) {
        logutil::emit("error", format!("emit shell-update: {e}"));
    }
    crate::menu::update_phase(app, &phase);
}

/// Starts an update check (and, when a newer signed release exists, its download, install and restart). Does nothing while one runs.
pub fn start_update(app: &AppHandle, trigger: &str) {
    // One click is one check: a second request within a couple of seconds of the first is the same click arriving twice.
    static LAST: Mutex<Option<std::time::Instant>> = Mutex::new(None);
    {
        let mut last = LAST.lock().unwrap_or_else(|e| e.into_inner());
        let now = std::time::Instant::now();
        let repeat = last.is_some_and(|at| now.duration_since(at) < std::time::Duration::from_secs(2));
        logutil::emit_with("info", &format!("desktop_update_check trigger={trigger} ignored_repeat={repeat}"), Some("desktop_update_check"));
        if repeat {
            return;
        }
        *last = Some(now);
    }
    {
        let state = app.state::<ShellState>();
        let Ok(held) = state.phase.lock() else {
            logutil::emit("error", "update phase lock is poisoned");
            return;
        };
        if held.busy() {
            return;
        }
    }
    set_phase(app, UpdatePhase::Checking);
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        if let Err(reason) = run_update(&app).await {
            logutil::emit_with("error", &format!("update failed: {reason}"), Some("desktop_update_failed"));
            set_phase(&app, UpdatePhase::Failed { reason });
        }
    });
}

async fn run_update(app: &AppHandle) -> Result<(), String> {
    let updater = app.updater().map_err(|e| e.to_string())?;
    let checked = tokio::time::timeout(CHECK_TIMEOUT, updater.check())
        .await
        .map_err(|_| format!("the update feed did not answer within {} seconds", CHECK_TIMEOUT.as_secs()))?;
    let Some(update) = checked.map_err(|e| e.to_string())? else {
        logutil::emit_with("info", "no desktop update available", Some("desktop_update_none"));
        set_phase(app, UpdatePhase::UpToDate { version: app.package_info().version.to_string() });
        return Ok(());
    };
    let version = update.version.clone();
    logutil::emit_with("info", &format!("desktop update {version} found; installing"), Some("desktop_update_install"));
    set_phase(app, UpdatePhase::Downloading { version: version.clone(), percent: None });
    let mut got: u64 = 0;
    let mut shown: Option<u8> = None;
    let progress_app = app.clone();
    let progress_version = version.clone();
    let install = update.download_and_install(
            move |chunk, total| {
                got += chunk as u64;
                let percent = total.filter(|t| *t > 0).map(|t| ((got * 100) / t).min(100) as u8);
                if percent != shown {
                    shown = percent;
                    set_phase(&progress_app, UpdatePhase::Downloading { version: progress_version.clone(), percent });
                }
            },
            || {},
        );
    tokio::time::timeout(INSTALL_TIMEOUT, install)
        .await
        .map_err(|_| format!("the download did not finish within {} minutes", INSTALL_TIMEOUT.as_secs() / 60))?
        .map_err(|e| e.to_string())?;
    set_phase(app, UpdatePhase::Installing { version });
    app.restart() // user quit: the update was asked for
}

/// Checks for an update, downloads and installs a newer one, and restarts into it. Progress is the `shell-update` event.
#[tauri::command]
pub fn shell_update_check(app: AppHandle, trigger: Option<String>) {
    start_update(&app, trigger.as_deref().unwrap_or("ui"));
}

/// Where the update stands now.
#[tauri::command]
pub fn shell_update_status(state: State<'_, ShellState>) -> Result<UpdatePhase, String> {
    state.phase.lock().map(|held| held.clone()).map_err(|e| e.to_string())
}

/// Takes this device off dadi and reloads onto the mark screen with power off remembered, so the app comes back disconnected.
#[tauri::command]
pub async fn shell_disconnect(app: AppHandle, state: State<'_, MeshState>) -> Result<(), String> {
    match tokio::time::timeout(DOWN_TIMEOUT, crate::net::mesh_stop(app.clone(), state.clone())).await {
        Ok(Ok(())) => {}
        Ok(Err(e)) => logutil::emit_with("error", &format!("disconnect: taking the mesh down failed: {e}"), Some("mesh_leave_failed")),
        Err(_) => logutil::emit_with("error", "disconnect: the mesh did not go down in time; carrying on", Some("mesh_leave_timeout")),
    }
    crate::meshproxy::stop();
    if let Ok(mut port) = state.port.lock() {
        *port = None;
    }
    let page = main_page(&app)?;
    page.eval("try { localStorage.setItem('thaali.powerOff', '1'); } catch (e) {}").map_err(|e| e.to_string())?;
    tokio::time::sleep(Duration::from_millis(150)).await;
    page.reload().map_err(|e| e.to_string())
}

/// Reloads the app's own page.
#[tauri::command]
pub fn shell_reload(app: AppHandle) -> Result<(), String> {
    reload(&app)
}

pub fn reload(app: &AppHandle) -> Result<(), String> {
    main_page(app)?.reload().map_err(|e| e.to_string())
}

/// The app's own page. Looked up as a webview: the main window also holds page and overlay views, so it is not a "webview window".
fn main_page(app: &AppHandle) -> Result<tauri::Webview, String> {
    app.get_webview("main").ok_or_else(|| "main page is missing".to_string())
}

/// Opens the folder holding Dadi's log file.
#[tauri::command]
pub fn shell_open_logs(app: AppHandle) -> Result<(), String> {
    open_logs(&app)
}

pub fn open_logs(app: &AppHandle) -> Result<(), String> {
    let dir = logutil::log_dir().ok_or("there is no log folder on this system")?;
    std::fs::create_dir_all(&dir).map_err(|e| format!("create {}: {e}", dir.display()))?;
    app.opener().open_path(dir.to_string_lossy().to_string(), None::<&str>).map_err(|e| e.to_string())
}

/// Shows the recovery panel over the page (it lives in index.html, outside React).
#[tauri::command]
pub fn shell_show_recovery(app: AppHandle) -> Result<(), String> {
    show_recovery(&app)
}

pub fn show_recovery(app: &AppHandle) -> Result<(), String> {
    let page = main_page(app)?;
    crate::show_main_window(app);
    page.eval("window.__dadiRecovery && window.__dadiRecovery.show()").map_err(|e| e.to_string())
}

/// Quits Dadi (changed workspaces push first).
#[tauri::command]
pub fn shell_quit(app: AppHandle) {
    app.exit(0); // user quit
}
