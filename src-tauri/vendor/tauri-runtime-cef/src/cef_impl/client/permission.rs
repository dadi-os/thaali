// Copyright 2019-2024 Tauri Programme within The Commons Conservancy
// SPDX-License-Identifier: Apache-2.0
// SPDX-License-Identifier: MIT

//! The application's permission policy, as CEF asks for it.
//!
//! CEF has two entry points and they behave very differently once answered. The
//! user-facing half of what follows is documented on
//! [`CefWebviewAttributes`](crate::CefWebviewAttributes).
//!
//! # The prompt path answers once per origin, forever
//!
//! `on_show_permission_prompt` is reached only while Chromium's stored content
//! setting for that (origin, permission) still says "ask", and `cont` persists the
//! answer into the on-disk profile: `ACCEPT` through
//! `PermissionRequestManager::Accept()`, the path a click on Chrome's Allow button
//! takes, and `DENY` through `Deny()`, which stores BLOCK. Either way Chromium
//! never asks again, so a handler whose answer depends on application state is
//! ignored from its second request onwards, including across restarts.
//!
//! There is no callback for "the app changed its mind". An app that has to revoke
//! a grant, or undo a refusal, rewrites the content setting itself:
//! `Webview::browser()` reaches the `cef::Browser`, and from it
//! `host().request_context().set_content_setting(...)`.
//!
//! # The media path answers every call
//!
//! Chromium routes every `getUserMedia()` call through
//! `on_request_media_access_permission`, so camera and microphone requests do
//! reach the handler each time and a changing answer is honored.
//! `MediaAccessCallback` persists nothing, which is why this path — and only this
//! path — writes the content settings itself (see [`allow_content_settings`]).
//!
//! # Unmapped request types are [`PermissionKind::Other`]
//!
//! [`PERMISSION_KINDS`] is a partial map: Chromium has more request types than
//! Tauri has kinds, and everything left over — storage access, FedCM, protocol
//! handler registration, idle detection, local and loopback network access, web
//! app installation, the WebXR sessions, hand tracking, keyboard lock and disk
//! quota — arrives as `PermissionKind::Other`, as does any request type a future
//! CEF build adds.
//!
//! Failing closed is deliberate, but it means a handler written for another
//! platform as `match kind { Camera => Allow, _ => Deny }` hard-denies all of
//! them, and denying storage access or FedCM breaks third-party SSO flows
//! outright. A handler that only means to answer about the kinds it names should
//! return [`PermissionResponse::Default`] for the rest.

use std::sync::Arc;

use cef::sys::cef_media_access_permission_types_t as MediaPermissionType;
use cef::sys::cef_permission_request_types_t as PermissionType;
use cef::*;
use tauri_runtime::webview::{PermissionKind, PermissionResponse};

/// The application's answer to a permission request, as
/// `PendingWebview::permission_request_handler` carries it.
///
/// `tauri_runtime::webview` declares the same alias but keeps it private, so it is
/// redeclared here; both name one and the same type.
pub(crate) type PermissionRequestHandler =
  dyn Fn(PermissionKind) -> PermissionResponse + Send + Sync;

const AUDIO_CAPTURE: u32 = MediaPermissionType::CEF_MEDIA_PERMISSION_DEVICE_AUDIO_CAPTURE as u32;
const VIDEO_CAPTURE: u32 = MediaPermissionType::CEF_MEDIA_PERMISSION_DEVICE_VIDEO_CAPTURE as u32;
const DESKTOP_AUDIO_CAPTURE: u32 =
  MediaPermissionType::CEF_MEDIA_PERMISSION_DESKTOP_AUDIO_CAPTURE as u32;
const DESKTOP_VIDEO_CAPTURE: u32 =
  MediaPermissionType::CEF_MEDIA_PERMISSION_DESKTOP_VIDEO_CAPTURE as u32;

/// The bits a `getDisplayMedia()` request sets. Never granted from here; see
/// [`grants_desktop_capture`].
const DESKTOP_CAPTURE: u32 = DESKTOP_AUDIO_CAPTURE | DESKTOP_VIDEO_CAPTURE;

/// Media capture permissions granted to Alloy style browsers. Desktop capture is
/// deliberately excluded.
const ALLOY_MEDIA_PERMISSIONS: u32 = AUDIO_CAPTURE | VIDEO_CAPTURE;

