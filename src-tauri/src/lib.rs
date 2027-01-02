mod browser;
mod display;
mod extensions;
mod page_menu;
mod permission;
mod warm;
mod overlay;
mod snapshots;
mod widevine;
mod sync;
mod chaavi_fill;
mod passkey;
mod default_browser;
mod logutil;
mod net;
mod device;
mod download;
mod radio;
mod layering;
mod views;
#[cfg(target_os = "linux")]
mod xfocus;
mod owner_auth;
mod power;
mod menu;
mod shell;
mod boxlink;
mod pty;

#[cfg(windows)]
mod device_location_windows;

mod meshproxy;
mod sysmesh;

use net::MeshState;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;
use tauri::{AppHandle, Manager, RunEvent, WindowEvent};

/// How long the main window may stay hidden before its page reloads. The close button hides
/// the window rather than quitting, so without this the page's memory only grows.
const RECYCLE_AFTER: Duration = Duration::from_secs(20 * 60);

/// The identifier of tauri.conf.json, which names the app data folder.
const IDENTIFIER: &str = "com.dadi.thaali";

/// The Chromium runtime Thaali's own UI and every browser tab run on. Profiles (one per
/// workspace) live under the app data folder, in the `cef` folder next to this app's other state.
/// Where the browser profiles live: the machine-local data folder (not the roaming one on Windows), private to the user and kept out of backups.
pub(crate) fn cef_root() -> std::path::PathBuf {
    dirs::data_local_dir().unwrap_or_else(std::env::temp_dir).join(IDENTIFIER).join("cef")
}

/// The CEF process reads the debugging port from the environment in development builds, and in a release build only when
/// `THAALI_CI_SMOKE=1` is set (the launch check in CI). Nobody has it set.
fn debug_port() -> Option<u16> {
    if !cfg!(debug_assertions) && std::env::var("THAALI_CI_SMOKE").as_deref() != Ok("1") {
        return None;
    }
    std::env::var("THAALI_DEBUG_PORT").ok().and_then(|p| p.parse().ok())
}

fn protect_profiles(root: &std::path::Path) {
    if let Err(e) = std::fs::create_dir_all(root) {
        logutil::emit("error", format!("create {}: {e}", root.display()));
        return;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        if let Err(e) = std::fs::set_permissions(root, std::fs::Permissions::from_mode(0o700)) {
            logutil::emit("warn", format!("restrict {}: {e}", root.display()));
        }
    }
    #[cfg(target_os = "macos")]
    if let Err(e) = std::process::Command::new("tmutil").arg("addexclusion").arg(root).status() {
        logutil::emit("warn", format!("exclude profiles from Time Machine: {e}"));
    }
}

fn cef_runtime() -> tauri_runtime_cef::Cef {
    let root = cef_root();
    protect_profiles(&root);
    let mut cef = tauri_runtime_cef::Cef::default();
    if let Some(port) = debug_port() {
        cef = cef.remote_debugging(tauri_runtime_cef::RemoteDebugging::Port { port, allowed_origins: Vec::new() });
    }
    // Cookie encryption key. macOS: a build signed with a real identity (CI sets DADI_KEYCHAIN=1) keeps Chromium's key in the
    // Keychain; an ad-hoc build gets a new signature every build, which would ask for the login password after each update,
    // so it uses Chromium's fixed mock key, which protects nothing at rest (the profile folder is 0700 and out of backups).
    // Windows always uses DPAPI; Linux uses the system store when this is not the mock.
    let storage = if option_env!("DADI_KEYCHAIN") == Some("1") { tauri_runtime_cef::SecretStorage::System } else { tauri_runtime_cef::SecretStorage::Mock };
    // Protected video: the CDM from the installed Chrome, handed to CEF by path. Without Chrome the page simply has no key system.
    match widevine::install(&root) {
        Ok((dir, version)) => {
            cef = cef.command_line_arg("widevine-cdm-path", Some(dir.to_string_lossy().to_string())).command_line_arg("widevine-cdm-version", Some(version));
        }
        Err(note) => logutil::emit("info", format!("widevine is off: {note}")),
    }
    cef.secret_storage(storage).root_cache_path(&root)
        .log_file(root.join("cef.log"))
        // Chaavi is the password manager; Chromium's own bubble stays off.
        .profile_preference("credentials_enable_service", false)
}

/// Opens the app's own `target="_blank"` links in the system browser, in the app's web view only (see `ui_links.js`).
fn ui_links<R: tauri::Runtime>() -> tauri::plugin::TauriPlugin<R> {
    tauri::plugin::Builder::<R>::new("ui-links").initialization_script(include_str!("ui_links.js")).build()
}

