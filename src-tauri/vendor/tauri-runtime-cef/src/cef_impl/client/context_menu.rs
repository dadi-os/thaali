// Copyright 2019-2024 Tauri Programme within The Commons Conservancy
// SPDX-License-Identifier: Apache-2.0
// SPDX-License-Identifier: MIT

//! Context menu policy for the webview.
//!
//! The runtime creates Chrome style browsers, so the model handed to
//! `on_before_context_menu` is Chrome's own page context menu — the same one a
//! browser tab shows, with back/forward/reload, save as, print, translate, view
//! page source, "Search the web for…", open link in a new tab/window/incognito
//! window and Inspect. Alloy style would have handed us a small menu addressed
//! by the `MENU_ID_*` constants; a Chrome style model carries IDC command ids
//! instead, so those constants are useless here and entries have to be matched
//! by IDC id.
//!
//! This file filters that model down to the entries that mean something inside
//! an application window. Removing by command id is exact, is a no-op when the
//! entry is not in this particular menu, and does not care what order Chrome
//! lays the menu out in.

use std::{ffi::CStr, os::raw::c_int, sync::OnceLock};

use cef::{
  resources,
  sys::{cef_id_for_command_id_name, cef_menu_item_type_t},
  *,
};

/// Entries that navigate, print, save, or hand the page to a web service. None
/// of them belong in an application window, and most of them lead somewhere the
/// app has no control over.
///
/// Everything not listed here is kept, which covers what an app genuinely
/// wants: undo/redo, cut/copy/paste (including paste as plain text), delete,
/// select all, the spellcheck suggestions and add-to-dictionary, emoji, and the
/// copy-link-address / copy-image family.
const BROWSER_ONLY_COMMANDS: &[&CStr] = &[
  // Navigation and page lifecycle.
  resources::IDC_BACK,
  resources::IDC_FORWARD,
  resources::IDC_RELOAD,
  resources::IDC_RELOAD_BYPASSING_CACHE,
  resources::IDC_RELOAD_CLEARING_CACHE,
  resources::IDC_CONTENT_CONTEXT_RELOADFRAME,
  // Saving, printing, and looking behind the page.
  resources::IDC_SAVE_PAGE,
  resources::IDC_PRINT,
  resources::IDC_BASIC_PRINT,
  resources::IDC_VIEW_SOURCE,
  resources::IDC_CONTENT_CONTEXT_VIEWFRAMESOURCE,
  resources::IDC_CONTENT_CONTEXT_SAVELINKAS,
  resources::IDC_CONTENT_CONTEXT_SAVEIMAGEAS,
  resources::IDC_CONTENT_CONTEXT_SAVEAVAS,
  resources::IDC_CONTENT_CONTEXT_SAVEPLUGINAS,
  resources::IDC_CONTENT_CONTEXT_SAVEVIDEOFRAMEAS,
  // Opening a browser surface the app does not own.
  resources::IDC_CONTENT_CONTEXT_OPENLINKNEWTAB,
  resources::IDC_CONTENT_CONTEXT_OPENLINKNEWWINDOW,
  resources::IDC_CONTENT_CONTEXT_OPENLINKOFFTHERECORD,
  resources::IDC_CONTENT_CONTEXT_OPENLINKINPROFILE,
  resources::IDC_CONTENT_CONTEXT_OPENLINKBOOKMARKAPP,
  resources::IDC_CONTENT_CONTEXT_OPENLINKSPLITVIEW,
  resources::IDC_CONTENT_CONTEXT_OPENIMAGENEWTAB,
  resources::IDC_CONTENT_CONTEXT_OPEN_ORIGINAL_IMAGE_NEW_TAB,
  resources::IDC_CONTENT_CONTEXT_OPENAVNEWTAB,
  resources::IDC_CONTENT_CONTEXT_GOTOURL,
  resources::IDC_CONTENT_CONTEXT_OPEN_IN_READING_MODE,
  resources::IDC_CONTENT_CONTEXT_ADD_LINK_TO_READING_LIST,
  // Sending the page, a selection, or a frame off to a web service.
  resources::IDC_CONTENT_CONTEXT_TRANSLATE,
  resources::IDC_CONTENT_CONTEXT_PARTIAL_TRANSLATE,
  resources::IDC_CONTENT_CONTEXT_SEARCHWEBFOR,
  resources::IDC_CONTENT_CONTEXT_SEARCHWEBFORNEWTAB,
  resources::IDC_CONTENT_CONTEXT_SEARCHWEBFORIMAGE,
  resources::IDC_CONTENT_CONTEXT_SEARCHWEBFORVIDEOFRAME,
  resources::IDC_CONTENT_CONTEXT_SEARCHLENSFORIMAGE,
  resources::IDC_CONTENT_CONTEXT_SEARCHLENSFORVIDEOFRAME,
  resources::IDC_CONTENT_CONTEXT_LENS_OVERLAY,
  resources::IDC_CONTENT_CONTEXT_LENS_REGION_SEARCH,
  resources::IDC_CONTENT_CONTEXT_WEB_REGION_SEARCH,
  resources::IDC_CONTENT_CONTEXT_SHARING_SUBMENU,
  resources::IDC_CONTENT_CONTEXT_GENERATE_QR_CODE,
  resources::IDC_ROUTE_MEDIA,
];