/// The [`PermissionKind`] the application is asked about for each permission request
/// type.
///
/// Chromium's request types are finer grained than Tauri's kinds — the plain camera
/// stream and its pan-tilt-zoom control are both `Camera` — and most of them have no
/// Tauri counterpart at all. A request type absent from this table is reported as
/// [`PermissionKind::Other`]; see the module docs.
///
/// [`PermissionKind::Autoplay`] has no entry: Chromium gates autoplay through its
/// media engagement policy rather than through a permission request, so no CEF
/// request carries it.
const PERMISSION_KINDS: &[(u32, PermissionKind)] = &[
  (
    PermissionType::CEF_PERMISSION_TYPE_CAMERA_PAN_TILT_ZOOM as u32,
    PermissionKind::Camera,
  ),
  (
    PermissionType::CEF_PERMISSION_TYPE_CAMERA_STREAM as u32,
    PermissionKind::Camera,
  ),
  (
    PermissionType::CEF_PERMISSION_TYPE_MIC_STREAM as u32,
    PermissionKind::Microphone,
  ),
  (
    PermissionType::CEF_PERMISSION_TYPE_CAPTURED_SURFACE_CONTROL as u32,
    PermissionKind::DisplayCapture,
  ),
  (
    PermissionType::CEF_PERMISSION_TYPE_GEOLOCATION as u32,
    PermissionKind::Geolocation,
  ),
  (
    PermissionType::CEF_PERMISSION_TYPE_NOTIFICATIONS as u32,
    PermissionKind::Notifications,
  ),
  (
    PermissionType::CEF_PERMISSION_TYPE_CLIPBOARD as u32,
    PermissionKind::ClipboardRead,
  ),
  (
    PermissionType::CEF_PERMISSION_TYPE_MIDI_SYSEX as u32,
    PermissionKind::Midi,
  ),
  (
    PermissionType::CEF_PERMISSION_TYPE_SENSORS as u32,
    PermissionKind::Sensors,
  ),
  (
    PermissionType::CEF_PERMISSION_TYPE_LOCAL_FONTS as u32,
    PermissionKind::LocalFonts,
  ),
  (
    PermissionType::CEF_PERMISSION_TYPE_WINDOW_MANAGEMENT as u32,
    PermissionKind::WindowManagement,
  ),
  (
    PermissionType::CEF_PERMISSION_TYPE_POINTER_LOCK as u32,
    PermissionKind::PointerLock,
  ),
  (
    PermissionType::CEF_PERMISSION_TYPE_MULTIPLE_DOWNLOADS as u32,
    PermissionKind::AutomaticDownloads,
  ),
  (
    PermissionType::CEF_PERMISSION_TYPE_FILE_SYSTEM_ACCESS as u32,
    PermissionKind::FileSystemAccess,
  ),
  (
    PermissionType::CEF_PERMISSION_TYPE_PROTECTED_MEDIA_IDENTIFIER as u32,
    PermissionKind::MediaKeySystemAccess,
  ),
];

/// The [`PermissionKind`] the application is asked about for each media access type.
///
/// Both desktop capture types are one kind: `getDisplayMedia` is a single Tauri
/// permission whether the page asks for the screen's video, its audio, or both.
const MEDIA_PERMISSION_KINDS: &[(u32, PermissionKind)] = &[
  (AUDIO_CAPTURE, PermissionKind::Microphone),
  (VIDEO_CAPTURE, PermissionKind::Camera),
  (DESKTOP_AUDIO_CAPTURE, PermissionKind::DisplayCapture),
  (DESKTOP_VIDEO_CAPTURE, PermissionKind::DisplayCapture),
];

/// How the application answered a whole CEF permission request.
///
/// CEF asks about a bitmask of types and is answered once for all of them, so the
/// per-kind answers have to be combined. [`Self::Denied`] wins over everything,
/// because a refusal must never end up granting the rest of the request, and a
/// request is granted only when the application allowed every type in it. Anything
/// else leaves part of the request unanswered, and the platform default runs for it
/// unchanged.
enum AppDecision {
  /// The application denied at least one of the requested permissions.
  Denied,
  /// The application allowed every requested permission.
  Allowed,
  /// The application left at least one requested permission to the platform, and
  /// denied none. Also the answer when the webview has no permission handler.
  NoOpinion,
}

