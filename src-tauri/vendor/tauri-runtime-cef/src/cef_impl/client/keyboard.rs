// Copyright 2019-2024 Tauri Programme within The Commons Conservancy
// SPDX-License-Identifier: Apache-2.0
// SPDX-License-Identifier: MIT

use cef::*;

#[cfg(target_os = "linux")]
type CefOsEvent<'a> = Option<&'a mut cef::sys::XEvent>;
#[cfg(target_os = "macos")]
type CefOsEvent<'a> = *mut u8;
#[cfg(windows)]
type CefOsEvent<'a> = Option<&'a mut cef::sys::MSG>;

wrap_keyboard_handler! {
  pub struct TauriCefKeyboardHandler {
    devtools_enabled: bool,
  }

  impl KeyboardHandler {
    fn on_pre_key_event(
      &self,
      _browser: Option<&mut Browser>,
      event: Option<&KeyEvent>,
      _os_event: CefOsEvent<'_>,
      _is_keyboard_shortcut: Option<&mut ::std::os::raw::c_int>,
    ) -> ::std::os::raw::c_int {
      // Thaali vendor change 11: the page hears Chrome's reserved accelerators first.
      #[cfg(not(target_os = "macos"))]
      if event.is_some_and(reserved_chord) {
        if let Some(is_keyboard_shortcut) = _is_keyboard_shortcut {
          *is_keyboard_shortcut = 1;
        }
        return 0;
      }

      // If devtools is disabled, block devtools keyboard shortcuts.
      if !self.devtools_enabled {
        let Some(event) = event else {
          return 0;
        };

        // Check if this is a keydown event.
        use cef::sys::cef_key_event_type_t;
        let keydown_type: cef::KeyEventType = cef_key_event_type_t::KEYEVENT_RAWKEYDOWN.into();
        if event.type_ != keydown_type {
          return 0;
        }

        // Get modifier keys.
        use cef::sys::cef_event_flags_t;
        #[cfg(windows)]
        let modifiers = event.modifiers as i32;
        #[cfg(not(windows))]
        let modifiers = event.modifiers;

        #[cfg(not(target_os = "macos"))]
        let ctrl = (modifiers & (cef_event_flags_t::EVENTFLAG_CONTROL_DOWN.0)) != 0;
        #[cfg(not(target_os = "macos"))]
        let shift = (modifiers & (cef_event_flags_t::EVENTFLAG_SHIFT_DOWN.0)) != 0;

        let key_code = event.windows_key_code;

        // Block F12 (key code 123).
        if key_code == 123 {
          if let Some(is_keyboard_shortcut) = _is_keyboard_shortcut {
            *is_keyboard_shortcut = 1;
          }
          return 1;
        }

        // Block Ctrl+Shift+I (key code 73 = 'I') on Linux/Windows.
        #[cfg(not(target_os = "macos"))]
        if key_code == 73 && ctrl && shift {
          if let Some(is_keyboard_shortcut) = _is_keyboard_shortcut {
            *is_keyboard_shortcut = 1;
          }
          return 1;
        }

        // Block Cmd+Opt+I on macOS.
        #[cfg(target_os = "macos")]
        {
          let meta = (modifiers & cef_event_flags_t::EVENTFLAG_COMMAND_DOWN.0) != 0;
          let alt = (modifiers & cef_event_flags_t::EVENTFLAG_ALT_DOWN.0) != 0;
          if key_code == 73 && meta && alt {
            if let Some(is_keyboard_shortcut) = _is_keyboard_shortcut {
              *is_keyboard_shortcut = 1;
            }
            return 1;
          }
        }
      }

      0
    }
  }
}

/// Whether `event` is the key going down of one of the accelerators Chromium reserves off macOS: Ctrl+W and Ctrl+F4
/// (close tab), Ctrl+T, Ctrl+N and Ctrl+Q, each with or without Shift (close window, restore tab, incognito window,
/// exit). Thaali vendor change 11.
///
/// A reserved accelerator is run in `BrowserView::PreHandleKeyboardEvent`, before the renderer is sent the key
/// (`BrowserCommandController::IsReservedCommandOrKey`), so the page never hears it, whether or not the command
/// handler then refuses the command. Answering `OnPreKeyEvent` with `is_keyboard_shortcut` set and "not handled"
/// makes CEF send it to the renderer as a shortcut instead: the page's own key listener has it first, and only a
/// key the page leaves alone comes back to the accelerator table, where `command.rs` still refuses what an
/// embedded webview must not run. An application whose shortcuts are these chords (Thaali's Hide Tab, Close Tab,
/// new tab, reopen tab) gets them in its UI, in an overlay and in a page, and a terminal in the UI gets Ctrl+W.
///
/// Alt is excluded: Ctrl+Alt is AltGr on Windows, which is typing, and no reserved accelerator has it.
#[cfg(not(target_os = "macos"))]
fn reserved_chord(event: &KeyEvent) -> bool {
  use cef::sys::{cef_event_flags_t, cef_key_event_type_t};
  let keydown: cef::KeyEventType = cef_key_event_type_t::KEYEVENT_RAWKEYDOWN.into();
  if event.type_ != keydown {
    return false;
  }
  #[cfg(windows)]
  let modifiers = event.modifiers as i32;
  #[cfg(not(windows))]
  let modifiers = event.modifiers;
  let ctrl = (modifiers & cef_event_flags_t::EVENTFLAG_CONTROL_DOWN.0) != 0;
  let alt = (modifiers & cef_event_flags_t::EVENTFLAG_ALT_DOWN.0) != 0;
  // W, T, N, Q and F4, as Windows virtual key codes.
  ctrl && !alt && matches!(event.windows_key_code, 87 | 84 | 78 | 81 | 115)
}