/// Entries that open DevTools. Kept when the webview enables devtools, removed
/// otherwise.
const DEVTOOLS_COMMANDS: &[&CStr] = &[
  resources::IDC_CONTENT_CONTEXT_INSPECTELEMENT,
  resources::IDC_CONTENT_CONTEXT_INSPECTELEMENT_WITH_DEVTOOLS,
  resources::IDC_CONTENT_CONTEXT_INSPECTBACKGROUNDPAGE,
  resources::IDC_DEV_TOOLS,
  resources::IDC_DEV_TOOLS_INSPECT,
  resources::IDC_DEV_TOOLS_CONSOLE,
  resources::IDC_DEV_TOOLS_DEVICES,
  resources::IDC_DEV_TOOLS_TOGGLE,
];

/// What [`cef_id_for_command_id_name`] answers for an IDC name the running CEF
/// build does not know, and also what CEF reports as the command id of an entry
/// that has none (a separator, or an out of range index). An unresolved name
/// must therefore never reach `remove`, or it would delete an arbitrary entry —
/// [`resolve_command_ids`] drops these instead.
const UNKNOWN_COMMAND_ID: c_int = -1;

struct CommandIds {
  browser_only: Vec<c_int>,
  devtools: Vec<c_int>,
}

/// The IDC names above, resolved to the numeric command ids of the running CEF
/// build.
///
/// The mapping is build specific but fixed for the life of the process, so it is
/// resolved once rather than on every right click — this runs on the UI thread
/// while the user waits for the menu. Resolving lazily also keeps the lookups
/// after CEF initialization.
fn command_ids() -> &'static CommandIds {
  static COMMAND_IDS: OnceLock<CommandIds> = OnceLock::new();

  COMMAND_IDS.get_or_init(|| CommandIds {
    browser_only: resolve_command_ids(BROWSER_ONLY_COMMANDS),
    devtools: resolve_command_ids(DEVTOOLS_COMMANDS),
  })
}

fn resolve_command_ids(names: &[&CStr]) -> Vec<c_int> {
  names
    .iter()
    // SAFETY: the pointer comes from a `&'static CStr`, so it is a valid NUL
    // terminated string that outlives the call.
    .map(|name| unsafe { cef_id_for_command_id_name(name.as_ptr()) })
    .filter(|id| *id != UNKNOWN_COMMAND_ID)
    .collect()
}

/// Drops the separators the removals leave behind: a menu must not open or end
/// with one, and two in a row draw as a double rule.
///
/// Every loop here advances on a failed `remove_at`. A removal CEF refuses does
/// not shrink `count()`, so retrying it would spin on CEF's UI thread, which this
/// runtime drives with an external message pump — hanging the whole application
/// rather than just the menu.
fn remove_redundant_separators(model: &MenuModel) {
  let separator = MenuItemType::from(cef_menu_item_type_t::MENUITEMTYPE_SEPARATOR);
  let is_separator = |index: usize| model.type_at(index) == separator;
  let removed = |result: c_int| result != 0;

  // Starting as if a separator had just been seen also drops the leading ones.
  let mut previous_was_separator = true;
  let mut index = 0;
  while index < model.count() {
    if is_separator(index) {
      if previous_was_separator && removed(model.remove_at(index)) {
        // The entries after `index` shifted down into it, so the same index is
        // the next entry to look at. Only a removal that actually happened may
        // hold the index still.
        continue;
      }
      previous_was_separator = true;
    } else {
      previous_was_separator = false;
    }
    index += 1;
  }

  while model.count() > 0
    && is_separator(model.count() - 1)
    && removed(model.remove_at(model.count() - 1))
  {}
}