/// Sets the engine's own `Notification` aside in the pages of the browser before the notification plugin replaces it (see `page_native.js`). Registered
/// before that plugin, so its script runs first.
fn page_native<R: tauri::Runtime>() -> tauri::plugin::TauriPlugin<R> {
    tauri::plugin::Builder::<R>::new("page-native").initialization_script(include_str!("page_native.js")).build()
}

/// Counts hide and show changes so a pending recycle can tell it is stale.
#[derive(Default)]
struct HideCycle(AtomicU64);

pub fn run() {
    logutil::start_file();
    logutil::capture_engine_logs();
    logutil::emit("info", "thaali starting");
    let builder = tauri::Builder::default().runtime(cef_runtime());
    // Development builds can run next to an installed Thaali (THAALI_MULTI_INSTANCE=1), which the
    // single-instance socket would otherwise forward to and exit.
    let builder = if cfg!(debug_assertions) && std::env::var_os("THAALI_MULTI_INSTANCE").is_some() {
        builder
    } else {
        // A second launch hands its arguments to this one and exits: on Windows and Linux that is how a link clicked in another app arrives.
        builder.plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            show_main_window(app);
            default_browser::deliver(app, args);
        }))
    };
    builder
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_opener::Builder::new().open_js_links_on_click(false).build())
        .plugin(ui_links())
        .plugin(tauri_plugin_os::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(page_native())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(MeshState::default())
        .manage(radio::RadioState::default())
        .manage(HideCycle::default())
        .manage(shell::ShellState::default())
        .manage(pty::PtyState::default())
        .manage(boxlink::BoxLinkState::default())
        .manage(browser::BrowserState::default())
        .manage(sync::SyncState::default())
        .manage(overlay::OverlayState::default())
        .manage(display::DisplayState::default())
        .manage(page_menu::PageMenuState::default())
        .manage(permission::PermissionState::default())
        .manage(default_browser::PendingLinks::default())
        .invoke_handler(tauri::generate_handler![
            net::mesh_start,
            net::mesh_stop,
            net::mesh_status,
            net::mesh_load_credentials,
            net::mesh_save_credentials,
            net::mesh_forget,
            pty::pty_open,
            pty::pty_input,
            pty::pty_resize,
            pty::pty_close,
            boxlink::boxlink_open,
            boxlink::boxlink_send,
            boxlink::boxlink_close,
            device::device_get_battery,
            device::device_get_location,
            download::save_download,
            radio::radio_start_scan,
            radio::radio_stop_scan,
            radio::radio_connect,
            radio::radio_write,
            radio::radio_subscribe,
            radio::radio_disconnect,
            owner_auth::owner_authenticate,
            browser::browser_open,
            browser::browser_lit,
            warm::browser_warm,
            warm::browser_warm_status,
            browser::browser_show,
            browser::browser_place,
            browser::browser_placed,
            browser::browser_hide_all,
            browser::browser_set_rect,
            browser::browser_set_rects,
            browser::browser_round,
            browser::browser_control,
            browser::browser_close,
            browser::browser_discard,
            browser::browser_set_permission,
            browser::browser_permissions,
            browser::browser_set_muted,
            display::browser_display_answer,
            permission::browser_permission_answer,
            extensions::browser_extensions,
            extensions::browser_extension_remove,
            page_menu::browser_page_menu_answer,
            overlay::overlay_open,
            overlay::overlay_surface,
            overlay::overlay_place,
            overlay::overlay_close,
            #[cfg(debug_assertions)]
            browser::browser_debug_cdp,
            #[cfg(debug_assertions)]
            browser::browser_debug_window_png,
            browser::browser_eval,
            browser::browser_snapshot,
            browser::browser_set_warm_limit,
            browser::browser_set_pinned,
            browser::browser_set_appearance,
            browser::browser_focus_app,
            logutil::ui_log,
            layering::layering_install,
            layering::layering_regions,
            layering::layering_transparent,
            snapshots::snapshot_cache_put,
            snapshots::snapshot_cache_get,
            snapshots::snapshot_cache_clear,
            chaavi_fill::browser_fill,
            chaavi_fill::browser_fillable,
            chaavi_fill::browser_save_login,
            chaavi_fill::browser_login_matches,
            chaavi_fill::browser_drop_login,
            passkey::browser_passkey,
            passkey::browser_passkey_make,
            sync::browser_sync_apply,
            default_browser::browser_take_links,
            default_browser::default_browser_status,
            default_browser::default_browser_set,
            menu::menu_state,
            shell::shell_update_check,
            shell::shell_update_status,
            shell::shell_disconnect,
            shell::shell_open_logs,
            shell::shell_show_recovery,
            shell::shell_quit,
        ])
        .setup(|app| {
            browser::load_permissions(app.handle());
            // Windows and Linux start the default browser with the link as an argument (macOS sends `RunEvent::Opened`); it waits for the page.
            #[cfg(not(target_os = "macos"))]
            default_browser::deliver(app.handle(), std::env::args().skip(1).collect());
            display::install(app.handle());
            page_menu::install(app.handle());
            permission::install(app.handle());
            browser::watch_focus(app.handle());
            // Sign-in sync: push the workspaces that changed every few minutes.
            let handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                let mut tick = tokio::time::interval(Duration::from_secs(180));
                loop {
                    tick.tick().await;
                    sync::flush_dirty(&handle).await;
                    sync::retry_unsynced(&handle).await;
                }
            });
            // Lit tabs are looked over once a minute, so memory running out between opens is still answered.
            let handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                let mut tick = tokio::time::interval(Duration::from_secs(60));
                loop {
                    tick.tick().await;
                    browser::govern(&handle).await;
                }
            });
            menu::install(app.handle())?;
            Ok(())
        })
        .on_page_load(|webview, payload| {
            // A reloading UI lost track of what is shown: pages are hidden until it asks for one again, so none stays on top of it.
            if webview.label() == "main" && payload.event() == tauri::webview::PageLoadEvent::Started {
                menu::ui_gone(webview.app_handle());
                browser::hide_everything(webview.app_handle());
            }
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                if let Err(e) = window.hide() {
                    logutil::emit("error", format!("hide window on close: {e}"));
                }
                schedule_recycle(window.app_handle());
            }
        })
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app, event| match event {
            #[cfg(target_os = "macos")]
            RunEvent::Reopen { .. } => show_main_window(app),
            RunEvent::Opened { urls } => {
                show_main_window(app);
                default_browser::deliver(app, urls.iter().map(ToString::to_string).collect());
            }
            RunEvent::ExitRequested { api, code, .. } => {
                // The first request, from Cmd+Q, the tray or an exit code, holds the exit while changed workspaces push
                // together (6 s at most in all); the request made after that goes through.
                static FLUSHED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
                if !FLUSHED.swap(true, Ordering::SeqCst) {
                    api.prevent_exit();
                    let handle = app.clone();
                    let code = code.unwrap_or(0);
                    tauri::async_runtime::spawn(async move {
                        sync::flush_all(&handle, Duration::from_secs(6)).await;
                        handle.exit(code); // user quit
                    });
                }
            }
            RunEvent::Exit => logutil::emit("info", "thaali exiting"),
            _ => {}
        });
}