/// A page asked to share the screen (`getDisplayMedia()`), waiting for the application's answer.
///
/// BRIDGE: the vendored runtime owns the one place that sees this request. Upstream gives no way to pick
/// what is shared or to answer later, so the application registers one handler here. Delete with the vendor.
pub struct DesktopCaptureRequest {
  /// The origin of the page that asked.
  pub origin: String,
  /// Whether it asked for the system's audio too, which is never granted on macOS.
  pub wants_audio: bool,
  callback: MediaAccessCallback,
  requested: u32,
}

// SAFETY: the callback is only used through `answer`, which posts the call to CEF's UI thread.
unsafe impl Send for DesktopCaptureRequest {}

wrap_task! {
  struct AnswerCaptureTask {
    callback: MediaAccessCallback,
    granted: u32,
  }

  impl Task {
    fn execute(&self) {
      self.callback.clone().cont(self.granted);
    }
  }
}

impl DesktopCaptureRequest {
  /// Gives the page the whole screen (video only) when `share`, and refuses it otherwise.
  pub fn answer(self, share: bool) {
    let granted = if share { self.requested & DESKTOP_VIDEO_CAPTURE } else { 0 };
    let mut task = AnswerCaptureTask::new(self.callback, granted);
    cef::post_task(cef::sys::cef_thread_id_t::TID_UI.into(), Some(&mut task));
  }
}

/// What the application does with a screen share request.
pub type DesktopCaptureHandler = dyn Fn(DesktopCaptureRequest) + Send + Sync;

static DESKTOP_CAPTURE_HANDLER: std::sync::OnceLock<Box<DesktopCaptureHandler>> = std::sync::OnceLock::new();

/// Registers the application's handler for screen share requests; later calls are ignored.
pub fn set_desktop_capture_handler(handler: impl Fn(DesktopCaptureRequest) + Send + Sync + 'static) {
  let _ = DESKTOP_CAPTURE_HANDLER.set(Box::new(handler));
}

// Thaali vendor change 13 (vendor/README.md): a permission request the application answers later.

/// What the application says to a held [`PermissionAsk`].
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PermissionAnswer {
  /// The page gets what it asked for. Chromium keeps the answer for the origin.
  Allow,
  /// The page is refused. Chromium keeps the answer for the origin.
  Deny,
  /// The page is refused this once and nothing is kept (the person looked away, the page moved on).
  Dismiss,
}

enum HeldAsk {
  Media { callback: MediaAccessCallback, requested: u32, host: Option<BrowserHost>, origin: String },
  Prompt { callback: PermissionPromptCallback },
}

impl HeldAsk {
  /// Answers CEF. UI thread only.
  fn resolve(self, answer: PermissionAnswer) {
    match self {
      HeldAsk::Media { callback, requested, host, origin } => {
        if answer == PermissionAnswer::Allow {
          allow_content_settings(host.as_ref(), Some(&CefString::from(origin.as_str())), &media_content_settings(requested));
          callback.cont(requested);
        } else {
          callback.cont(0);
        }
      }
      HeldAsk::Prompt { callback } => callback.cont(match answer {
        PermissionAnswer::Allow => PermissionRequestResult::ACCEPT,
        PermissionAnswer::Deny => PermissionRequestResult::DENY,
        PermissionAnswer::Dismiss => PermissionRequestResult::DISMISS,
      }),
    }
  }
}

/// A page's permission request, held open until the application answers it: the page's promise stays pending, and
/// resolves in place when [`Self::answer`] is called. Dropped unanswered, it is dismissed.
///
/// BRIDGE: upstream's `on_permission_request` must answer at once, so an application that asks the person can only
/// refuse and have the page ask again. The application registers one handler here. Delete with the vendor.
pub struct PermissionAsk {
  /// The label of the webview whose page asked.
  pub label: String,
  /// The origin that asked, as CEF names it (a frame's own origin when a frame asked).
  pub origin: String,
  /// What it asked for, one name per permission: the lower-cased `PermissionKind` (`microphone`, `camera`,
  /// `geolocation`, `notifications`, `clipboardread`, `windowmanagement`, ...) and, for what Tauri has no kind for,
  /// `keyboardlock`, `storageaccess`, `identityprovider`, `idledetection`, `localnetwork`, `protocolhandler`,
  /// `webappinstall`, `xr`, `handtracking`, `diskquota`, else `other`.
  pub permissions: Vec<String>,
  /// CEF's id of the prompt, for the dismissal handler; none for a camera or microphone request, which CEF never dismisses itself.
  pub prompt: Option<u64>,
  held: Option<HeldAsk>,
}

