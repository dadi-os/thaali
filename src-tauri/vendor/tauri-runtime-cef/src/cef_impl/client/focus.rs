// Copyright 2019-2024 Tauri Programme within The Commons Conservancy
// SPDX-License-Identifier: Apache-2.0
// SPDX-License-Identifier: MIT

// Thaali vendor change 12 (vendor/README.md): which webview has the keyboard.
//! Tells the application when a webview's own browser takes the keyboard.
//!
//! BRIDGE: upstream has no focus callback, so an application with several child webviews in one window cannot tell
//! which of them a click gave the keyboard to. The application registers one handler here, as it does for the page
//! menu. Delete with the vendor.

use std::sync::OnceLock;

use cef::*;

type FocusHandlerFn = Box<dyn Fn(&str) + Send + Sync>;

static APP_FOCUS: OnceLock<FocusHandlerFn> = OnceLock::new();

/// Registers the application's focus handler: `handler` is given the label of every webview whose own browser takes
/// the keyboard (a click in it, or `set_focus`). It runs on CEF's UI thread and must return promptly. Later calls are ignored.
pub fn set_focus_handler(handler: impl Fn(&str) + Send + Sync + 'static) {
  let _ = APP_FOCUS.set(Box::new(handler));
}

wrap_focus_handler! {
  pub struct TauriCefFocusHandler {
    label: String,
    frame_navigation_state: crate::FrameNavigationState,
  }

  impl FocusHandler {
    fn on_got_focus(&self, browser: Option<&mut Browser>) {
      let Some(handler) = APP_FOCUS.get() else {
        return;
      };
      // Only the webview's own browser: a popup or a DevTools window is a window of its own.
      let own = browser.is_some_and(|browser| browser.is_popup() == 0 && self.frame_navigation_state.has_browser_id(browser.identifier()));
      if own {
        handler(&self.label);
      }
    }
  }
}
