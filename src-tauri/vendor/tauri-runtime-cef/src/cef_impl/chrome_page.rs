// Copyright 2019-2024 Tauri Programme within The Commons Conservancy
// SPDX-License-Identifier: Apache-2.0
// SPDX-License-Identifier: MIT

// Thaali vendor change 14 (vendor/README.md): one question put to one of Chromium's own pages.
//! Asks one of Chromium's own pages (`chrome://extensions`, or a page of an extension) something, in a browser nobody sees.
//!
//! BRIDGE: CEF took its extension API away, and the pages that still know a profile's extensions open only in a
//! Chrome style browser, which on macOS no webview of this runtime can be (a browser with a native parent is Alloy
//! style there). So the page is opened in a Chrome style browser of its own, hidden, in the profile of a browser the
//! application names; one script is evaluated in it once it has loaded, and it is closed. Delete with the vendor.

use std::sync::{Arc, Mutex};

use cef::*;

type Done = Box<dyn FnOnce(Result<String, String>) + Send + 'static>;

struct Run {
  url: String,
  script: String,
  message_id: i32,
  asked: bool,
  done: Option<Done>,
  registration: Option<Registration>,
  browser: Option<Browser>,
}

type Shared = Arc<Mutex<Run>>;

/// How long the page gets to load and answer.
const PATIENCE_MS: i64 = 15_000;

/// Ends the run with `result`, once: the caller is told and the browser closed. UI thread only.
fn finish(shared: &Shared, result: Result<String, String>) {
  let (done, registration, browser) = {
    let mut run = shared.lock().unwrap_or_else(|e| e.into_inner());
    (run.done.take(), run.registration.take(), run.browser.take())
  };
  let Some(done) = done else {
    return;
  };
  done(result);
  if let Some(host) = browser.and_then(|browser| browser.host()) {
    host.close_browser(1);
  }
  // Last, with the lock long released: dropping the registration frees the observer this may be running in.
  drop(registration);
}

wrap_dev_tools_message_observer! {
  struct ChromePageObserver {
    shared: Shared,
  }

  impl DevToolsMessageObserver {
    fn on_dev_tools_method_result(
      &self,
      _browser: Option<&mut Browser>,
      message_id: std::os::raw::c_int,
      success: std::os::raw::c_int,
      result: Option<&[u8]>,
    ) {
      if message_id != self.shared.lock().unwrap_or_else(|e| e.into_inner()).message_id {
        return;
      }
      let shared = self.shared.clone();
      finish(&shared, evaluated(success != 0, result));
    }
  }
}

/// What a `Runtime.evaluate` answer holds: the value as JSON text, or why there is none.
fn evaluated(success: bool, result: Option<&[u8]>) -> Result<String, String> {
  let value = result.and_then(|bytes| serde_json::from_slice::<serde_json::Value>(bytes).ok()).ok_or("the page gave no answer")?;
  if !success {
    return Err(value.get("message").and_then(|m| m.as_str()).unwrap_or("the script was refused").to_string());
  }
  if let Some(thrown) = value.get("exceptionDetails") {
    let text = thrown.pointer("/exception/description").or_else(|| thrown.get("text")).and_then(|t| t.as_str()).unwrap_or("the script threw");
    return Err(text.to_string());
  }
  Ok(value.pointer("/result/value").map(|v| v.to_string()).unwrap_or_else(|| "null".to_string()))
}

wrap_load_handler! {
  struct ChromePageLoadHandler {
    shared: Shared,
  }

  impl LoadHandler {
    fn on_load_end(&self, browser: Option<&mut Browser>, frame: Option<&mut Frame>, _http_status_code: ::std::os::raw::c_int) {
      let (Some(browser), Some(frame)) = (browser, frame) else {
        return;
      };
      if frame.is_main() == 0 {
        return;
      }
      let message = {
        let mut run = self.shared.lock().unwrap_or_else(|e| e.into_inner());
        if run.asked || !CefString::from(&frame.url()).to_string().starts_with(&run.url) {
          return;
        }
        run.asked = true;
        serde_json::json!({
          "id": run.message_id,
          "method": "Runtime.evaluate",
          "params": { "expression": run.script, "awaitPromise": true, "returnByValue": true, "userGesture": true }
        })
        .to_string()
      };
      let Some(host) = browser.host() else {
        return finish(&self.shared, Err("the page has no host".into()));
      };
      let mut observer = ChromePageObserver::new(self.shared.clone());
      let Some(registration) = host.add_dev_tools_message_observer(Some(&mut observer)) else {
        return finish(&self.shared, Err("the page cannot be asked".into()));
      };
      self.shared.lock().unwrap_or_else(|e| e.into_inner()).registration = Some(registration);
      if host.send_dev_tools_message(Some(message.as_bytes())) != 1 {
        finish(&self.shared, Err("the page did not take the question".into()));
      }
    }

    fn on_load_error(
      &self,
      _browser: Option<&mut Browser>,
      frame: Option<&mut Frame>,
      _error_code: Errorcode,
      error_text: Option<&CefString>,
      _failed_url: Option<&CefString>,
    ) {
      if frame.is_some_and(|frame| frame.is_main() != 0) {
        finish(&self.shared, Err(format!("the page did not load: {}", error_text.map(|t| t.to_string()).unwrap_or_default())));
      }
    }
  }
}