// SAFETY: the callbacks are only used through `answer` and `drop`, which post the call to CEF's UI thread.
unsafe impl Send for PermissionAsk {}

wrap_task! {
  struct AnswerAskTask {
    held: Arc<std::sync::Mutex<Option<HeldAsk>>>,
    answer: PermissionAnswer,
  }

  impl Task {
    fn execute(&self) {
      if let Some(held) = self.held.lock().unwrap_or_else(|e| e.into_inner()).take() {
        held.resolve(self.answer);
      }
    }
  }
}

impl PermissionAsk {
  /// Answers the page. May be called from any thread.
  pub fn answer(mut self, answer: PermissionAnswer) {
    self.send(answer);
  }

  fn send(&mut self, answer: PermissionAnswer) {
    if let Some(held) = self.held.take() {
      let mut task = AnswerAskTask::new(Arc::new(std::sync::Mutex::new(Some(held))), answer);
      cef::post_task(cef::sys::cef_thread_id_t::TID_UI.into(), Some(&mut task));
    }
  }
}

impl Drop for PermissionAsk {
  fn drop(&mut self) {
    self.send(PermissionAnswer::Dismiss);
  }
}

struct PermissionAskHandlers {
  owns: Box<dyn Fn(&str) -> bool + Send + Sync>,
  ask: Box<dyn Fn(PermissionAsk) + Send + Sync>,
  gone: Box<dyn Fn(&str, u64) + Send + Sync>,
}

static PERMISSION_ASK: std::sync::OnceLock<PermissionAskHandlers> = std::sync::OnceLock::new();

/// Registers the application's handler for permission requests; later calls are ignored.
///
/// Every request made in a webview whose label `owns` accepts (its own browser, never a popup it opened) goes to `ask`
/// as a [`PermissionAsk`] and to nothing else: the webview's `on_permission_request` handler is not consulted and
/// Chrome's prompt is not shown. `gone` is told the label and prompt id of a held request CEF gave up on (the page
/// navigated or closed) so the application can stop asking. Screen sharing still goes to
/// [`set_desktop_capture_handler`]. Both run on CEF's UI thread and must return promptly.
pub fn set_permission_ask_handler(
  owns: impl Fn(&str) -> bool + Send + Sync + 'static,
  ask: impl Fn(PermissionAsk) + Send + Sync + 'static,
  gone: impl Fn(&str, u64) + Send + Sync + 'static,
) {
  let _ = PERMISSION_ASK.set(PermissionAskHandlers { owns: Box::new(owns), ask: Box::new(ask), gone: Box::new(gone) });
}

/// What [`PermissionAsk::permissions`] calls one `cef_permission_request_types_t` value.
fn permission_name(permission: u32) -> String {
  const EXTRA: &[(PermissionType, &str)] = &[
    (PermissionType::CEF_PERMISSION_TYPE_KEYBOARD_LOCK, "keyboardlock"),
    (PermissionType::CEF_PERMISSION_TYPE_STORAGE_ACCESS, "storageaccess"),
    (PermissionType::CEF_PERMISSION_TYPE_TOP_LEVEL_STORAGE_ACCESS, "storageaccess"),
    (PermissionType::CEF_PERMISSION_TYPE_IDENTITY_PROVIDER, "identityprovider"),
    (PermissionType::CEF_PERMISSION_TYPE_IDLE_DETECTION, "idledetection"),
    (PermissionType::CEF_PERMISSION_TYPE_LOCAL_NETWORK, "localnetwork"),
    (PermissionType::CEF_PERMISSION_TYPE_LOCAL_NETWORK_ACCESS_DEPRECATED, "localnetwork"),
    (PermissionType::CEF_PERMISSION_TYPE_LOOPBACK_NETWORK, "localnetwork"),
    (PermissionType::CEF_PERMISSION_TYPE_REGISTER_PROTOCOL_HANDLER, "protocolhandler"),
    (PermissionType::CEF_PERMISSION_TYPE_WEB_APP_INSTALLATION, "webappinstall"),
    (PermissionType::CEF_PERMISSION_TYPE_AR_SESSION, "xr"),
    (PermissionType::CEF_PERMISSION_TYPE_VR_SESSION, "xr"),
    (PermissionType::CEF_PERMISSION_TYPE_HAND_TRACKING, "handtracking"),
    (PermissionType::CEF_PERMISSION_TYPE_DISK_QUOTA, "diskquota"),
  ];
  match permission_kind(permission) {
    PermissionKind::Other => EXTRA.iter().find(|(kind, _)| *kind as u32 == permission).map_or("other", |(_, name)| name).to_string(),
    kind => kind_name(kind),
  }
}

