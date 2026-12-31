//! The native menu: the macOS and Linux menu bar, and the Windows tray menu with the same tree. It is built here, from
//! `src/shared/desktop/menu.json` (the one table of names, nesting and accelerators, which the UI's shortcuts read too), and
//! it never waits on the webview.
//!
//! Native items (`"native": true`) run in Rust and are always enabled, so Check for Updates, Disconnect, Reload, Open Logs,
//! Recovery Options and Quit work with a crashed or blank page. Every other item is a UI action: it is sent to the page as a
//! `menu-action` event, and it is enabled only while the page reports it has a handler for it (`menu_state`), so no item is dead.
//! Undo is one of those, except while a window other than the main one has the keyboard, which then undoes its own text.

use std::collections::{HashMap, HashSet};
use std::sync::Mutex;

use serde::Deserialize;
use serde_json::Value;
use tauri::menu::{IsMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::{AppHandle, DynRuntime, Emitter, Manager};

type Plain = MenuItem<DynRuntime>;
type Sub = Submenu<DynRuntime>;
type Predefined = PredefinedMenuItem<DynRuntime>;

use crate::logutil;
use crate::shell::UpdatePhase;

const TABLE: &str = include_str!("../../src/shared/desktop/menu.json");

#[derive(Deserialize)]
struct Table {
    menus: Vec<Def>,
}

#[derive(Deserialize, Default)]
struct Def {
    id: Option<String>,
    text: Option<String>,
    accel: Option<Value>,
    #[serde(default)]
    native: bool,
    #[serde(default)]
    status: bool,
    #[serde(default)]
    separator: bool,
    predefined: Option<String>,
    os: Option<Vec<String>>,
    items: Option<Vec<Def>>,
    rows: Option<RowsDef>,
}

#[derive(Deserialize)]
struct RowsDef {
    source: String,
    action: String,
    empty: String,
}

/// One generated row of a list submenu (a working agent, a workspace).
#[derive(Deserialize, Clone, PartialEq)]
pub struct Row {
    pub arg: String,
    pub text: String,
}

/// What the page reports: whether it is up, which UI actions it can run now, label overrides, and the rows of list submenus.
#[derive(Deserialize, Default)]
pub struct UiState {
    pub ui: bool,
    #[serde(default)]
    pub enabled: Vec<String>,
    #[serde(default)]
    pub labels: HashMap<String, String>,
    #[serde(default)]
    pub rows: HashMap<String, Vec<Row>>,
}

struct Slot {
    submenu: Sub,
    action: String,
    empty: String,
    held: Vec<Plain>,
    shown: Option<Vec<Row>>,
}

struct Item {
    item: Plain,
    text: String,
    native: bool,
}

#[derive(Default)]
pub struct MenuState(Mutex<Registry>);

#[derive(Default)]
struct Registry {
    items: HashMap<String, Item>,
    slots: HashMap<String, Slot>,
    ui: UiState,
}

fn os_name() -> &'static str {
    std::env::consts::OS
}

fn listed(def: &Def) -> bool {
    def.os.as_ref().is_none_or(|list| list.iter().any(|o| o == os_name()))
}

fn accel_of(def: &Def) -> Option<String> {
    match def.accel.as_ref()? {
        Value::String(s) => Some(s.clone()),
        Value::Object(map) => {
            let key = if os_name() == "macos" { "macos" } else { "other" };
            map.get(key).and_then(Value::as_str).map(str::to_owned)
        }
        _ => None,
    }
}

fn plain_item(app: &AppHandle, id: &str, text: &str, enabled: bool, accel: Option<&str>) -> tauri::Result<Plain> {
    match MenuItem::with_id(app, id, text, enabled, accel) {
        Ok(item) => Ok(item),
        Err(e) if accel.is_some() => {
            logutil::emit_with("error", &format!("menu {id}: accelerator {accel:?} was refused ({e}); the item has none"), Some("menu_accelerator"));
            MenuItem::with_id(app, id, text, enabled, None::<&str>)
        }
        Err(e) => Err(e),
    }
}