// Thaali vendor change 9 (vendor/README.md): the application's own page menu.
/// A page was right-clicked and did not take the click itself; the application draws the menu and answers here.
///
/// BRIDGE: upstream only filters Chrome's own menu. The application registers one handler here, as it does for
/// screen sharing. Delete with the vendor. Dropping a request unanswered cancels the menu.
pub struct ContextMenuRequest {
  /// The label of the webview that was clicked.
  pub label: String,
  /// Where the pointer was, in the view's own logical pixels (a click inside a frame is given in the view's coordinates too).
  pub x: i32,
  pub y: i32,
  /// The link under the pointer, or empty.
  pub link_url: String,
  /// The address of the image, video or audio under the pointer, or empty.
  pub source_url: String,
  /// `image`, `video`, `audio`, `canvas`, `file`, `plugin` or `none`.
  pub media: &'static str,
  /// Whether an image under the pointer has contents that can be copied.
  pub has_image_contents: bool,
  pub page_url: String,
  /// The address of the frame that was clicked; the page's own for its main frame.
  pub frame_url: String,
  pub selection_text: String,
  /// Whether the pointer is in something that takes text.
  pub editable: bool,
  /// What the field can do now: `CM_EDITFLAG_*` (undo 1, redo 2, cut 4, copy 8, paste 16, delete 32, select all 64, edit richly 256).
  pub edit_flags: u32,
  /// The misspelled word under the pointer and what the dictionary offers for it.
  pub misspelled_word: String,
  pub suggestions: Vec<String>,
  /// Whether this webview may open DevTools.
  pub devtools: bool,
  callback: Option<RunContextMenuCallback>,
  browser: Browser,
  /// The frame that was clicked, which is the one an edit runs in.
  frame: Option<Frame>,
}

/// An edit of the field or selection that was clicked.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PageEdit {
  Undo,
  Redo,
  Cut,
  Copy,
  Paste,
  PastePlain,
  SelectAll,
}

/// A picture as plain RGBA rows, for the clipboard.
pub struct CopiedImage {
  pub rgba: Vec<u8>,
  pub width: u32,
  pub height: u32,
}

type ImageTaker = Box<dyn Fn(Result<CopiedImage, String>) + Send + Sync>;

wrap_download_image_callback! {
  struct TakeImage {
    done: std::sync::Arc<ImageTaker>,
  }

  impl DownloadImageCallback {
    fn on_download_image_finished(&self, _image_url: Option<&CefString>, http_status_code: c_int, image: Option<&mut Image>) {
      let copied = image.ok_or_else(|| format!("no picture came back (status {http_status_code})")).and_then(|image| {
        let (mut width, mut height) = (0, 0);
        let pixels = image
          .as_bitmap(1.0, cef::sys::cef_color_type_t::CEF_COLOR_TYPE_RGBA_8888.into(), cef::sys::cef_alpha_type_t::CEF_ALPHA_TYPE_POSTMULTIPLIED.into(), Some(&mut width), Some(&mut height))
          .ok_or_else(|| format!("the picture has no pixels (status {http_status_code}, empty {})", image.is_empty()))?;
        let mut rgba = vec![0u8; pixels.size()];
        let read = pixels.data(Some(&mut rgba), 0);
        if width <= 0 || height <= 0 || read != rgba.len() || rgba.len() != width as usize * height as usize * 4 {
          return Err(format!("the picture's pixels do not add up ({width}x{height}, {} bytes, {read} read)", rgba.len()));
        }
        Ok(CopiedImage { rgba, width: width as u32, height: height as u32 })
      });
      (self.done)(copied);
    }
  }
}

// SAFETY: the callback, the browser and the frame are only used through the methods below, which post to CEF's UI thread.
unsafe impl Send for ContextMenuRequest {}

/// What a held menu is answered with.
enum MenuAnswer {
  Cancel,
  Edit(PageEdit),
  Inspect(Point),
  CopyImage(String, std::sync::Arc<ImageTaker>),
  Replace(String),
  Download(String),
}