fn kind_name(kind: PermissionKind) -> String {
  format!("{kind:?}").to_lowercase()
}

/// The names of the permissions set in `requested`, each once, in bit order.
fn permission_names(requested: u32, name: impl Fn(u32) -> String) -> Vec<String> {
  let mut names: Vec<String> = Vec::new();
  for permission in requested_permissions(requested) {
    let name = name(permission);
    if !names.contains(&name) {
      names.push(name);
    }
  }
  names
}

/// The content settings behind a permission name of [`PermissionAsk::permissions`]; empty for one Chromium keeps no
/// per-origin answer for.
fn content_settings_of(name: &str) -> &'static [ContentSettingTypes] {
  match name {
    "microphone" => &[ContentSettingTypes::MEDIASTREAM_MIC],
    "camera" => &[ContentSettingTypes::MEDIASTREAM_CAMERA, ContentSettingTypes::CAMERA_PAN_TILT_ZOOM],
    "geolocation" => &[ContentSettingTypes::GEOLOCATION],
    "notifications" => &[ContentSettingTypes::NOTIFICATIONS],
    "clipboardread" => &[ContentSettingTypes::CLIPBOARD_READ_WRITE],
    "midi" => &[ContentSettingTypes::MIDI_SYSEX],
    "sensors" => &[ContentSettingTypes::SENSORS],
    "localfonts" => &[ContentSettingTypes::LOCAL_FONTS],
    "windowmanagement" => &[ContentSettingTypes::WINDOW_MANAGEMENT],
    "automaticdownloads" => &[ContentSettingTypes::AUTOMATIC_DOWNLOADS],
    "idledetection" => &[ContentSettingTypes::IDLE_DETECTION],
    "keyboardlock" => &[ContentSettingTypes::KEYBOARD_LOCK],
    "pointerlock" => &[ContentSettingTypes::POINTER_LOCK],
    _ => &[],
  }
}

/// Makes Chromium's stored answer for `origin` and the permission `name` the application's: allowed, blocked, or
/// (`None`) forgotten, so the page is asked again. `browser` is any browser of the profile. Any thread.
///
/// Chromium keeps its own per-origin answer for a prompt it has once answered and never asks again, so an application
/// that keeps the answers itself (and lets the person forget one) has to bring Chromium's copy in line.
pub fn set_permission_setting(browser: &Browser, origin: &str, name: &str, allowed: Option<bool>) {
  let Some(context) = browser.host().and_then(|host| host.request_context()) else {
    return;
  };
  let url = CefString::from(origin);
  let value = match allowed {
    Some(true) => ContentSettingValues::ALLOW,
    Some(false) => ContentSettingValues::BLOCK,
    None => ContentSettingValues::DEFAULT,
  };
  for setting in content_settings_of(name) {
    context.set_content_setting(Some(&url), Some(&url), *setting, value);
  }
}