fn predefined(app: &AppHandle, name: &str) -> tauri::Result<Predefined> {
    match name {
        "about" => PredefinedMenuItem::about(app, Some("About Dadi"), None),
        "services" => PredefinedMenuItem::services(app, None),
        "hide" => PredefinedMenuItem::hide(app, Some("Hide Dadi")),
        "hide_others" => PredefinedMenuItem::hide_others(app, None),
        "show_all" => PredefinedMenuItem::show_all(app, None),
        "undo" => PredefinedMenuItem::undo(app, None),
        "redo" => PredefinedMenuItem::redo(app, None),
        "cut" => PredefinedMenuItem::cut(app, None),
        "copy" => PredefinedMenuItem::copy(app, None),
        "paste" => PredefinedMenuItem::paste(app, None),
        "paste_and_match_style" => PredefinedMenuItem::paste_and_match_style(app, None),
        "delete" => PredefinedMenuItem::delete(app, None),
        "select_all" => PredefinedMenuItem::select_all(app, None),
        "emoji_and_symbols" => PredefinedMenuItem::emoji_and_symbols(app, None),
        "start_dictation" => PredefinedMenuItem::start_dictation(app, None),
        "bring_all_to_front" => PredefinedMenuItem::bring_all_to_front(app, None),
        other => Err(tauri::Error::AssetNotFound(format!("menu.json names the unknown predefined item {other}"))),
    }
}

/// Builds the entries of one menu level, recording the plain items and the list submenus in `reg`.
fn build_level(app: &AppHandle, defs: &[Def], reg: &mut Registry) -> tauri::Result<Vec<Box<dyn IsMenuItem<DynRuntime>>>> {
    let mut out: Vec<Box<dyn IsMenuItem<DynRuntime>>> = Vec::new();
    for def in defs.iter().filter(|d| listed(d)) {
        if def.separator {
            out.push(Box::new(PredefinedMenuItem::separator(app)?));
        } else if let Some(name) = &def.predefined {
            out.push(Box::new(predefined(app, name)?));
        } else if let Some(rows) = &def.rows {
            let id = def.id.clone().unwrap_or_default();
            let submenu = Submenu::with_id(app, &id, def.text.clone().unwrap_or_default(), false)?;
            let placeholder = MenuItem::with_id(app, format!("{id}.empty"), &rows.empty, false, None::<&str>)?;
            submenu.append(&placeholder)?;
            reg.slots.insert(rows.source.clone(), Slot { submenu: submenu.clone(), action: rows.action.clone(), empty: rows.empty.clone(), held: vec![placeholder], shown: None });
            out.push(Box::new(submenu));
        } else if let Some(children) = &def.items {
            let built = build_level(app, children, reg)?;
            let refs: Vec<&dyn IsMenuItem<DynRuntime>> = built.iter().map(|b| &**b).collect();
            let submenu = Submenu::with_items(app, def.text.clone().unwrap_or_default(), true, &refs)?;
            out.push(Box::new(submenu));
        } else if let Some(id) = &def.id {
            let text = def.text.clone().unwrap_or_default();
            let accel = accel_of(def);
            // A UI action starts disabled; the page enables it when it has a handler. A native one never waits on the page.
            let item = plain_item(app, id, &text, def.native && !def.status, accel.as_deref())?;
            reg.items.insert(id.clone(), Item { item: item.clone(), text, native: def.native });
            out.push(Box::new(item));
        }
    }
    Ok(out)
}

fn parse_table() -> Result<Table, String> {
    serde_json::from_str(TABLE).map_err(|e| format!("menu.json: {e}"))
}