wrap_life_span_handler! {
  struct ChromePageLifeSpanHandler {
    shared: Shared,
  }

  impl LifeSpanHandler {
    // The page went before it answered (what it was asked to do closed it, or Chromium did).
    fn on_before_close(&self, _browser: Option<&mut Browser>) {
      let shared = self.shared.clone();
      shared.lock().unwrap_or_else(|e| e.into_inner()).browser = None;
      finish(&shared, Err("the page closed before it answered".into()));
    }
  }
}

wrap_client! {
  struct ChromePageClient {
    shared: Shared,
  }

  impl Client {
    fn load_handler(&self) -> Option<LoadHandler> {
      Some(ChromePageLoadHandler::new(self.shared.clone()))
    }

    fn life_span_handler(&self) -> Option<LifeSpanHandler> {
      Some(ChromePageLifeSpanHandler::new(self.shared.clone()))
    }
  }
}

wrap_task! {
  struct GiveUpTask {
    shared: Shared,
  }

  impl Task {
    fn execute(&self) {
      finish(&self.shared, Err("the page did not answer in time".into()));
    }
  }
}

/// Takes the browser's window off screen in the turn that made it, before it is ever drawn: a Chrome style browser made without a parent is a whole
/// Chromium window, and `WindowInfo.hidden` alone does not keep that one from being shown.
fn hide(browser: &Browser) {
  let mut browser = browser.clone();
  if let Some(window) = browser_view_get_for_browser(Some(&mut browser)).and_then(|view| view.window()) {
    window.hide();
    return;
  }
  #[cfg(target_os = "macos")]
  {
    use objc2::rc::Retained;
    use objc2_app_kit::NSView;
    if let Some(window) = browser.host().and_then(|host| unsafe { Retained::<NSView>::retain(host.window_handle().cast::<NSView>()) }).and_then(|view| view.window()) {
      window.orderOut(None);
    }
  }
}

/// Opens `url`, one of Chromium's own pages or an extension's, in a hidden Chrome style browser of `profile`'s profile, evaluates `script`
/// there once it has loaded (a promise is awaited) and gives `done` the value as JSON text, or why there is none. The
/// browser is then closed. CEF's UI thread only; `done` runs there too.
///
/// The window is taken off screen as it is made (verified on macOS). Elsewhere that is unverified, and a window may
/// show until the answer is in.
pub fn chrome_page_eval(profile: &Browser, url: &str, script: &str, done: impl FnOnce(Result<String, String>) + Send + 'static) {
  let done: Done = Box::new(done);
  let Ok(message_id) = crate::devtools::allocate_runtime_devtools_message_id() else {
    return done(Err("no message id is left".into()));
  };
  let Some(mut context) = profile.host().and_then(|host| host.request_context()) else {
    return done(Err("the profile's browser has gone".into()));
  };
  let shared: Shared = Arc::new(Mutex::new(Run {
    url: url.to_string(),
    script: script.to_string(),
    message_id,
    asked: false,
    done: Some(done),
    registration: None,
    browser: None,
  }));
  let mut window_info = WindowInfo { runtime_style: RuntimeStyle::CHROME, ..Default::default() };
  #[cfg(target_os = "macos")]
  {
    window_info.hidden = 1;
  }
  let mut client = ChromePageClient::new(shared.clone());
  let created = browser_host_create_browser_sync(
    Some(&window_info),
    Some(&mut client),
    Some(&CefString::from(url)),
    Some(&BrowserSettings::default()),
    None,
    Some(&mut context),
  );
  let Some(browser) = created else {
    return finish(&shared, Err("the page's browser could not be made".into()));
  };
  hide(&browser);
  shared.lock().unwrap_or_else(|e| e.into_inner()).browser = Some(browser);
  let mut give_up = GiveUpTask::new(shared);
  post_delayed_task(sys::cef_thread_id_t::TID_UI.into(), Some(&mut give_up), PATIENCE_MS);
}

#[cfg(test)]
mod tests {
  use super::evaluated;

  #[test]
  fn an_answer_is_its_value_or_the_reason_there_is_none() {
    assert_eq!(evaluated(true, Some(br#"{"result":{"type":"string","value":"[1]"}}"#)), Ok("\"[1]\"".to_string()));
    assert_eq!(evaluated(true, Some(br#"{"result":{"type":"undefined"}}"#)), Ok("null".to_string()));
    assert_eq!(evaluated(true, Some(br#"{"exceptionDetails":{"text":"Uncaught","exception":{"description":"Error: no"}}}"#)), Err("Error: no".to_string()));
    assert_eq!(evaluated(false, Some(br#"{"code":-32000,"message":"gone"}"#)), Err("gone".to_string()));
    assert!(evaluated(true, None).is_err());
  }
}