wrap_permission_handler! {
  pub struct TauriCefPermissionHandler {
    permission_request_handler: Option<Arc<PermissionRequestHandler>>,
    // Thaali vendor change 13: the webview's label; none for a popup it opened.
    label: Option<String>,
  }

  impl PermissionHandler {
    fn on_request_media_access_permission(
      &self,
      browser: Option<&mut Browser>,
      _frame: Option<&mut Frame>,
      requesting_origin: Option<&CefString>,
      requested_permissions: u32,
      callback: Option<&mut MediaAccessCallback>,
    ) -> ::std::os::raw::c_int {
      let host = browser_host(browser);

      if grants_desktop_capture(requested_permissions) {
        if let (Some(handler), Some(callback)) = (DESKTOP_CAPTURE_HANDLER.get(), callback.as_ref()) {
          handler(DesktopCaptureRequest {
            origin: requesting_origin.map(|o| o.to_string()).unwrap_or_default(),
            wants_audio: requested_permissions & DESKTOP_AUDIO_CAPTURE != 0,
            callback: (*callback).clone(),
            requested: requested_permissions,
          });
          return 1;
        }
      }

      // Thaali vendor change 13: the application holds the request and answers when the person has.
      if let (Some((handlers, label)), Some(callback)) = (self.asked(), callback.as_ref()) {
        if !grants_desktop_capture(requested_permissions) {
          (handlers.ask)(PermissionAsk {
            label: label.to_string(),
            origin: requesting_origin.map(|o| o.to_string()).unwrap_or_default(),
            permissions: permission_names(requested_permissions, |p| kind_name(media_permission_kind(p))),
            prompt: None,
            held: Some(HeldAsk::Media {
              callback: (*callback).clone(),
              requested: requested_permissions,
              host: host.clone(),
              origin: requesting_origin.map(|o| o.to_string()).unwrap_or_default(),
            }),
          });
          return 1;
        }
      }

      match self.decide(requested_permissions, media_permission_kind) {
        // Answer for the application, whatever the runtime style: neither Chrome's
        // prompt nor Alloy's blanket grant may override an explicit answer.
        AppDecision::Denied => {
          let Some(callback) = callback else {
            return 0;
          };
          callback.cont(0);
          1
        }
        AppDecision::Allowed => {
          // An `Allow` grants the camera and the microphone, but never the desktop:
          // no `PermissionKind` answer can name what a screen share would expose,
          // so that choice stays with CEF's picker. See `grants_desktop_capture`.
          if grants_desktop_capture(requested_permissions) {
            return 0;
          }

          let Some(callback) = callback else {
            return 0;
          };
          allow_content_settings(
            host.as_ref(),
            requesting_origin,
            &media_content_settings(requested_permissions),
          );
          callback.cont(requested_permissions);
          1
        }
        AppDecision::NoOpinion => {
          // Chrome style displays the permission request UI and records the outcome as a
          // content setting. That content setting is what keeps `enumerateDevices()` from
          // returning a redacted device list, so let CEF handle the request.
          if !is_alloy_style(host.as_ref()) {
            return 0;
          }

          // Alloy style has no permission UI and its default handling denies the request,
          // so grant camera and microphone capture here. Desktop capture is left to that
          // default handling, which refuses it — see `grants_desktop_capture`.
          if grants_desktop_capture(requested_permissions) {
            return 0;
          }

          let Some(callback) = callback else {
            return 0;
          };

          let allowed = requested_permissions & ALLOY_MEDIA_PERMISSIONS;
          if allowed == 0 {
            return 0;
          }

          allow_content_settings(
            host.as_ref(),
            requesting_origin,
            &media_content_settings(allowed),
          );

          callback.cont(allowed);
          1
        }
      }
    }

    fn on_show_permission_prompt(
      &self,
      browser: Option<&mut Browser>,
      _prompt_id: u64,
      _requesting_origin: Option<&CefString>,
      requested_permissions: u32,
      callback: Option<&mut PermissionPromptCallback>,
    ) -> ::std::os::raw::c_int {
      // Thaali vendor change 13: the application holds the request and answers when the person has.
      if let (Some((handlers, label)), Some(callback)) = (self.asked(), callback.as_ref()) {
        (handlers.ask)(PermissionAsk {
          label: label.to_string(),
          origin: _requesting_origin.map(|o| o.to_string()).unwrap_or_default(),
          permissions: permission_names(requested_permissions, permission_name),
          prompt: Some(_prompt_id),
          held: Some(HeldAsk::Prompt { callback: (*callback).clone() }),
        });
        return 1;
      }

      let host = browser_host(browser);

      match self.decide(requested_permissions, permission_kind) {
        // Answer for the application, whatever the runtime style, and without
        // showing Chrome's prompt: the application already decided.
        AppDecision::Denied => {
          let Some(callback) = callback else {
            return 0;
          };
          callback.cont(PermissionRequestResult::DENY);
          1
        }
        AppDecision::Allowed => {
          let Some(callback) = callback else {
            return 0;
          };
          // No content setting is written here: `cont(ACCEPT)` reaches
          // `PermissionRequestManager::Accept()`, which persists the grant itself.
          // Writing one on top would also be over-broad — it names no top-level
          // URL, so a storage-access grant Chromium scopes to an (embedded origin,
          // top-level site) pair would end up granted on every site.
          callback.cont(PermissionRequestResult::ACCEPT);
          1
        }
        AppDecision::NoOpinion => {
          // Chrome style displays the permission prompt UI.
          if !is_alloy_style(host.as_ref()) {
            return 0;
          }

          // Alloy style has no prompt UI, and its default handling is
          // `CEF_PERMISSION_RESULT_IGNORE`, which can leave the page's promise unresolved.
          // Accept instead, matching the behavior Alloy browsers had before permission
          // prompts were deferred to CEF.
          let Some(callback) = callback else {
            return 0;
          };

          // As above: accepting is what persists the grant.
          callback.cont(PermissionRequestResult::ACCEPT);
          1
        }
      }
    }

    // Thaali vendor change 13: CEF gave up on a held prompt (the page navigated or closed).
    fn on_dismiss_permission_prompt(&self, _browser: Option<&mut Browser>, prompt_id: u64, result: PermissionRequestResult) {
      if result == PermissionRequestResult::IGNORE {
        if let Some((handlers, label)) = self.asked() {
          (handlers.gone)(label, prompt_id);
        }
      }
    }
  }
}