/// Builds the menu and installs it: the app menu on macOS and Linux, the tray menu on Windows.
pub fn install(app: &AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    let table = parse_table()?;
    let mut reg = Registry::default();
    let mut tops: Vec<Sub> = Vec::new();
    for def in table.menus.iter().filter(|d| listed(d)) {
        let built = build_level(app, def.items.as_deref().unwrap_or_default(), &mut reg)?;
        let refs: Vec<&dyn IsMenuItem<DynRuntime>> = built.iter().map(|b| &**b).collect();
        let submenu = Submenu::with_id_and_items(app, def.id.clone().unwrap_or_default(), def.text.clone().unwrap_or_default(), true, &refs)?;
        #[cfg(target_os = "macos")]
        match def.id.as_deref() {
            Some("menu.window") => submenu.set_as_windows_menu_for_nsapp()?,
            Some("menu.help") => submenu.set_as_help_menu_for_nsapp()?,
            _ => {}
        }
        tops.push(submenu);
    }
    let version = app.package_info().version.to_string();
    if let Some(status) = reg.items.get("app.updateStatus") {
        status.item.set_text(format!("Version {version}"))?;
        status.item.set_enabled(false)?;
    }
    app.manage(MenuState(Mutex::new(reg)));

    #[cfg(windows)]
    {
        let open = MenuItem::with_id(app, "app.show", "Open Dadi", true, None::<&str>)?;
        let mut all: Vec<&dyn IsMenuItem<DynRuntime>> = vec![&open];
        all.extend(tops.iter().map(|s| s as &dyn IsMenuItem<DynRuntime>));
        let menu = Menu::with_items(app, &all)?;
        let icon = app.default_window_icon().ok_or("default window icon is missing for the tray")?;
        tauri::tray::TrayIconBuilder::with_id("dadi-tray").icon(icon.clone()).tooltip("Dadi").menu(&menu).show_menu_on_left_click(true).build(app)?;
    }
    #[cfg(not(windows))]
    {
        let refs: Vec<&dyn IsMenuItem<DynRuntime>> = tops.iter().map(|s| s as &dyn IsMenuItem<DynRuntime>).collect();
        app.set_menu(Menu::with_items(app, &refs)?)?;
    }
    crate::views::watch_presses();
    app.on_menu_event(|app, event| run(app, event.id().as_ref()));
    Ok(())
}

/// Runs a clicked item: native ones here, UI ones as an event to the page.
fn run(app: &AppHandle, id: &str) {
    let result: Result<(), String> = match id {
        "app.update" => {
            crate::shell::start_update(app, "menu");
            Ok(())
        }
        "app.disconnect" => {
            let app = app.clone();
            tauri::async_runtime::spawn(async move {
                let state = app.state::<crate::net::MeshState>();
                if let Err(e) = crate::shell::shell_disconnect(app.clone(), state).await {
                    logutil::emit_with("error", &format!("disconnect from the menu: {e}"), Some("menu_disconnect_failed"));
                }
            });
            Ok(())
        }
        "app.reload" => crate::shell::reload(app),
        "app.logs" => crate::shell::open_logs(app),
        "app.recovery" => crate::shell::show_recovery(app),
        "app.show" => {
            crate::show_main_window(app);
            Ok(())
        }
        "app.quit" => {
            app.exit(0); // user quit
            Ok(())
        }
        "window.close" => window_op(app, |w| w.close()),
        "window.minimize" => window_op(app, |w| w.minimize()),
        "window.zoom" => window_op(app, |w| if w.is_maximized()? { w.unmaximize() } else { w.maximize() }),
        "view.fullscreen" => window_op(app, |w| w.set_fullscreen(!w.is_fullscreen()?)),
        // A sign-in popup or DevTools has the keyboard: the text undo is that window's, and the page of the app has no part in it.
        "edit.undo" if crate::views::undo_outside_main(app) => Ok(()),
        _ => {
            let (action, arg) = id.split_once('|').map_or((id, None), |(a, b)| (a, Some(b)));
            app.emit("menu-action", serde_json::json!({ "id": action, "arg": arg, "press": crate::views::presses() })).map_err(|e| e.to_string())
        }
    };
    if let Err(e) = result {
        logutil::emit_with("error", &format!("menu item {id}: {e}"), Some("menu_action_failed"));
    }
}

fn window_op(app: &AppHandle, op: impl FnOnce(&tauri::Window) -> tauri::Result<()>) -> Result<(), String> {
    let window = app.get_window("main").ok_or("main window is missing")?;
    op(&window).map_err(|e| e.to_string())
}

