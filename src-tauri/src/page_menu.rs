//! The menu of a right click inside a page. The runtime hands each click the page did not take itself here
//! (a page with a menu of its own never asks); React draws the app's menu for what was clicked, above the
//! page, and answers with what was chosen. Chrome's own menu is never shown in a tab.
//!
//! The click is held until it is answered: Chrome takes no further right click in that page while a menu is
//! open, and an edit, a copied picture or an inspection is done on the frame and the page that were clicked.
//! One click is held at a time: a newer one, or the answer, lets the older go.

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;

use serde::Deserialize;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_runtime_cef::{ContextMenuRequest, PageEdit};

use crate::browser::{BrowserEvent, BrowserState};

#[derive(Default)]
pub struct PageMenuState {
    held: Mutex<Option<(u64, ContextMenuRequest)>>,
    next: AtomicU64,
}

/// Whether the view labelled `label` is a tab's page (a claimed spare keeps its `spare-` label), and not the app's own window or a surface over a page.
fn is_page_view(label: &str) -> bool {
    label.starts_with("page-") || label.starts_with("spare-")
}

/// What React may ask to be done to what was clicked.
#[derive(Debug, PartialEq, Eq)]
enum EngineCommand {
    Edit(PageEdit),
    CopyImage,
    Inspect,
}

/// The command of each name React may send. Anything else is refused.
fn engine_command(name: &str) -> Option<EngineCommand> {
    Some(match name {
        "undo" => EngineCommand::Edit(PageEdit::Undo),
        "redo" => EngineCommand::Edit(PageEdit::Redo),
        "cut" => EngineCommand::Edit(PageEdit::Cut),
        "copy" => EngineCommand::Edit(PageEdit::Copy),
        "paste" => EngineCommand::Edit(PageEdit::Paste),
        "paste_plain" => EngineCommand::Edit(PageEdit::PastePlain),
        "select_all" => EngineCommand::Edit(PageEdit::SelectAll),
        "copy_image" => EngineCommand::CopyImage,
        "inspect" => EngineCommand::Inspect,
        _ => return None,
    })
}

/// Starts routing right clicks in pages to React as `page_menu` events.
pub fn install(app: &AppHandle) {
    let handle = app.clone();
    tauri_runtime_cef::set_context_menu_handler(is_page_view, move |request| {
        let state = handle.state::<PageMenuState>();
        let tab = handle.state::<BrowserState>().pages.lock().unwrap_or_else(|e| e.into_inner()).iter().find(|(_, label)| **label == request.label).map(|(tab, _)| tab.clone());
        // A page no tab has claimed is not on screen; dropping the request cancels its menu.
        let Some(tab) = tab else { return };
        let id = state.next.fetch_add(1, Ordering::Relaxed) + 1;
        let event = BrowserEvent::PageMenu {
            id,
            tab,
            x: request.x,
            y: request.y,
            link: request.link_url.clone(),
            media: request.media.to_string(),
            source: request.source_url.clone(),
            has_image: request.has_image_contents,
            selection: request.selection_text.clone(),
            editable: request.editable,
            edit: request.edit_flags,
            misspelled: request.misspelled_word.clone(),
            suggestions: request.suggestions.clone(),
            page_url: request.page_url.clone(),
            frame_url: request.frame_url.clone(),
            inspect: request.devtools,
        };
        *state.held.lock().unwrap_or_else(|e| e.into_inner()) = Some((id, request));
        crate::browser::emit_event(&handle, event);
    });
}

/// What was chosen in the menu of click `id`.
#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "snake_case")]
pub enum PageMenuAnswer {
    /// Nothing the engine has to do: the menu closed, or React ran the row itself.
    Cancel,
    /// One of the engine's own commands on what was clicked (`engine_command`).
    Command { command: String },
    /// Replace the misspelled word that was clicked.
    Replace { word: String },
    /// Download an address (the image that was clicked, or the page) through the tab's downloads.
    Save { url: String },
}

/// Whether a download may be asked for `url`: only what a tab may open.
fn may_save(url: &str) -> bool {
    url.parse::<tauri::Url>().is_ok_and(|u| matches!(u.scheme(), "http" | "https"))
}

/// Answers the `page_menu` event `id`. An answer for a click that is no longer held (a newer click replaced it) is `not_found`, except a cancel, which has nothing left to do.
#[tauri::command]
pub async fn browser_page_menu_answer(app: AppHandle, state: State<'_, PageMenuState>, id: u64, answer: PageMenuAnswer) -> Result<(), String> {
    let request = {
        let mut held = state.held.lock().unwrap_or_else(|e| e.into_inner());
        if held.as_ref().is_some_and(|(at, _)| *at == id) { held.take().map(|(_, request)| request) } else { None }
    };
    let Some(request) = request else {
        return if matches!(answer, PageMenuAnswer::Cancel) { Ok(()) } else { Err(format!("not_found: no page menu {id}")) };
    };
    match answer {
        PageMenuAnswer::Cancel => request.cancel(),
        PageMenuAnswer::Command { command } => {
            match engine_command(&command).ok_or_else(|| format!("invalid_request: no page menu command {command}"))? {
                EngineCommand::Edit(edit) => request.edit(edit),
                EngineCommand::Inspect => request.inspect(),
                EngineCommand::CopyImage => request.copy_image(move |copied| {
                    let put = copied.and_then(|image| {
                        app.clipboard().write_image(&tauri::image::Image::new(&image.rgba, image.width, image.height)).map_err(|error| error.to_string())
                    });
                    if let Err(error) = put {
                        crate::logutil::emit_with("warn", &format!("copy image: {error}"), Some("page_menu_copy_image_failed"));
                    }
                }),
            }
        }
        PageMenuAnswer::Replace { word } => request.replace_misspelling(&word),
        PageMenuAnswer::Save { url } => {
            if !may_save(&url) {
                return Err("invalid_request: only an http or https address can be saved".into());
            }
            request.download(&url);
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_page_views_get_the_apps_menu() {
        assert!(is_page_view("page-t1"));
        assert!(is_page_view("spare-3"));
        assert!(!is_page_view("main"));
        assert!(!is_page_view("overlay-tab-t1"));
    }

    #[test]
    fn an_unknown_command_is_refused_and_every_known_one_has_its_engine_call() {
        assert!(engine_command("IDC_SAVE_PAGE").is_none());
        assert!(engine_command("quit").is_none());
        for name in ["undo", "redo", "cut", "copy", "paste", "paste_plain", "select_all", "copy_image", "inspect"] {
            assert!(engine_command(name).is_some(), "{name}");
        }
        assert_eq!(engine_command("paste_plain"), Some(EngineCommand::Edit(PageEdit::PastePlain)));
        assert_eq!(engine_command("copy_image"), Some(EngineCommand::CopyImage));
    }

    #[test]
    fn only_web_addresses_are_saved() {
        assert!(may_save("https://example.com/a.png"));
        assert!(!may_save("file:///etc/passwd"));
        assert!(!may_save("javascript:alert(1)"));
        assert!(!may_save("data:text/html,x"));
    }
}