impl TauriCefPermissionHandler {
  /// The application's ask handlers and this webview's label, when the application answers for this webview.
  fn asked(&self) -> Option<(&'static PermissionAskHandlers, &str)> {
    let handlers = PERMISSION_ASK.get()?;
    let label = self.label.as_deref()?;
    (handlers.owns)(label).then_some((handlers, label))
  }

  /// Asks the application about every type set in `requested` and combines the
  /// answers, as [`AppDecision`] describes.
  ///
  /// `kind` names the [`PermissionKind`] of one request type; the two CEF request
  /// bitmasks number their types differently, so each entry point passes its own.
  fn decide(&self, requested: u32, kind: fn(u32) -> PermissionKind) -> AppDecision {
    let Some(handler) = &self.permission_request_handler else {
      return AppDecision::NoOpinion;
    };

    // A refusal short-circuits: nothing after it could weaken it, so the types past
    // it are not asked about. A handler that logs or keeps state therefore sees
    // only a prefix of a denied request. That is deliberate — the handler is a
    // policy predicate, not an event feed.
    let mut asked = false;
    let mut allowed_all = true;
    for permission in requested_permissions(requested) {
      asked = true;
      match handler(kind(permission)) {
        PermissionResponse::Deny => return AppDecision::Denied,
        PermissionResponse::Allow => {}
        PermissionResponse::Default => allowed_all = false,
      }
    }

    if asked && allowed_all {
      AppDecision::Allowed
    } else {
      AppDecision::NoOpinion
    }
  }
}

/// Whether answering `requested` through [`MediaAccessCallback::cont`] would hand
/// the page a desktop stream, which is never this handler's to give.
///
/// CEF builds the granted stream straight from the mask: a set
/// `DESKTOP_VIDEO_CAPTURE` bit with no requested device id synthesises a
/// `DesktopMediaID(TYPE_SCREEN, kFullDesktopScreenId)` and returns it, so
/// `getDisplayMedia()` resolves with the whole desktop and *no picker at all*. A
/// [`PermissionKind`] names no screen, window or tab, so an app writing
/// `.on_permission_request(|_| PermissionResponse::Allow)` would silently give any
/// page in the webview a full-desktop stream. Deferring to CEF keeps its picker in
/// front of the user, which is the only thing that can name what is shared.
///
/// The whole request is deferred, never a part of it: CEF requires
/// `allowed_permissions` to equal `required_permissions` for a request carrying the
/// device capture bits, so granting the device half of a mixed mask while
/// withholding the desktop half is not a legal answer.
///
/// A `Deny` is unaffected: `cont(0)` refuses every bit in the request, desktop
/// capture included.
fn grants_desktop_capture(requested: u32) -> bool {
  requested & DESKTOP_CAPTURE != 0
}