/// Applies the page's report: which UI items are enabled, their labels, and the rows of the list submenus.
#[tauri::command]
pub fn menu_state(app: AppHandle, state: UiState) -> Result<(), String> {
    apply(&app, state).map_err(|e| e.to_string())
}

fn apply(app: &AppHandle, next: UiState) -> tauri::Result<()> {
    let Some(menu) = app.try_state::<MenuState>() else { return Ok(()) };
    let mut reg = menu.0.lock().map_err(|e| tauri::Error::AssetNotFound(e.to_string()))?;
    let can: HashSet<&str> = next.enabled.iter().map(String::as_str).collect();
    for (id, entry) in reg.items.iter().filter(|(_, e)| !e.native) {
        let want = next.ui && can.contains(id.as_str());
        if entry.item.is_enabled()? != want {
            entry.item.set_enabled(want)?;
        }
        let text = next.labels.get(id).map_or(entry.text.as_str(), String::as_str);
        if entry.item.text()? != text {
            entry.item.set_text(text)?;
        }
    }
    for (source, slot) in reg.slots.iter_mut() {
        let rows = next.rows.get(source).cloned().unwrap_or_default();
        let usable = next.ui && can.contains(slot.action.as_str());
        if slot.shown.as_ref() != Some(&rows) {
            for old in slot.held.drain(..) {
                slot.submenu.remove(&old)?;
            }
            if rows.is_empty() {
                let none = MenuItem::with_id(app, format!("{source}.empty"), &slot.empty, false, None::<&str>)?;
                slot.submenu.append(&none)?;
                slot.held.push(none);
            }
            for row in &rows {
                let item = MenuItem::with_id(app, format!("{}|{}", slot.action, row.arg), &row.text, true, None::<&str>)?;
                slot.submenu.append(&item)?;
                slot.held.push(item);
            }
            slot.shown = Some(rows.clone());
        }
        let want = usable && !rows.is_empty();
        if slot.submenu.is_enabled()? != want {
            slot.submenu.set_enabled(want)?;
        }
    }
    reg.ui = next;
    Ok(())
}

/// The page is gone or reloading: every UI item goes dark until the new page reports.
pub fn ui_gone(app: &AppHandle) {
    if let Err(e) = apply(app, UiState::default()) {
        logutil::emit_with("error", &format!("menu: could not disable the UI items: {e}"), Some("menu_disable_failed"));
    }
}

/// Shows the update's progress on the menu itself, which is the visible result when the page cannot.
pub fn update_phase(app: &AppHandle, phase: &UpdatePhase) {
    let Some(menu) = app.try_state::<MenuState>() else { return };
    let Ok(reg) = menu.0.lock() else { return };
    let version = app.package_info().version.to_string();
    let (title, status, enabled) = match phase {
        UpdatePhase::Idle => ("Check for Updates…".to_string(), format!("Version {version}"), true),
        UpdatePhase::Checking => ("Checking for Updates…".into(), format!("Version {version}"), false),
        UpdatePhase::UpToDate { version } => ("Check for Updates…".into(), format!("Dadi {version} is up to date"), true),
        UpdatePhase::Downloading { version, percent } => ("Downloading Update…".into(), format!("Downloading {version}{}", percent.map_or(String::new(), |p| format!(" ({p}%)"))), false),
        UpdatePhase::Installing { version } => ("Installing Update…".into(), format!("Installing {version}; Dadi restarts"), false),
        UpdatePhase::Failed { reason } => ("Check for Updates…".into(), format!("Update failed: {}", reason.chars().take(80).collect::<String>()), true),
    };
    let result = (|| -> tauri::Result<()> {
        if let Some(update) = reg.items.get("app.update") {
            update.item.set_text(title)?;
            update.item.set_enabled(enabled)?;
        }
        if let Some(line) = reg.items.get("app.updateStatus") {
            line.item.set_text(status)?;
        }
        Ok(())
    })();
    if let Err(e) = result {
        logutil::emit_with("error", &format!("menu: could not show the update phase: {e}"), Some("menu_update_failed"));
    }
}