wrap_task! {
  struct AnswerMenuTask {
    callback: RunContextMenuCallback,
    browser: Browser,
    frame: Option<Frame>,
    answer: std::sync::Arc<MenuAnswer>,
  }

  impl Task {
    fn execute(&self) {
      match &*self.answer {
        MenuAnswer::Cancel => self.callback.cancel(),
        // The menu is closed first: Chrome runs nothing for a menu it never drew, so what was chosen is done here, on the frame and the host.
        MenuAnswer::Edit(edit) => {
          self.callback.cancel();
          if let Some(frame) = self.frame.clone().or_else(|| self.browser.focused_frame()) {
            match edit {
              PageEdit::Undo => frame.undo(),
              PageEdit::Redo => frame.redo(),
              PageEdit::Cut => frame.cut(),
              PageEdit::Copy => frame.copy(),
              PageEdit::Paste => frame.paste(),
              PageEdit::PastePlain => frame.paste_and_match_style(),
              PageEdit::SelectAll => frame.select_all(),
            }
          }
        }
        MenuAnswer::Inspect(at) => {
          self.callback.cancel();
          if let Some(host) = self.browser.host() {
            host.show_dev_tools(None, None, None, Some(at));
          }
        }
        MenuAnswer::CopyImage(url, done) => {
          self.callback.cancel();
          match self.browser.host() {
            Some(host) => host.download_image(Some(&CefString::from(url.as_str())), 0, 0, 0, Some(&mut TakeImage::new(done.clone()))),
            None => done(Err("the page is gone".into())),
          }
        }
        MenuAnswer::Replace(word) => {
          if let Some(host) = self.browser.host() {
            host.replace_misspelling(Some(&CefString::from(word.as_str())));
          }
          self.callback.cancel();
        }
        MenuAnswer::Download(url) => {
          self.callback.cancel();
          if let Some(host) = self.browser.host() {
            host.start_download(Some(&CefString::from(url.as_str())));
          }
        }
      }
    }
  }
}

impl ContextMenuRequest {
  fn answer(&mut self, answer: MenuAnswer) {
    if let Some(callback) = self.callback.take() {
      let mut task = AnswerMenuTask::new(callback, self.browser.clone(), self.frame.clone(), std::sync::Arc::new(answer));
      cef::post_task(cef::sys::cef_thread_id_t::TID_UI.into(), Some(&mut task));
    }
  }

  /// Runs an edit in the frame that was clicked.
  pub fn edit(mut self, edit: PageEdit) {
    self.answer(MenuAnswer::Edit(edit));
  }

  /// Opens DevTools on what was clicked. Does nothing for a webview that may not open them.
  pub fn inspect(mut self) {
    let at = Point { x: self.x, y: self.y };
    self.answer(if self.devtools { MenuAnswer::Inspect(at) } else { MenuAnswer::Cancel });
  }

  /// Fetches the picture that was clicked the way the page did (its cache, its sign-in) and hands it to `done` as pixels, or says why it could not be had.
  /// `done` runs on CEF's UI thread.
  pub fn copy_image(mut self, done: impl Fn(Result<CopiedImage, String>) + Send + Sync + 'static) {
    let url = self.source_url.clone();
    self.answer(MenuAnswer::CopyImage(url, std::sync::Arc::new(Box::new(done))));
  }

  /// Replaces the misspelled word that was clicked with `word`.
  pub fn replace_misspelling(mut self, word: &str) {
    self.answer(MenuAnswer::Replace(word.to_string()));
  }

  /// Downloads `url` through the webview's download handler.
  pub fn download(mut self, url: &str) {
    self.answer(MenuAnswer::Download(url.to_string()));
  }

  /// Closes the menu with nothing chosen.
  pub fn cancel(mut self) {
    self.answer(MenuAnswer::Cancel);
  }
}

impl Drop for ContextMenuRequest {
  fn drop(&mut self) {
    self.answer(MenuAnswer::Cancel);
  }
}

struct AppMenu {
  owns: Box<dyn Fn(&str) -> bool + Send + Sync>,
  handler: Box<dyn Fn(ContextMenuRequest) + Send + Sync>,
}

static APP_MENU: OnceLock<AppMenu> = OnceLock::new();

/// Registers the application's page menu: `handler` gets every right click Chrome would have shown its own menu for, in the
/// webviews whose label `owns` accepts. It runs on CEF's UI thread and must return promptly. Later calls are ignored.
pub fn set_context_menu_handler(owns: impl Fn(&str) -> bool + Send + Sync + 'static, handler: impl Fn(ContextMenuRequest) + Send + Sync + 'static) {
  let _ = APP_MENU.set(AppMenu { owns: Box::new(owns), handler: Box::new(handler) });
}