/// The individual permission types set in a CEF request bitmask.
fn requested_permissions(requested: u32) -> impl Iterator<Item = u32> {
  (0..u32::BITS)
    .map(move |bit| requested & (1 << bit))
    .filter(|permission| *permission != 0)
}

/// The [`PermissionKind`] of one `cef_permission_request_types_t` value.
fn permission_kind(permission: u32) -> PermissionKind {
  lookup_permission_kind(PERMISSION_KINDS, permission)
}

/// The [`PermissionKind`] of one `cef_media_access_permission_types_t` value.
fn media_permission_kind(permission: u32) -> PermissionKind {
  lookup_permission_kind(MEDIA_PERMISSION_KINDS, permission)
}

fn lookup_permission_kind(table: &[(u32, PermissionKind)], permission: u32) -> PermissionKind {
  table
    .iter()
    .find(|(candidate, _)| *candidate == permission)
    .map(|(_, kind)| *kind)
    .unwrap_or(PermissionKind::Other)
}

/// The content settings recording granted media capture.
///
/// Desktop capture has none: `getDisplayMedia` is gated by Chromium's source
/// picker rather than by a content setting, so there is nothing to record for it.
fn media_content_settings(granted: u32) -> Vec<ContentSettingTypes> {
  let mut settings = Vec::with_capacity(2);
  if granted & AUDIO_CAPTURE != 0 {
    settings.push(ContentSettingTypes::MEDIASTREAM_MIC);
  }
  if granted & VIDEO_CAPTURE != 0 {
    settings.push(ContentSettingTypes::MEDIASTREAM_CAMERA);
  }
  settings
}

/// The host of `browser`, when CEF hands one out.
fn browser_host(browser: Option<&mut Browser>) -> Option<BrowserHost> {
  browser.and_then(|browser| browser.host())
}

/// Whether `host` uses the Alloy runtime style, which provides no permission UI.
///
/// A browser whose host CEF did not hand out reports `false`, so that permission
/// handling is deferred to CEF, which is correct for the Chrome style Tauri
/// webviews use by default.
fn is_alloy_style(host: Option<&BrowserHost>) -> bool {
  host.is_some_and(|host| host.runtime_style() == RuntimeStyle::ALLOY)
}

/// Records granted media capture as content settings for `requesting_origin`.
///
/// `MediaAccessCallback::cont` grants the stream and nothing else: the grant is
/// invisible to Chromium's permission layer, so `navigator.permissions.query()`
/// keeps reporting `prompt` and `enumerateDevices()` keeps returning a redacted
/// list even though `getUserMedia` works. Writing the content setting is what
/// Chrome style does when the user accepts its prompt.
///
/// The permission *prompt* path must not use this: `cont(ACCEPT)` already persists
/// the grant, and the secondary pattern below is a wildcard — harmless for the two
/// media settings, which Chromium scopes to the requesting origin alone, but wrong
/// for anything it scopes to an (origin, top-level site) pair.
///
/// # The setting outlives the answer that wrote it
///
/// The media path is consulted on every `getUserMedia()` call, so a handler may
/// allow once and deny afterwards. Denying still refuses the stream, but the
/// content setting stays ALLOW, so `navigator.permissions.query()` keeps reporting
/// `granted` and `enumerateDevices()` keeps returning unredacted device labels for
/// that origin. An application that revokes camera or microphone access for good
/// should rewrite the setting itself; see the module docs.
///
/// Does nothing when the origin is unknown, because `set_content_setting` with no URL
/// changes the default for every origin rather than for this one, and nothing when CEF
/// handed out no host, because the request context is reached through it.
fn allow_content_settings(
  host: Option<&BrowserHost>,
  requesting_origin: Option<&CefString>,
  settings: &[ContentSettingTypes],
) {
  if requesting_origin.is_none() || settings.is_empty() {
    return;
  }

  let Some(context) = host.and_then(|host| host.request_context()) else {
    return;
  };

  for setting in settings {
    context.set_content_setting(
      requesting_origin,
      None,
      *setting,
      ContentSettingValues::ALLOW,
    );
  }
}