/// Shows the main window, restored from minimized or from the background, and brings Dadi in front of whatever app was in use.
fn show_main_window(app: &AppHandle) {
    app.state::<HideCycle>().0.fetch_add(1, Ordering::SeqCst);
    // The window, not the webview window: with a page or overlay view in it the main window is no longer a "webview window" and that lookup finds nothing.
    let Some(window) = app.get_window("main") else {
        logutil::emit("error", "main window is missing");
        return;
    };
    if let Err(e) = window.unminimize().and_then(|_| window.show()).and_then(|_| window.set_focus()) {
        logutil::emit("error", format!("show main window: {e}"));
    }
    #[cfg(target_os = "macos")]
    default_browser::bring_forward(&window);
}

/// After RECYCLE_AFTER hidden, reload the main page while it is still out of sight, so its
/// memory is released and the next show starts fresh. A show or another hide in the meantime
/// bumps the cycle and this check does nothing.
fn schedule_recycle(app: &AppHandle) {
    let generation = app.state::<HideCycle>().0.fetch_add(1, Ordering::SeqCst) + 1;
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(RECYCLE_AFTER);
        if app.state::<HideCycle>().0.load(Ordering::SeqCst) != generation {
            return;
        }
        let (Some(window), Some(page)) = (app.get_window("main"), app.get_webview("main")) else {
            logutil::emit("error", "recycle: main window or its page is missing");
            return;
        };
        if window.is_visible().unwrap_or(true) {
            return;
        }
        match page.reload() {
            Ok(()) => logutil::emit("info", "main window reloaded after staying hidden"),
            Err(e) => logutil::emit("error", format!("reload hidden main window: {e}")),
        }
    });
}