fn media_name(media: ContextMenuMediaType) -> &'static str {
  use cef::sys::cef_context_menu_media_type_t as M;
  let raw: M = media.into();
  match raw {
    M::CM_MEDIATYPE_IMAGE => "image",
    M::CM_MEDIATYPE_VIDEO => "video",
    M::CM_MEDIATYPE_AUDIO => "audio",
    M::CM_MEDIATYPE_CANVAS => "canvas",
    M::CM_MEDIATYPE_FILE => "file",
    M::CM_MEDIATYPE_PLUGIN => "plugin",
    _ => "none",
  }
}

wrap_context_menu_handler! {
  pub struct TauriCefContextMenuHandler {
    devtools_enabled: bool,
    // Thaali vendor change 9: which webview this is, and which browser is its own.
    label: String,
    frame_navigation_state: crate::FrameNavigationState,
  }

  impl ContextMenuHandler {
    fn on_before_context_menu(
      &self,
      _browser: Option<&mut Browser>,
      _frame: Option<&mut Frame>,
      _params: Option<&mut ContextMenuParams>,
      model: Option<&mut MenuModel>,
    ) {
      let Some(model) = model else {
        return;
      };

      // Thaali vendor change 9: a menu the application draws is never shown, and an emptied model would not be offered to it.
      if self.app_menu(_browser.as_deref()).is_some() {
        return;
      }

      // Removing a command this menu does not carry is a no-op, so the whole
      // policy can be applied to every menu without first asking `params` which
      // kind of menu it is.
      let command_ids = command_ids();
      for id in &command_ids.browser_only {
        model.remove(*id);
      }
      if !self.devtools_enabled {
        for id in &command_ids.devtools {
          model.remove(*id);
        }
      }

      remove_redundant_separators(model);

      // An empty model is left empty on purpose: CEF then shows no menu at all,
      // which is the right outcome for a menu with nothing in it.
    }

    // Thaali vendor change 9 (vendor/README.md): the application's own page menu.
    fn run_context_menu(
      &self,
      browser: Option<&mut Browser>,
      frame: Option<&mut Frame>,
      params: Option<&mut ContextMenuParams>,
      _model: Option<&mut MenuModel>,
      callback: Option<&mut RunContextMenuCallback>,
    ) -> c_int {
      let Some(app) = self.app_menu(browser.as_deref()) else {
        return 0;
      };
      let (Some(browser), Some(params), Some(callback)) = (browser, params, callback) else {
        return 0;
      };
      let text = |value: CefStringUserfree| CefString::from(&value).to_string();
      let mut suggestions = CefStringList::new();
      params.dictionary_suggestions(Some(&mut suggestions));
      let edit: cef::sys::cef_context_menu_edit_state_flags_t = params.edit_state_flags().into();
      (app.handler)(ContextMenuRequest {
        label: self.label.clone(),
        x: params.xcoord(),
        y: params.ycoord(),
        link_url: text(params.unfiltered_link_url()),
        source_url: text(params.source_url()),
        media: media_name(params.media_type()),
        has_image_contents: params.has_image_contents() != 0,
        page_url: text(params.page_url()),
        frame_url: text(params.frame_url()),
        selection_text: text(params.selection_text()),
        editable: params.is_editable() != 0,
        edit_flags: edit.0 as u32,
        misspelled_word: text(params.misspelled_word()),
        suggestions: suggestions.into_iter().filter(|word| !word.is_empty()).collect(),
        devtools: self.devtools_enabled,
        callback: Some(callback.clone()),
        browser: browser.clone(),
        frame: frame.map(|frame| frame.clone()),
      });
      1
    }
  }
}

impl TauriCefContextMenuHandler {
  /// The application's menu, when it is registered and takes this webview's own browser (never a popup's or a DevTools window's).
  fn app_menu(&self, browser: Option<&Browser>) -> Option<&'static AppMenu> {
    let app = APP_MENU.get()?;
    let own = browser.is_some_and(|browser| browser.is_popup() == 0 && self.frame_navigation_state.has_browser_id(browser.identifier()));
    (own && (app.owns)(&self.label)).then_some(app)
  }
}
