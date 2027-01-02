//! The local browser engine. Rust owns every lit tab: a child webview of the main window, one
//! request context per workspace (its profile folder under the app's CEF root), positioned in the
//! page region React reports. React drives it through the `browser_*` commands and hears back on
//! the `browser-event` event. A tab is only a record until `browser_open` lights it.
//!
//! Several pages can be on screen at once, each in a rect of its own (`browser_place`, up to [`MAX_PLACED`]). One page shown alone in the page region
//! (`browser_show`, `browser_open`, `browser_set_rect`) is the one-entry case of the same set, and is what every plain tab uses.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Instant;

use serde::{Deserialize, Serialize};
use tauri::webview::{DownloadEvent, NewWindowResponse, PageLoadEvent, WebviewBuilder};
use tauri::{AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, Rect, State, Webview, WebviewUrl};

use crate::logutil;

/// Most lit tabs at once when the machine's memory cannot be read and the app has not set a number; see [`lit_budget`].
const DEFAULT_WARM: usize = 12;
/// The number of lit tabs the app asked to keep ([`browser_set_warm_limit`]); 0 leaves it to the machine's memory.
static WARM_LIMIT: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);
/// While the system is critically short of memory, lit tabs are discarded down to this many and no further.
const PRESSURE_FLOOR: usize = 4;
/// Pinned tabs, as the app last said ([`browser_set_pinned`]): discarded only when no other tab can be.
static PINNED: Mutex<Vec<String>> = Mutex::new(Vec::new());
/// Tabs whose page is making sound: never discarded to make room.
static PLAYING: Mutex<Vec<String>> = Mutex::new(Vec::new());

/// Script popups (`window.open` with a size) a tab has opened, and when. The popup is a real window of the engine with `window.opener` linked, talking to its opener
/// until it closes itself, so the opener is not discarded while it may still be doing that.
static POPUP_OPENERS: Mutex<Vec<(String, Instant)>> = Mutex::new(Vec::new());
/// Window-open requests seen lately (opener, address, when): one request is one popup or one tab, and a repeat of it inside {@link REQUEST_REPEAT} is the same request.
static RECENT_REQUESTS: Mutex<Vec<(String, String, Instant)>> = Mutex::new(Vec::new());
const REQUEST_REPEAT: std::time::Duration = std::time::Duration::from_millis(2_000);
const POPUP_GRACE: std::time::Duration = std::time::Duration::from_secs(600);
/// A tab on screen this recently is never discarded.
const RECENT_USE: std::time::Duration = std::time::Duration::from_secs(600);

/// Whether a window-open request is new, and remembers it. The same opener asking for the same address again within {@link REQUEST_REPEAT} is the first request repeated.
fn fresh_request(seen: &mut Vec<(String, String, Instant)>, opener: &str, url: &str, now: Instant) -> bool {
    seen.retain(|(_, _, at)| now.duration_since(*at) < REQUEST_REPEAT);
    if seen.iter().any(|(o, u, _)| o == opener && u == url) {
        return false;
    }
    seen.push((opener.to_string(), url.to_string(), now));
    true
}

/// When each tab's page was last pressed or had Enter or Space pressed in it (tab, when), for telling a window a person asked for from one a script opened on its own.
static LAST_PRESS: Mutex<Vec<(String, Instant)>> = Mutex::new(Vec::new());
/// How long after a press a new window still counts as asked for by it: the time Chromium itself gives a press (a page may fetch an address first, then open it).
const PRESS_ACTIVE: std::time::Duration = std::time::Duration::from_secs(5);

/// Notes that `tab`'s page was pressed just now.
pub(crate) fn note_press(tab: &str) {
    let now = Instant::now();
    let mut presses = LAST_PRESS.lock().unwrap_or_else(|e| e.into_inner());
    presses.retain(|(t, at)| t != tab && now.duration_since(*at) < PRESS_ACTIVE);
    presses.push((tab.to_string(), now));
}

/// Whether `tab` was pressed within [`PRESS_ACTIVE`].
fn pressed_lately(presses: &[(String, Instant)], tab: &str, now: Instant) -> bool {
    presses.iter().any(|(t, at)| t == tab && now.duration_since(*at) < PRESS_ACTIVE)
}

/// What becomes of a page's request for a new window.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum NewWindow {
    /// A window of the engine's own, linked to its opener: a sign-in or OAuth window, which was given a size.
    Popup,
    /// A tab beside the opener. `background`: no press asked for it, so it opens without taking the screen.
    Tab { background: bool },
    /// A blank window with no size (`window.open("about:blank")`, the first step of a two-step open). The engine keeps it unseen and asks again, through
    /// this same decision, when the page gives it its first real address.
    Held,
    /// Not opened, and why.
    Deny(&'static str),
}

impl NewWindow {
    /// The decision as the log tells it: `allow:popup`, `allow:held`, `allow:tab`, `allow:background_tab` or `deny:<reason>`.
    fn words(self) -> String {
        match self {
            NewWindow::Popup => "allow:popup".into(),
            NewWindow::Held => "allow:held".into(),
            NewWindow::Tab { background: false } => "allow:tab".into(),
            NewWindow::Tab { background: true } => "allow:background_tab".into(),
            NewWindow::Deny(reason) => format!("deny:{reason}"),
        }
    }
}

/// Decides a window-open request. A page's request always opens something, with two exceptions: the page is no tab's (a spare, which runs no site), and the
/// request is a repeat of one that was just opened (`fresh` is false). A request no press asked for is not refused; it opens in the background.
/// A `blank` request has no address yet, so it is neither a repeat nor remembered (`fresh` does not apply): sized, it is a window of the engine's own; unsized, it is held.
fn decide_new_window(opener_known: bool, blank: bool, sized: bool, pressed: bool, fresh: bool) -> NewWindow {
    if !opener_known {
        NewWindow::Deny("no_tab")
    } else if blank {
        if sized { NewWindow::Popup } else { NewWindow::Held }
    } else if !fresh {
        NewWindow::Deny("repeat")
    } else if sized {
        NewWindow::Popup
    } else {
        NewWindow::Tab { background: !pressed }
    }
}

/// The tab shown by the view labelled `view`, from the tab -> view table.
fn tab_of_view(pages: &HashMap<String, String>, view: &str) -> Option<String> {
    pages.iter().find(|(_, label)| label.as_str() == view).map(|(tab, _)| tab.clone())
}

/// Whether `tab` opened a script popup lately enough that it may still be talking to it.
fn has_live_popup(openers: &[(String, Instant)], tab: &str, now: Instant) -> bool {
    openers.iter().any(|(t, at)| t == tab && now.duration_since(*at) < POPUP_GRACE)
}

/// Tabs with a navigation started and not finished, and the address it started at: a second main-frame request before it finishes is a redirect.
static NAVIGATING: Mutex<Vec<(String, String)>> = Mutex::new(Vec::new());

/// Notes a main-frame navigation request of `tab`; returns the address it started at when this one follows it before the load finished (a redirect).
fn note_navigation(navigating: &mut Vec<(String, String)>, tab: &str, url: &str) -> Option<String> {
    match navigating.iter_mut().find(|(t, _)| t == tab) {
        Some(entry) => {
            let from = std::mem::replace(&mut entry.1, url.to_string());
            (from != url).then_some(from)
        }
        None => {
            navigating.push((tab.to_string(), url.to_string()));
            None
        }
    }
}

/// The longest a page that is being opened is waited on for its first paint before it is put on screen anyway (a site that is slow to answer).
const PAINT_WAIT: std::time::Duration = std::time::Duration::from_millis(10_000);
/// The longest a page is waited on for a fresh frame before it is put on screen (a page too busy to draw is shown as it is).
const FRAME_WAIT: std::time::Duration = std::time::Duration::from_millis(150);
/// Resolves in the page once it has drawn a frame at its present size: the second animation frame after the call.
const FRAME_SCRIPT: &str = "new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(1))))";

/// Whether a tab's page has drawn something since it was opened, and the wake for whoever waits on that.
#[derive(Default)]
pub(crate) struct Painted(AtomicBool, tokio::sync::Notify);

impl Painted {
    fn mark(&self) {
        self.0.store(true, Ordering::SeqCst);
        self.1.notify_waiters();
    }
    fn is_set(&self) -> bool {
        self.0.load(Ordering::SeqCst)
    }
    async fn wait(&self) {
        loop {
            let notified = self.1.notified();
            if self.is_set() {
                return;
            }
            notified.await;
        }
    }
}

/// The most pages on screen at once: a composed tab has at most four panes.
pub(crate) const MAX_PLACED: usize = 4;

/// One page and where its view goes, as `browser_place` and `browser_set_rects` take them and `browser_placed` gives them.
#[derive(Clone, Deserialize, Serialize, Debug, PartialEq)]
pub struct PlacedView {
    pub tab: String,
    pub rect: PageRect,
}

/// Where a page view is kept while it is not the one on screen: at the page region's size, wholly to the left of the window. Every view that is hidden is here, and a
/// view being readied is shown here first, so the engine draws it at its real size while nothing of it can be seen; putting it on screen is then one move.
fn parked(rect: PageRect) -> PageRect {
    PageRect { x: -(rect.width + 64.0), ..rect }
}

/// Sets how many lit tabs are kept (2 to 48), for a device that says so itself; 0 goes back to the number the machine's memory gives.
#[tauri::command]
pub fn browser_set_warm_limit(limit: usize) {
    WARM_LIMIT.store(if limit == 0 { 0 } else { limit.clamp(2, 48) }, Ordering::SeqCst);
}

/// Names the pinned tabs, which are the last to be discarded.
#[tauri::command]
pub fn browser_set_pinned(tabs: Vec<String>) {
    *PINNED.lock().unwrap_or_else(|e| e.into_inner()) = tabs;
}

/// How pages are told to look, from the app's own theme: the colour scheme they see, and how long a page takes to fade in over the picture that stood in for it.
#[derive(Clone, Copy)]
struct Appearance {
    dark: bool,
    fade_ms: u32,
}
static APPEARANCE: Mutex<Option<Appearance>> = Mutex::new(None);

fn appearance() -> Option<Appearance> {
    *APPEARANCE.lock().unwrap_or_else(|e| e.into_inner())
}

/// The DevTools call that makes a page see `prefers-color-scheme` as the app's theme. It stays with the page through every navigation.
fn scheme_params(dark: bool) -> serde_json::Value {
    serde_json::json!({ "features": [{ "name": "prefers-color-scheme", "value": if dark { "dark" } else { "light" } }] })
}

async fn tell_scheme(wv: &Webview, dark: bool) {
    if let Err(e) = crate::sync::cdp(wv, "Emulation.setEmulatedMedia", scheme_params(dark)).await {
        logutil::emit("warn", format!("colour scheme for {}: {e}", wv.label()));
    }
}

/// The app's theme changed (or the UI started): every running page, and every spare, sees `prefers-color-scheme` dark or light to match, and pages made later
/// are told as they are made. `fade_ms` is how long a page fades in when it is put on screen (0 for none: reduced motion).
#[tauri::command]
pub async fn browser_set_appearance(app: AppHandle, state: State<'_, BrowserState>, dark: bool, fade_ms: u32) -> Result<(), String> {
    let changed = {
        let mut held = APPEARANCE.lock().unwrap_or_else(|e| e.into_inner());
        let changed = (*held).map(|look| look.dark) != Some(dark);
        *held = Some(Appearance { dark, fade_ms: fade_ms.min(1_000) });
        changed
    };
    if !changed {
        return Ok(());
    }
    let tabs: Vec<String> = state.lit.lock().unwrap().keys().cloned().collect();
    let mut views: Vec<Webview> = tabs.iter().filter_map(|tab| webview(&app, tab)).collect();
    views.extend(crate::warm::spare_views(&app));
    for wv in &views {
        tell_scheme(wv, dark).await;
    }
    logutil::emit_with("info", &format!("page_appearance dark={dark} pages={}", views.len()), Some("page_appearance"));
    Ok(())
}

/// What the system says about its memory now. `level` is the share of memory still free to use, in percent; `critical` is the system's own alarm.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub(crate) struct Memory {
    total: Option<u64>,
    level: Option<u32>,
    critical: bool,
}

#[cfg(target_os = "macos")]
fn read_memory() -> Memory {
    use std::ffi::{c_char, c_int, c_void, CStr};
    unsafe extern "C" {
        fn sysctlbyname(name: *const c_char, oldp: *mut c_void, oldlenp: *mut usize, newp: *mut c_void, newlen: usize) -> c_int;
    }
    fn read<T: Default>(name: &CStr) -> Option<T> {
        let mut value = T::default();
        let mut len = std::mem::size_of::<T>();
        // The value is a plain integer of exactly this size; anything else is treated as unread.
        let ok = unsafe { sysctlbyname(name.as_ptr(), (&mut value as *mut T).cast(), &mut len, std::ptr::null_mut(), 0) } == 0 && len == std::mem::size_of::<T>();
        ok.then_some(value)
    }
    Memory { total: read::<u64>(c"hw.memsize"), level: read::<u32>(c"kern.memorystatus_level"), critical: read::<u32>(c"kern.memorystatus_vm_pressure_level") == Some(4) }
}

#[cfg(target_os = "linux")]
fn read_memory() -> Memory {
    std::fs::read_to_string("/proc/meminfo").map(|text| parse_meminfo(&text)).unwrap_or_default()
}

#[cfg(not(any(target_os = "macos", target_os = "linux")))]
fn read_memory() -> Memory {
    Memory::default()
}

/// Linux's `/proc/meminfo` as a [`Memory`]: critical when under a twentieth of memory is available.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
fn parse_meminfo(text: &str) -> Memory {
    let kb = |key: &str| text.lines().find_map(|line| line.strip_prefix(key)).and_then(|rest| rest.trim().trim_end_matches("kB").trim().parse::<u64>().ok());
    let (total, available) = (kb("MemTotal:"), kb("MemAvailable:"));
    let level = match (total, available) {
        (Some(total), Some(available)) if total > 0 => Some((available * 100 / total) as u32),
        _ => None,
    };
    Memory { total: total.map(|k| k * 1024), level, critical: level.is_some_and(|l| l < 5) }
}

/// How many lit tabs this machine keeps: the app's own number when it set one, else two for each GiB of memory, between 8 and 32 (16 on an 8 GB Mac).
fn lit_budget(set: usize, total: Option<u64>) -> usize {
    if set > 0 {
        return set;
    }
    match total {
        Some(bytes) => ((bytes >> 30) as usize * 2).clamp(8, 32),
        None => DEFAULT_WARM,
    }
}

/// Why a tab should be discarded now, if one should: more are lit than the machine keeps, or the system is critically short of memory.
fn discard_reason(lit: usize, budget: usize, memory: Memory) -> Option<&'static str> {
    if lit > budget {
        Some("over_budget")
    } else if memory.critical && lit > PRESSURE_FLOOR {
        Some("memory_critical")
    } else {
        None
    }
}

/// One lit tab as the discard policy sees it. `protected`: on screen or about to be, loading, making sound, or with a popup of its own.
struct Candidate {
    tab: String,
    idle: std::time::Duration,
    pinned: bool,
    protected: bool,
}

/// The tabs that may be discarded, in the order to try them: never a protected one or one on screen within [`RECENT_USE`]; tabs that are not pinned first, and
/// of those the one left alone longest.
fn discard_order(mut candidates: Vec<Candidate>) -> Vec<Candidate> {
    candidates.retain(|c| !c.protected && c.idle > RECENT_USE);
    candidates.sort_by(|a, b| a.pinned.cmp(&b.pinned).then(b.idle.cmp(&a.idle)));
    candidates
}

/// Asked of a page before it is discarded: whether something typed into it has not been sent (a field that no longer holds what it was served with, or
/// text in an editor that has the caret), and how much its scripts hold.
const READING_SCRIPT: &str = "(()=>{const skip=['hidden','submit','button','checkbox','radio','search','password'];const dirty=[...document.querySelectorAll('textarea,input')].some((e)=>!skip.includes(e.type)&&e.value!==''&&e.value!==e.defaultValue);const a=document.activeElement;const editing=!!a&&a.isContentEditable&&a.textContent.trim()!=='';return JSON.stringify({typing:dirty||editing,heap:performance.memory?Math.round(performance.memory.usedJSHeapSize/1048576):null})})()";

/// The answer to [`READING_SCRIPT`] from the DevTools reply: (something typed is unsent, script heap in MiB). A reply that cannot be read counts as nothing typed.
fn parse_reading(raw: &[u8]) -> (bool, Option<u64>) {
    let reply: serde_json::Value = serde_json::from_slice(raw).unwrap_or_default();
    let inner: serde_json::Value = reply["result"]["value"].as_str().and_then(|text| serde_json::from_str(text).ok()).unwrap_or_default();
    (inner["typing"].as_bool().unwrap_or(false), inner["heap"].as_u64())
}

#[derive(Clone, Copy, Deserialize, Serialize, Debug, PartialEq)]
pub struct PageRect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

struct Lit {
    workspace: String,
    /// When the tab's page was last on screen: stamped as it is put there and again as it is taken off.
    last_shown: Instant,
}

/// What the newest show, hide, open or placement asked to have on screen.
#[derive(Default)]
struct Want {
    seq: u64,
    tabs: Vec<String>,
    /// The tab that request gave the keyboard to, if it gave it to one.
    focus: Option<String>,
}

#[derive(Default)]
pub struct BrowserState {
    lit: Mutex<HashMap<String, Lit>>,
    /// The pages on screen, and where each view was last put (none for a page shown before any region was reported).
    placed: Mutex<HashMap<String, Option<PageRect>>>,
    /// The page region: where a page shown alone goes.
    rect: Mutex<Option<PageRect>>,
    /// The rect of each page placed beside others (`browser_place`, `browser_set_rects`), with the number of the request that carried it. A page with none
    /// goes in the page region; there are none while one page is shown alone.
    slots: Mutex<HashMap<String, (u64, PageRect)>>,
    /// The radius each page's view has its bottom corners rounded by (`browser_round`); a page with none is a plain rectangle.
    corners: Mutex<HashMap<String, f64>>,
    /// The page whose view last took the keyboard, until the app's own view takes it back.
    focused: Mutex<Option<String>>,
    /// (workspace, origin, permission name) -> allowed, kept in `permissions.json` beside the profiles. Absent means the person is asked (`permission.rs`).
    pub(crate) permissions: Mutex<HashMap<(String, String, String), bool>>,
    /// The address each lit tab is on, for the origin a permission request is about.
    urls: Mutex<HashMap<String, String>>,
    /// Logins captured on submit and not yet saved, by tab. Never logged, never sent to React.
    pub(crate) logins: Mutex<HashMap<String, crate::chaavi_fill::CapturedLogin>>,
    /// The newest show, hide or open React asked for. An older one that lands later is ignored, so a slow open cannot show its page over the view that replaced it.
    seq: Mutex<u64>,
    /// The newest page region React reported, with the request number that carried it; an older report that arrives later is ignored.
    rect_seq: Mutex<u64>,
    /// The tabs the newest show, hide, open or placement asked to have on screen (none for a hide), with that request's number. Commands run concurrently
    /// and arrive in any order; this is what the newest of them wanted, whether or not its tabs are lit yet.
    want: Mutex<Want>,
    /// Tabs whose open is in flight; a show for one of them waits on that open instead of failing.
    opening: Mutex<std::collections::HashSet<String>>,
    /// tab -> the label of the view that shows it (a spare view keeps its own label when a tab claims it).
    pub(crate) pages: Mutex<HashMap<String, String>>,
    /// view label -> the secret name of the event its `page_keys.js` listens on for the app's undo.
    undo_events: Mutex<HashMap<String, String>>,
    /// tab -> whether its page has painted since it was opened; a page is first put on screen only once it has.
    painted: Mutex<HashMap<String, Arc<Painted>>>,
    pub(crate) warm: crate::warm::WarmState,
}

impl BrowserState {
    /// Records that request `seq` is now the newest; false when a newer one has already been seen.
    fn admit(&self, seq: u64) -> bool {
        let mut last = self.seq.lock().unwrap();
        if seq < *last {
            return false;
        }
        *last = seq;
        true
    }

    /// Notes what request `seq` asked to have on screen, and which of those it gave the keyboard to, unless a newer request has already said. True when it
    /// was noted.
    fn intend(&self, seq: u64, tabs: &[&str], focus: Option<&str>) -> bool {
        let mut want = self.want.lock().unwrap();
        if seq < want.seq {
            return false;
        }
        *want = Want { seq, tabs: tabs.iter().map(|tab| tab.to_string()).collect(), focus: focus.map(str::to_string) };
        true
    }

    /// Notes that request `seq` asked for one page alone in the page region (or for none): pages placed beside others lose their rects.
    fn intend_alone(&self, seq: u64, tab: Option<&str>, focus: bool) {
        if self.intend(seq, tab.as_slice(), tab.filter(|_| focus)) {
            self.slots.lock().unwrap().clear();
        }
    }

    fn wanted(&self, tab: &str) -> bool {
        self.want.lock().unwrap().tabs.iter().any(|wanted| wanted == tab)
    }

    /// The tab shown by the view labelled `view`.
    pub(crate) fn tab_of(&self, view: &str) -> Option<String> {
        tab_of_view(&self.pages.lock().unwrap_or_else(|e| e.into_inner()), view)
    }

    /// The workspace whose profile `tab`'s page runs in, while the tab is lit.
    pub(crate) fn workspace_of(&self, tab: &str) -> Option<String> {
        self.lit.lock().unwrap().get(tab).map(|lit| lit.workspace.clone())
    }

    /// The address `tab`'s page is on.
    pub(crate) fn url_of(&self, tab: &str) -> Option<String> {
        self.urls.lock().unwrap().get(tab).cloned()
    }

    /// Whether the newest request gave `tab` the keyboard.
    fn wants_focus(&self, tab: &str) -> bool {
        self.want.lock().unwrap().focus.as_deref() == Some(tab)
    }

    /// Forgets the request numbers seen so far: whoever asks next is the newest.
    fn forget_requests(&self) {
        *self.seq.lock().unwrap() = 0;
        *self.rect_seq.lock().unwrap() = 0;
        *self.want.lock().unwrap() = Want::default();
        self.slots.lock().unwrap().clear();
    }

    /// Keeps `rect` as `tab`'s own rect unless a newer request (`seq`) has already given it one. True when it was kept.
    fn set_slot(&self, seq: u64, tab: &str, rect: PageRect) -> bool {
        let mut slots = self.slots.lock().unwrap();
        if slots.get(tab).is_some_and(|(last, _)| seq < *last) {
            return false;
        }
        slots.insert(tab.to_string(), (seq, rect));
        true
    }

    /// Makes `views` the pages with a rect of their own, as request `seq` placed them: a rect a newer request gave one of them stays, and the rect of a
    /// page that is not among them goes.
    fn set_slots(&self, seq: u64, views: &[PlacedView]) {
        self.slots.lock().unwrap().retain(|tab, _| views.iter().any(|view| view.tab == *tab));
        for view in views {
            self.set_slot(seq, &view.tab, view.rect);
        }
    }

    /// Where `tab`'s view goes: its own rect when it is placed beside others, else the page region.
    fn rect_of(&self, tab: &str) -> Option<PageRect> {
        let own = self.slots.lock().unwrap().get(tab).map(|(_, rect)| *rect);
        own.or(*self.rect.lock().unwrap())
    }

    /// Keeps `rect` as the page region unless a newer report (`seq`) has already been kept.
    pub(crate) fn set_rect(&self, seq: u64, rect: PageRect) -> bool {
        let mut last = self.rect_seq.lock().unwrap();
        if seq < *last {
            return false;
        }
        *last = seq;
        *self.rect.lock().unwrap() = Some(rect);
        true
    }
}

/// What React hears. `tab` is the id React gave `browser_open`.
#[derive(Clone, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum BrowserEvent {
    State {
        tab: String,
        url: Option<String>,
        title: Option<String>,
        loading: Option<bool>,
        can_back: Option<bool>,
        can_forward: Option<bool>,
        favicon: Option<String>,
    },
    /// How far a tab's page load has come, 0 to 1, as the engine counts it.
    Progress { tab: String, value: f64 },
    /// A page asked for a new window (window.open, target=_blank): React adopts it as a tab. `background`: no press asked for it, so the tab opens without being shown.
    Popup { opener: String, url: String, background: bool },
    Download { tab: String, url: String, state: String, path: Option<String> },
    /// A page asked for `permissions` (`microphone`, `camera`, `geolocation`, `notifications`, `clipboardread`, ...) and is waiting; answered with
    /// `browser_permission_answer`. `origin` is the site of the tab's page, which the answer is kept for.
    Permission { id: u64, tab: String, workspace: String, origin: String, permissions: Vec<String> },
    /// The page moved on from the permission request it was waiting on.
    PermissionEnded { id: u64, tab: String },
    /// The page was allowed `permission` (`microphone` or `camera`) but the operating system refuses it to the app, so the page was refused.
    PermissionRefused { tab: String, permission: String },
    /// A page submitted a login and then moved on (it navigated to a page with no password field, or its form went away). Only the site, the username and whether
    /// it was a password change (`change`: the password is the new one) are told; React decides whether Chaavi holds it already. The password stays in this
    /// process until saved, compared or dropped.
    LoginSubmitted { tab: String, host: String, username: String, change: bool },
    /// A browser-level chord (the modifier plus `key`) pressed while a page had focus; React runs it as it would a press in its own window.
    Key { tab: String, key: String },
    /// Whether the page is making sound.
    Audio { tab: String, playing: bool },
    /// The page was pressed.
    PageDown { tab: String },
    /// The page was scrolled with the wheel; told at most a few times a second.
    PageScroll { tab: String },
    /// The page was right-clicked and did not take the click itself (`page_menu.rs`): what is under the pointer, at `x`, `y` in the page view's own
    /// logical pixels. `edit` is what an editable field can do now (undo 1, redo 2, cut 4, copy 8, paste 16, select all 64, rich text 256). Answered
    /// with `browser_page_menu_answer`.
    PageMenu {
        id: u64,
        tab: String,
        x: i32,
        y: i32,
        link: String,
        media: String,
        source: String,
        has_image: bool,
        selection: String,
        editable: bool,
        edit: u32,
        misspelled: String,
        suggestions: Vec<String>,
        page_url: String,
        frame_url: String,
        inspect: bool,
    },
    /// A page asked for a passkey of the site `rp_id` and is waiting, under this `request`. `op` `get` is a sign-in, answered with `browser_passkey`; `allow`
    /// holds the credential ids the site accepts (standard base64), empty when it accepts any. `op` `create` is a new passkey for the account `user_name`,
    /// answered with `browser_passkey_make`; `exclude` holds the credential ids the site says the account has already.
    Passkey { tab: String, op: String, rp_id: String, allow: Vec<String>, exclude: Vec<String>, user_name: String, request: String },
    /// The page moved on from the passkey request it was waiting on.
    PasskeyEnded { tab: String },
    /// A page asked to share the screen; answered with `browser_display_answer`.
    Display { id: u64, origin: String, wants_audio: bool },
    /// Sign-in sync has a problem the person should know about, by error code.
    SyncProblem { workspace: String, code: String },
    /// A pull or push of a workspace's sign-ins went through, ending any problem told of it.
    SyncRecovered { workspace: String },
    /// A workspace's browser changed readiness: its engine (spare page, request context) and its sign-in sync.
    Warm { workspace: String, engine: crate::warm::Engine, sync: crate::warm::SyncReady },
    /// A tab could not be navigated to its address after its page was claimed.
    OpenFailed { tab: String, message: String },
    /// The tab's page was closed to give its memory back; its pointer stays. Nobody is told: the tab loads again when it is chosen.
    Discarded { tab: String, reason: String },
    /// The page entered or left the HTML full screen of one of its elements (a video). The runtime puts the window full screen itself; React gives the page the whole window.
    PageFullscreen { tab: String, on: bool },
    /// The tab's page view took the keyboard: it was pressed, or given it (`browser_show`, `browser_place`). With several pages on screen this is the one
    /// the keys, the header and the menus belong to.
    Focus { tab: String },
}

pub(crate) fn label(tab: &str) -> String {
    let safe: String = tab.chars().map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' { c } else { '_' }).collect();
    format!("page-{safe}")
}

fn emit(app: &AppHandle, event: BrowserEvent) {
    // The runtime loads an internal data: placeholder before the real page; it is not a tab URL.
    if let BrowserEvent::State { url: Some(u), .. } = &event {
        if u.starts_with("data:") {
            return;
        }
    }
    if let Err(e) = app.emit("browser-event", event) {
        logutil::emit("error", format!("browser event: {e}"));
    }
}

/// One line of flash diagnostics (`view_flash`): every native view that is created, shown, hidden, moved or left alone, so a flicker can be matched to what caused it.
pub(crate) fn flash(kind: &str, detail: &str) {
    if matches!(kind, "hide" | "show" | "hide_all") {
        crate::layering::note_swap();
    }
    let line = format!("{kind} {detail}");
    logutil::breadcrumb(&line);
    logutil::emit_with("info", &line, Some("native_op"));
}

/// Every operation on a native view (show, hide, move, close, create) runs under this one lock, so a close can never interleave with a show, a hide or a move on the same view.
static NATIVE: Mutex<()> = Mutex::new(());
/// Labels of views being closed: no operation is sent to one until the engine has let it go.
static CLOSING: Mutex<Vec<String>> = Mutex::new(Vec::new());

/// Takes the native-view lock. Hold it only across the synchronous calls, never across an await, and never from a thread the engine's own callbacks run on.
pub(crate) fn native() -> std::sync::MutexGuard<'static, ()> {
    NATIVE.lock().unwrap_or_else(|e| e.into_inner())
}

/// Marks `label` as closing, from just before it is closed until the engine no longer holds it.
pub(crate) fn mark_closing(label: &str) {
    CLOSING.lock().unwrap_or_else(|e| e.into_inner()).push(label.to_string());
}

/// Forgets a closing mark: a view is being made under the same label.
pub(crate) fn clear_closing(label: &str) {
    CLOSING.lock().unwrap_or_else(|e| e.into_inner()).retain(|l| l != label);
}

/// Whether `label` was closed or is closing; the mark is dropped once the engine has let the view go.
pub(crate) fn is_closing(app: &AppHandle, label: &str) -> bool {
    closing_with(label, |l| app.get_webview(l).is_some())
}

/// [`is_closing`] with the engine's answer to "is this view still held" given as `held`.
fn closing_with(label: &str, held: impl Fn(&str) -> bool) -> bool {
    let mut closing = CLOSING.lock().unwrap_or_else(|e| e.into_inner());
    if !closing.iter().any(|l| l == label) {
        return false;
    }
    if !held(label) {
        closing.retain(|l| l != label);
        return false;
    }
    true
}

fn bounds(rect: PageRect) -> Rect {
    Rect {
        position: LogicalPosition::new(rect.x, rect.y).into(),
        size: LogicalSize::new(rect.width, rect.height).into(),
    }
}

/// The lit tabs that run in `workspace`'s profile.
pub(crate) fn lit_tabs_of(app: &AppHandle, workspace: &str) -> Vec<String> {
    app.state::<BrowserState>().lit.lock().unwrap().iter().filter(|(_, l)| l.workspace == workspace).map(|(t, _)| t.clone()).collect()
}

/// The view that shows `tab`, if it is lit.
pub(crate) fn webview(app: &AppHandle, tab: &str) -> Option<Webview> {
    let label = app.state::<BrowserState>().pages.lock().unwrap().get(tab).cloned()?;
    if is_closing(app, &label) {
        return None;
    }
    app.get_webview(&label)
}

pub(crate) fn page(app: &AppHandle, tab: &str) -> Result<Webview, String> {
    webview(app, tab).ok_or_else(|| format!("tab {tab} is not lit"))
}

/// The tab a page answers to. A spare page has none until a tab claims it; `live` turns on when the claim starts the real navigation,
/// so the blank page that comes first is never reported as the tab's.
#[derive(Clone, Default)]
pub(crate) struct TabId(Arc<Mutex<Option<String>>>, Arc<AtomicBool>, Arc<(AtomicBool, tokio::sync::Notify)>);

impl TabId {
    pub(crate) fn get(&self) -> Option<String> {
        self.0.lock().unwrap().clone()
    }
    /// The tab, once its real navigation has begun.
    fn live(&self) -> Option<String> {
        if self.1.load(Ordering::SeqCst) { self.get() } else { None }
    }
    pub(crate) fn claim(&self, tab: &str) {
        *self.0.lock().unwrap() = Some(tab.to_string());
    }
    pub(crate) fn go_live(&self) {
        self.1.store(true, Ordering::SeqCst);
    }
    fn mark_blank(&self) {
        self.2 .0.store(true, Ordering::SeqCst);
        self.2 .1.notify_waiters();
    }
    /// Resolves once the page's first, blank document has loaded, so a navigation sent after it cannot be swallowed by it.
    async fn blank_loaded(&self) {
        loop {
            let notified = self.2 .1.notified();
            if self.2 .0.load(Ordering::SeqCst) {
                return;
            }
            notified.await;
        }
    }
}

/// A page view for `workspace`'s profile, hidden and blank, with everything a tab needs already running: its request context, the
/// DevTools listener, the login-capture binding. Returns the view and the id a tab sets when it claims it.
pub(crate) async fn build_page(app: &AppHandle, workspace: &str, label: String, rect: PageRect) -> Result<(Webview, TabId), String> {
    let window = app.get_window("main").ok_or("engine_failed: the main window is missing")?;
    let tabid = TabId::default();
    let (a_state, a_title, a_load, a_new, a_dl) = (app.clone(), app.clone(), app.clone(), app.clone(), app.clone());
    let (t_nav, t_title, t_load, t_new, t_dl) = (tabid.clone(), tabid.clone(), tabid.clone(), tabid.clone(), tabid.clone());
    let ws_nav = workspace.to_string();
    let ws_load = workspace.to_string();
    let blank = "about:blank".parse::<tauri::Url>().map_err(|e| e.to_string())?;
    let view = label.clone();
    use tauri_runtime_cef::WebviewBuilderCefExt;
    let mut builder = WebviewBuilder::new(label, WebviewUrl::External(blank))
        .data_directory(PathBuf::from(format!("ws-{workspace}")))
        // Made outside the window: a new view is visible and above everything until it is hidden, and this one is blank.
        .bounds(bounds(parked(rect)))
        .on_navigation(move |u| {
            if !matches!(u.scheme(), "http" | "https" | "about" | "data") {
                logutil::emit("warn", format!("blocked a page from navigating to a {} address", u.scheme()));
                return false;
            }
            if let Some(tab) = t_nav.live() {
                if let Some(from) = note_navigation(&mut NAVIGATING.lock().unwrap_or_else(|e| e.into_inner()), &tab, u.as_str()) {
                    logutil::emit_with("info", &format!("nav_redirect tab={tab} from={from} to={u}"), Some("nav_redirect"));
                }
                // Before the page runs: the engine's own permission answers for the site it is going to are the kept ones.
                if let Ok(view) = page(&a_state, &tab) {
                    crate::permission::sync_site(&a_state, &view, &ws_nav, u.as_str());
                }
                emit(&a_state, BrowserEvent::State { tab, url: Some(u.to_string()), title: None, loading: None, can_back: None, can_forward: None, favicon: None });
            }
            true
        })
        .on_load_progress({
            let (app, tab) = (app.clone(), tabid.clone());
            // The engine reports far more often than a line can show: a step is told when it is a hundredth on, and the end always.
            let told = Mutex::new(0.0_f64);
            move |value| {
                let mut told = told.lock().unwrap_or_else(|e| e.into_inner());
                if (value - *told).abs() < 0.01 && value < 1.0 {
                    return;
                }
                *told = value;
                if let Some(tab) = tab.live() {
                    emit(&app, BrowserEvent::Progress { tab, value });
                }
            }
        })
        .on_document_title_changed(move |_, title| {
            if let Some(tab) = t_title.live() {
                emit(&a_title, BrowserEvent::State { tab, url: None, title: Some(title), loading: None, can_back: None, can_forward: None, favicon: None });
            }
        })
        .on_page_load(move |wv, payload| {
            if payload.event() == PageLoadEvent::Finished && payload.url().as_str() == "about:blank" {
                t_load.mark_blank();
            }
            let Some(tab) = t_load.live() else { return };
            let loading = payload.event() == PageLoadEvent::Started;
            if loading {
                crate::permission::forget_tab(&a_load, &tab);
            }
            if !loading {
                NAVIGATING.lock().unwrap_or_else(|e| e.into_inner()).retain(|(t, _)| *t != tab);
                // A page that finished loading without reporting a paint (an empty page, a document the paint observer cannot see) is as drawn as it will be.
                mark_painted(&a_load, &tab);
            }
            a_load.state::<BrowserState>().urls.lock().unwrap().insert(tab.clone(), payload.url().to_string());
            if !loading {
                a_load.state::<crate::sync::SyncState>().mark_dirty(&ws_load);
            }
            emit(&a_load, BrowserEvent::State { tab: tab.clone(), url: Some(payload.url().to_string()), title: None, loading: Some(loading), can_back: None, can_forward: None, favicon: None });
            if !loading {
                // Blocking getters must stay off CEF's UI thread.
                let app = a_load.clone();
                std::thread::spawn(move || {
                    let (back, fwd) = (wv.can_go_back().ok(), wv.can_go_forward().ok());
                    emit(&app, BrowserEvent::State { tab: tab.clone(), url: None, title: None, loading: None, can_back: back, can_forward: fwd, favicon: None });
                    let js = "(()=>{const l=document.querySelector('link[rel~=\"icon\"]');return new URL(l?l.getAttribute('href'):'/favicon.ico',location.href).href})()";
                    let (app2, tab2) = (app.clone(), tab.clone());
                    let _ = wv.eval_with_callback(js, move |v| {
                        let icon: String = serde_json::from_str(&v).unwrap_or_default();
                        if !icon.is_empty() {
                            let (handle, id, url) = (app2.clone(), tab2.clone(), icon.clone());
                            tauri::async_runtime::spawn(async move { crate::sync::upload_favicon(&handle, &id, &url).await });
                            emit(&app2, BrowserEvent::State { tab: tab2.clone(), url: None, title: None, loading: None, can_back: None, can_forward: None, favicon: Some(icon) });
                        }
                    });
                });
            }
        })
        .on_new_window(move |url, features| {
            // Every request is logged with what was decided, so a link that did not open is never a mystery.
            let opener = t_new.get().or_else(|| tab_of_view(&a_new.state::<BrowserState>().pages.lock().unwrap_or_else(|e| e.into_inner()), &view));
            let sized = features.size().is_some();
            let blank = url.as_str() == "about:blank";
            let now = Instant::now();
            // Only a request that is opened is remembered, so a repeat is refused only when the first one opened. A blank one has no address to repeat.
            let fresh = blank || opener.as_deref().is_some_and(|o| fresh_request(&mut RECENT_REQUESTS.lock().unwrap_or_else(|e| e.into_inner()), o, url.as_str(), now));
            let pressed = opener.as_deref().is_some_and(|o| pressed_lately(&LAST_PRESS.lock().unwrap_or_else(|e| e.into_inner()), o, now));
            let decision = decide_new_window(opener.is_some(), blank, sized, pressed, fresh);
            logutil::emit_with(
                "info",
                &format!("window_open_request opener={} view={view} url={url} sized={sized} pressed={pressed} decision={}", opener.as_deref().unwrap_or("none"), decision.words()),
                Some("window_open_request"),
            );
            let Some(opener) = opener else { return NewWindowResponse::Deny };
            match decision {
                NewWindow::Popup => {
                    // A popup that was given a size is an OAuth or sign-in window: the engine opens it as a real window of the same profile, with `window.opener`,
                    // `postMessage` and `window.close()` working against its opener.
                    POPUP_OPENERS.lock().unwrap_or_else(|e| e.into_inner()).push((opener.clone(), now));
                    logutil::emit_with("info", &format!("popup_created opener={opener} url={url}"), Some("popup_created"));
                    NewWindowResponse::Allow
                }
                NewWindow::Held => NewWindowResponse::Allow,
                NewWindow::Tab { background } => {
                    // The engine's own window is refused because the app opens the address as a tab instead.
                    emit(&a_new, BrowserEvent::Popup { opener, url: url.to_string(), background });
                    NewWindowResponse::Deny
                }
                NewWindow::Deny(_) => NewWindowResponse::Deny,
            }
        })
        .on_download(move |_, event| {
            let Some(tab) = t_dl.get() else { return false };
            match event {
                DownloadEvent::Requested { url, destination } => {
                    let dir = a_dl.path().download_dir().unwrap_or_else(|_| std::env::temp_dir());
                    let name = destination.file_name().map(|n| n.to_os_string()).unwrap_or_else(|| "download".into());
                    *destination = unique_path(&dir, &name);
                    emit(&a_dl, BrowserEvent::Download { tab, url: url.to_string(), state: "started".into(), path: Some(destination.display().to_string()) });
                }
                DownloadEvent::Finished { url, path, success } => {
                    emit(&a_dl, BrowserEvent::Download { tab, url: url.to_string(), state: if success { "done" } else { "failed" }.into(), path: path.map(|p| p.display().to_string()) });
                }
                _ => {}
            }
            true
        });
    // BINDING: the page reaches this process through a DevTools binding, not the console, which CEF writes to its log.
    let binding = format!("__dadi{}", &uuid_like());
    let chords = serde_json::to_string(&PAGE_CHORDS[..]).map_err(|e| e.to_string())?;
    let nonce = format!("{}{}", uuid_like(), uuid_like());
    // Its own secret, not the chord nonce: it passes through the page's globals when sent, so a page that reads it can at most ask for an undo.
    let undo_event = format!("dadi-undo-{}{}", uuid_like(), uuid_like());
    let keys = include_str!("page_keys.js")
        .replace("__CHORDS__", &chords)
        .replace("__NONCE__", &serde_json::to_string(&nonce).map_err(|e| e.to_string())?)
        .replace("__UNDO__", &serde_json::to_string(&undo_event).map_err(|e| e.to_string())?);
    let script = format!("{}\n{}\n{}\n{}\n{}\n{}", include_str!("page_native_restore.js"), include_str!("login_capture.js"), include_str!("form_watch.js"), include_str!("links.js"), include_str!("paint.js"), keys).replace("__LOGIN_FORM__", crate::chaavi_fill::LOGIN_FORM);
    builder = builder.initialization_script(script.replace("__BINDING__", &serde_json::to_string(&binding).map_err(|e| e.to_string())?));
    builder = builder.initialization_script_for_all_frames(include_str!("page_media.js"));
    let created = window.add_child(builder).map_err(|e| format!("engine_failed: create a page for workspace {workspace}: {e}"))?;
    app.state::<BrowserState>().undo_events.lock().unwrap().insert(created.label().to_string(), undo_event);
    crate::chaavi_fill::watch_logins(app, &created, &tabid, &binding, &nonce).await;
    tokio::time::timeout(std::time::Duration::from_secs(10), tabid.blank_loaded()).await.map_err(|_| format!("engine_failed: the page for workspace {workspace} never finished its first load"))?;
    if let Some(look) = appearance() {
        tell_scheme(&created, look.dark).await;
    }
    created.hide().map_err(|e| e.to_string())?;
    Ok((created, tabid))
}

/// Lights `tab`: gives it a page in `workspace`'s profile at `url` and puts it in the page region once it has painted, unless a newer show or hide (`seq`) has been
/// asked for since. It answers when the page is on screen. The page that was on screen is hidden at once, so until the new one has painted the region is the app's
/// own drawing (the tab's kept picture), never a blank view and never the page that was left.
/// The page is the workspace's warm spare when there is one (created at start, hidden, blank), so this is a claim and a navigation, never a cold engine.
/// The page opens once the workspace's sign-ins have settled, or after 400 ms if they have not: a slow or dead Nas never holds a tab back.
/// A tab that is already lit is shown instead, which is what a reloaded UI asks for.
///
/// `beside` (false when absent) lights the page for a placement of several (`browser_place`): nothing on screen is touched, `rect` is the tab's own
/// unless a newer request gave it one, and the page is put on screen only if the newest placement holds the tab, with the keyboard only if that gave it.
#[tauri::command]
pub async fn browser_open(app: AppHandle, state: State<'_, BrowserState>, tab: String, workspace: String, url: String, rect: PageRect, seq: u64, beside: Option<bool>) -> Result<(), String> {
    let parsed = url.parse::<tauri::Url>().map_err(|e| format!("bad url {url}: {e}"))?;
    if !matches!(parsed.scheme(), "http" | "https" | "about") {
        return Err(format!("scheme {} is not allowed in a tab", parsed.scheme()));
    }
    let alone = !beside.unwrap_or(false);
    if alone {
        state.admit(seq);
        state.intend_alone(seq, Some(&tab), true);
        state.set_rect(seq, rect);
    } else {
        state.set_slot(seq, &tab, rect);
    }
    let focus = |state: &BrowserState| alone || state.wants_focus(&tab);
    if page(&app, &tab).is_ok() {
        return if state.wanted(&tab) { present(&app, &state, &tab, focus(&state)).await } else { Ok(()) };
    }
    if alone && state.wanted(&tab) {
        hide_visible(&app, &state, "hide");
    }
    struct Opening<'a>(&'a BrowserState, String);
    impl Drop for Opening<'_> {
        fn drop(&mut self) {
            self.0.opening.lock().unwrap().remove(&self.1);
        }
    }
    state.opening.lock().unwrap().insert(tab.clone());
    let _opening = Opening(&state, tab.clone());
    let lock = crate::warm::workspace_lock(&app, &workspace);
    let guard = lock.lock().await;
    if page(&app, &tab).is_ok() {
        return if state.wanted(&tab) { present(&app, &state, &tab, focus(&state)).await } else { Ok(()) };
    }
    let rect = state.rect_of(&tab).unwrap_or(rect);
    let (created, tabid) = match crate::warm::take_spare(&app, &workspace) {
        Some(spare) => spare,
        None => {
            let fresh = format!("{}-{}", label(&tab), crate::warm::next_id(&app));
            let (wv, id) = build_page(&app, &workspace, fresh, rect).await?;
            (wv, id)
        }
    };
    tabid.claim(&tab);
    state.painted.lock().unwrap().insert(tab.clone(), Arc::new(Painted::default()));
    state.pages.lock().unwrap().insert(tab.clone(), created.label().to_string());
    state.lit.lock().unwrap().insert(tab.clone(), Lit { workspace: workspace.clone(), last_shown: Instant::now() });
    drop(guard);
    let governed = app.clone();
    tauri::async_runtime::spawn(async move { govern(&governed).await });
    let (handle, workspace_id, opened) = (app.clone(), workspace.clone(), tab.clone());
    tauri::async_runtime::spawn(async move {
        let tab = opened;
        // Sign-ins that have not settled by now do not hold the page back: they land in the profile when they arrive and show on the next request.
        let sync = match tokio::time::timeout(std::time::Duration::from_millis(400), crate::warm::settle_sync(&handle, &created, &workspace_id)).await {
            Ok(done) => done,
            Err(_) => crate::warm::SyncReady::Pending,
        };
        let payload = crate::sync::payload_of(&handle, &workspace_id);
        tabid.go_live();
        if let Err(e) = crate::sync::open_restored(&created, payload.as_ref(), parsed.as_str()).await {
            logutil::emit_with("error", &format!("open {tab} (sign-ins {sync:?}): {e}"), Some("open_failed"));
            emit(&handle, BrowserEvent::OpenFailed { tab: tab.clone(), message: e });
        }
        // The next tab in this workspace finds a spare waiting.
        crate::warm::replenish(&handle, &workspace_id);
    });
    if state.wanted(&tab) {
        present(&app, &state, &tab, focus(&state)).await
    } else {
        Ok(())
    }
}

/// `name` in `dir`, or `name (2)`, `name (3)` and so on when something is already there: a download never replaces a file.
fn unique_path(dir: &std::path::Path, name: &std::ffi::OsStr) -> PathBuf {
    let first = dir.join(name);
    if !first.exists() {
        return first;
    }
    let path = std::path::Path::new(name);
    let stem = path.file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_else(|| "download".into());
    let ext = path.extension().map(|e| format!(".{}", e.to_string_lossy())).unwrap_or_default();
    (2..)
        .map(|n| dir.join(format!("{stem} ({n}){ext}")))
        .find(|p| !p.exists())
        .expect("an unused name")
}

/// The host of the page a tab is on, as this process saw it load: the only host a captured login may be about.
pub(crate) fn top_host(app: &AppHandle, tab: &str) -> Option<String> {
    let urls = app.state::<BrowserState>().urls.lock().unwrap().get(tab).cloned()?;
    urls.parse::<tauri::Url>().ok()?.host_str().map(str::to_string)
}

/// Hides every page and forgets which were on screen, when the UI that placed them goes away. The UI that loads next numbers its requests from the start again, so the
/// numbers kept from the one that went are forgotten with it: held, they would have every show, hide and page region of the new UI ignored as older until its count passed theirs.
pub(crate) fn hide_everything(app: &AppHandle) {
    let state = app.state::<BrowserState>();
    hide_visible(app, &state, "hide");
    state.forget_requests();
    *state.focused.lock().unwrap_or_else(|e| e.into_inner()) = None;
    // A page that was being readied is shown outside the window; it is hidden too.
    let tabs: Vec<String> = state.lit.lock().unwrap().keys().cloned().collect();
    let _op = native();
    for tab in tabs {
        if let Some(wv) = webview(app, &tab) {
            if let Err(e) = wv.hide() {
                logutil::emit("warn", format!("hide {tab} while the UI reloads: {e}"));
            }
        }
    }
}

/// What is lit, for a UI that has just (re)loaded and lost track of it.
#[derive(Serialize)]
pub struct LitTab {
    tab: String,
    workspace: String,
    url: String,
}

#[tauri::command]
pub fn browser_lit(state: State<'_, BrowserState>) -> Vec<LitTab> {
    let urls = state.urls.lock().unwrap();
    state.lit.lock().unwrap().iter().map(|(t, l)| LitTab { tab: t.clone(), workspace: l.workspace.clone(), url: urls.get(t).cloned().unwrap_or_default() }).collect()
}

/// The page region as the app last reported it, if it has.
pub(crate) fn region(app: &AppHandle) -> Option<PageRect> {
    *app.state::<BrowserState>().rect.lock().unwrap()
}

/// Records that `tab`'s page has painted; whoever waits to put it on screen goes on.
pub(crate) fn mark_painted(app: &AppHandle, tab: &str) {
    if let Some(painted) = app.state::<BrowserState>().painted.lock().unwrap().get(tab) {
        painted.mark();
    }
}

/// Takes `tab`'s view off screen: moved out of the window while it still shows, then hidden, so the next time it is shown it is not where it was.
/// The caller holds the native-view lock.
fn retire(app: &AppHandle, state: &BrowserState, tab: &str) {
    let was = state.placed.lock().unwrap().remove(tab).flatten();
    let Some(wv) = webview(app, tab) else { return };
    if let Some(rect) = state.rect_of(tab).or(was) {
        if let Err(e) = wv.set_bounds(bounds(parked(rect))) {
            logutil::emit("warn", format!("park {tab}: {e}"));
        }
    }
    if let Err(e) = wv.hide() {
        logutil::emit("warn", format!("hide {tab}: {e}"));
    }
    if let Some(l) = state.lit.lock().unwrap().get_mut(tab) {
        l.last_shown = Instant::now();
    }
}

/// Hides every page that is on screen and forgets them; `kind` names the operation in the log.
fn hide_visible(app: &AppHandle, state: &BrowserState, kind: &str) {
    let _op = native();
    let on_screen: Vec<String> = state.placed.lock().unwrap().drain().map(|(tab, _)| tab).collect();
    let mut hidden = 0;
    for tab in on_screen {
        if webview(app, &tab).is_some() {
            flash(kind, &tab);
            retire(app, state, &tab);
            hidden += 1;
        }
    }
    if hidden == 0 {
        flash(&format!("{kind}_noop"), "");
    }
}

/// Takes off screen every page the newest request did not ask for. The caller holds the native-view lock.
fn retire_unwanted(app: &AppHandle, state: &BrowserState) {
    let unwanted: Vec<String> = {
        let want = state.want.lock().unwrap();
        state.placed.lock().unwrap().keys().filter(|tab| !want.tabs.contains(tab)).cloned().collect()
    };
    for tab in unwanted {
        flash("hide", &tab);
        retire(app, state, &tab);
    }
}

/// Pushes what changed in each workspace whose pages are all leaving the screen for `arriving`, without holding the switch up.
fn flush_left(app: &AppHandle, state: &BrowserState, arriving: &[&str]) {
    let left: Vec<String> = {
        let lit = state.lit.lock().unwrap();
        let workspace = |tab: &str| lit.get(tab).map(|l| l.workspace.clone());
        let to: Vec<String> = arriving.iter().filter_map(|tab| workspace(tab)).collect();
        let mut from: Vec<String> = state.placed.lock().unwrap().keys().filter_map(|tab| workspace(tab)).filter(|ws| !to.contains(ws)).collect();
        from.sort();
        from.dedup();
        from
    };
    for from in left {
        let handle = app.clone();
        tauri::async_runtime::spawn(async move { crate::sync::flush_workspace(&handle, &from, std::time::Duration::from_secs(10)).await });
    }
}

/// Notes that `tab`'s page view has the keyboard, and tells React. `always` is the engine saying so itself; a chord the page handed back (which carries
/// the page's secret, so no script of the page can claim the keyboard) says it only when the engine had not.
pub(crate) fn note_focus(app: &AppHandle, tab: &str, always: bool) {
    let state = app.state::<BrowserState>();
    let changed = {
        let mut focused = state.focused.lock().unwrap_or_else(|e| e.into_inner());
        let changed = focused.as_deref() != Some(tab);
        *focused = Some(tab.to_string());
        changed
    };
    if always || changed {
        emit(app, BrowserEvent::Focus { tab: tab.to_string() });
    }
}

/// Makes the pages agree with the engine about who has the keyboard: every page but the one it names (none while the app's own view has it) is told it has
/// lost it. On Linux a page's view is a window of its own, the engine has no way to take the keyboard from one (`SetFocus(false)` does nothing there), and a
/// page that asked for the focus on being shown counts itself focused whether or not it got it, so several pages (and a page left for the app's own UI) each
/// went on believing they had it: no `blur`, and `document.hasFocus()` true in all of them ([`crate::xfocus`]). Elsewhere the window system says so itself
/// and this does nothing.
///
/// It is run after everything that can move the keyboard or make a page think it has it (a view taking it, the app taking it back, a page put on screen),
/// and each page decides as its turn comes on the UI thread, after whatever was asked before it, from who holds the keyboard then: a request that is
/// overtaken by a newer one never takes the keyboard from the page that has just been given it.
#[cfg(target_os = "linux")]
fn settle_focus(app: &AppHandle) {
    use tauri_runtime_cef::cef::{ImplBrowser, ImplBrowserHost};
    use tauri_runtime_cef::WebviewCefExt;
    fn window(view: &tauri_runtime_cef::Webview) -> u64 {
        view.browser().host().map(|host| host.window_handle() as u64).unwrap_or(0)
    }
    /// The label of the view that has the keyboard now: the focused page's, else the app's own.
    fn holder(app: &AppHandle) -> (Option<String>, String) {
        let state = app.state::<BrowserState>();
        let tab = state.focused.lock().unwrap_or_else(|e| e.into_inner()).clone();
        let label = tab.as_ref().and_then(|tab| state.pages.lock().unwrap_or_else(|e| e.into_inner()).get(tab).cloned());
        (tab, label.unwrap_or_else(|| "main".to_string()))
    }
    let (_, first) = holder(app);
    if let Some(view) = app.get_webview(&first) {
        let label = first.clone();
        let _ = view.with_cef_webview(move |w| crate::xfocus::know(&label, window(w)));
    }
    let pages: Vec<String> = app.state::<BrowserState>().pages.lock().unwrap_or_else(|e| e.into_inner()).keys().cloned().collect();
    for tab in pages {
        let Some(view) = webview(app, &tab) else { continue };
        let handle = app.clone();
        let sent = view.with_cef_webview(move |w| {
            let (focused, label) = holder(&handle);
            if focused.as_deref() == Some(tab.as_str()) {
                return;
            }
            if let Err(e) = crate::xfocus::release(window(w), Some(&label)) {
                logutil::emit("warn", format!("release the keyboard from tab {tab}: {e}"));
            }
        });
        if let Err(e) = sent {
            logutil::emit("warn", format!("release the keyboard: {e}"));
        }
    }
}

#[cfg(not(target_os = "linux"))]
fn settle_focus(_app: &AppHandle) {}

/// Hears from the runtime which view took the keyboard (vendor change 12): a page's is told to React, and the app's own ends the page's hold.
pub fn watch_focus(app: &AppHandle) {
    let handle = app.clone();
    tauri_runtime_cef::set_focus_handler(move |view| {
        let state = handle.state::<BrowserState>();
        if view == "main" {
            *state.focused.lock().unwrap_or_else(|e| e.into_inner()) = None;
            settle_focus(&handle);
            return;
        }
        let tab = tab_of_view(&state.pages.lock().unwrap_or_else(|e| e.into_inner()), view);
        if let Some(tab) = tab {
            note_focus(&handle, &tab, true);
            settle_focus(&handle);
        }
    });
}

/// Puts `tab`'s page on screen, in its own rect when it is placed beside others and in the page region otherwise. Every page the newest request did not ask
/// for is taken off at once, so from the request on the place is the app's own drawing of the arriving tab (its kept picture, or its waiting state), never the
/// page that was left. The arriving view is shown outside the window at its size, where the engine draws it; once the page has painted (its first paint for a
/// page still loading, at most [`PAINT_WAIT`]) and drawn a fresh frame (at most [`FRAME_WAIT`]) it is moved into place, fading in over the picture where the
/// platform can ([`crate::views::fade_in`]). A newer request that arrived meanwhile and does not hold the tab wins: the view is hidden again where it is.
async fn present(app: &AppHandle, state: &BrowserState, tab: &str, focus: bool) -> Result<(), String> {
    let started = Instant::now();
    {
        let _op = native();
        let wv = page(app, tab)?;
        retire_unwanted(app, state);
        let rect = state.rect_of(tab);
        if state.placed.lock().unwrap().contains_key(tab) {
            flash("show_noop", tab);
            if let Some(rect) = rect {
                wv.set_bounds(bounds(rect)).map_err(|e| e.to_string())?;
                state.placed.lock().unwrap().insert(tab.to_string(), Some(rect));
            }
            if focus {
                wv.set_focus().map_err(|e| e.to_string())?;
                // Named at once, not when the view says it took the keyboard: what is settled next must not take it back from this page.
                note_focus(app, tab, false);
            }
            settle_focus(app);
            return Ok(());
        }
        flash("prepare", tab);
        wv.show().map_err(|e| e.to_string())?;
        crate::views::round(&wv, state.corners.lock().unwrap().get(tab).copied().unwrap_or(0.0));
        if let Some(rect) = rect {
            wv.set_bounds(bounds(parked(rect))).map_err(|e| e.to_string())?;
        }
    }
    let painted = state.painted.lock().unwrap().get(tab).cloned();
    let cold = painted.as_ref().is_some_and(|p| !p.is_set());
    if let Some(painted) = painted {
        let _ = tokio::time::timeout(PAINT_WAIT, painted.wait()).await;
    }
    let paint_ms = started.elapsed().as_millis();
    // The page may have been closed while it was waited on.
    let Some(wv) = webview(app, tab) else { return Ok(()) };
    let frame = tokio::time::timeout(FRAME_WAIT, crate::sync::cdp(&wv, "Runtime.evaluate", serde_json::json!({"expression": FRAME_SCRIPT, "awaitPromise": true}))).await.is_ok_and(|answer| answer.is_ok());
    let _op = native();
    let Some(wv) = webview(app, tab) else { return Ok(()) };
    if state.placed.lock().unwrap().contains_key(tab) {
        // Another request put the page on screen while this one waited for it to paint: the keyboard asked for here is still given.
        if focus {
            wv.set_focus().map_err(|e| e.to_string())?;
            note_focus(app, tab, false);
        }
        settle_focus(app);
        return Ok(());
    }
    if !state.wanted(tab) {
        flash("abandon", tab);
        return wv.hide().map_err(|e| e.to_string());
    }
    flash("reveal", &format!("{tab} {} paint_ms={paint_ms} total_ms={} frame={frame}", if cold { "cold" } else { "warm" }, started.elapsed().as_millis()));
    // The fade starts where the view is, outside the window, so the view arrives see-through and never shows opaque for a frame first.
    if let Some(ms) = appearance().map(|look| look.fade_ms).filter(|ms| *ms > 0) {
        crate::views::fade_in(&wv, ms);
    }
    let rect = state.rect_of(tab);
    if let Some(rect) = rect {
        wv.set_bounds(bounds(rect)).map_err(|e| e.to_string())?;
    }
    state.placed.lock().unwrap().insert(tab.to_string(), rect);
    // A view that is shown goes above its siblings: the toasts and any open surface are put back over the page.
    crate::overlay::raise_placed(app);
    retire_unwanted(app, state);
    if focus {
        wv.set_focus().map_err(|e| e.to_string())?;
        note_focus(app, tab, false);
    }
    // A view put on screen may count itself focused for having asked: it is told who has the keyboard.
    settle_focus(app);
    if let Some(l) = state.lit.lock().unwrap().get_mut(tab) {
        l.last_shown = Instant::now();
    }
    Ok(())
}

/// Shows `tab`'s page in the page region (`rect`, when the caller has just measured it) and answers once it is on screen; see [`present`].
#[tauri::command]
pub async fn browser_show(app: AppHandle, state: State<'_, BrowserState>, tab: String, seq: u64, focus: Option<bool>, rect: Option<PageRect>) -> Result<(), String> {
    if !state.admit(seq) {
        return Ok(());
    }
    let focus = focus.unwrap_or(true);
    state.intend_alone(seq, Some(&tab), focus);
    if let Some(rect) = rect {
        state.set_rect(seq, rect);
    }
    if page(&app, &tab).is_err() {
        // A tab still being lit is shown by its open when that finishes.
        return if state.opening.lock().unwrap().contains(&tab) { Ok(()) } else { Err(format!("tab {tab} is not lit")) };
    }
    // Leaving a workspace pushes what changed in it, without holding the switch up.
    flush_left(&app, &state, &[&tab]);
    present(&app, &state, &tab, focus).await
}

/// Puts several pages on screen at once, each in its own rect, and takes every other page off in the same step; `views` is the whole of what is on screen
/// after it (none hides every page). Each arriving page goes through what a page shown alone does (readied outside the window, moved in once it has drawn),
/// on its own, so a slow one does not hold the others; a page already on screen is moved to its rect. `focus` names the page that takes the keyboard, and
/// none leaves the keyboard where it is. A tab that is not lit yet is put on screen by its open (`browser_open` with `beside`) when that finishes, if the
/// newest placement still holds it. It answers once every lit page of `views` is on screen.
///
/// Covering one page (a layer of the app over it) is a placement without it; uncovering is a placement with it again.
#[tauri::command]
pub async fn browser_place(app: AppHandle, state: State<'_, BrowserState>, views: Vec<PlacedView>, focus: Option<String>, seq: u64) -> Result<(), String> {
    check_placement(&views, focus.as_deref())?;
    if !state.admit(seq) {
        return Ok(());
    }
    let tabs: Vec<&str> = views.iter().map(|view| view.tab.as_str()).collect();
    state.intend(seq, &tabs, focus.as_deref());
    state.set_slots(seq, &views);
    flush_left(&app, &state, &tabs);
    if views.is_empty() {
        hide_visible(&app, &state, "hide_all");
        return Ok(());
    }
    {
        let _op = native();
        retire_unwanted(&app, &state);
    }
    let lit: Vec<&str> = tabs.iter().copied().filter(|tab| page(&app, tab).is_ok()).collect();
    let shown = futures_util::future::join_all(lit.iter().map(|tab| present(&app, &state, tab, focus.as_deref() == Some(*tab)))).await;
    shown.into_iter().collect::<Result<Vec<()>, String>>().map(|_| ())
}

/// Refuses a placement the engine cannot make: more than [`MAX_PLACED`] pages, one page twice, or the keyboard given to a page that is not among them.
fn check_placement(views: &[PlacedView], focus: Option<&str>) -> Result<(), String> {
    if views.len() > MAX_PLACED {
        return Err(format!("invalid_request: at most {MAX_PLACED} pages are on screen at once, {} were asked for", views.len()));
    }
    if views.iter().enumerate().any(|(i, view)| views[..i].iter().any(|before| before.tab == view.tab)) {
        return Err("invalid_request: a page is placed once".into());
    }
    if focus.is_some_and(|tab| !views.iter().any(|view| view.tab == tab)) {
        return Err("invalid_request: the keyboard goes to a page that is placed".into());
    }
    Ok(())
}

/// What is on screen now and which page has the keyboard, for a UI that reloaded and for checking the engine from a script.
#[derive(Serialize)]
pub struct Placement {
    views: Vec<PlacedView>,
    focused: Option<String>,
}

#[tauri::command]
pub fn browser_placed(state: State<'_, BrowserState>) -> Placement {
    let mut views: Vec<PlacedView> = state.placed.lock().unwrap().iter().filter_map(|(tab, rect)| rect.map(|rect| PlacedView { tab: tab.clone(), rect })).collect();
    views.sort_by(|a, b| a.tab.cmp(&b.tab));
    Placement { views, focused: state.focused.lock().unwrap_or_else(|e| e.into_inner()).clone() }
}

/// Hides every page, for views that are not a page (the new-tab screen, settings).
#[tauri::command]
pub async fn browser_hide_all(app: AppHandle, state: State<'_, BrowserState>, seq: u64) -> Result<(), String> {
    if !state.admit(seq) {
        return Ok(());
    }
    state.intend_alone(seq, None, false);
    hide_visible(&app, &state, "hide_all");
    Ok(())
}

/// React reports the page region whenever it resizes or moves (sidebars, window resize).
#[tauri::command]
pub async fn browser_set_rect(app: AppHandle, state: State<'_, BrowserState>, rect: PageRect, seq: u64) -> Result<(), String> {
    let unchanged = *state.rect.lock().unwrap() == Some(rect);
    if !state.set_rect(seq, rect) {
        return Ok(());
    }
    if unchanged {
        return Ok(());
    }
    let _op = native();
    // The region is where a page shown alone is: one placed beside others has a rect of its own.
    let alone: Vec<String> = {
        let slots = state.slots.lock().unwrap();
        state.placed.lock().unwrap().keys().filter(|tab| !slots.contains_key(*tab)).cloned().collect()
    };
    for tab in alone {
        if let Some(wv) = webview(&app, &tab) {
            flash("set_bounds", &format!("{tab} {}x{} at {},{}", rect.width, rect.height, rect.x, rect.y));
            wv.set_bounds(bounds(rect)).map_err(|e| e.to_string())?;
            state.placed.lock().unwrap().insert(tab, Some(rect));
        }
    }
    Ok(())
}

/// React reports where pages placed beside others are, whenever their places move or resize (a divider, the sidebars, the window); one call carries every
/// page that moved, so they move in the same step. Each page's rect is kept by the number of the request that carried it: an older report of one page that
/// arrives after a newer one is ignored, whatever happened to the others. A page that is not on screen keeps the rect for when it is shown.
#[tauri::command]
pub async fn browser_set_rects(app: AppHandle, state: State<'_, BrowserState>, views: Vec<PlacedView>, seq: u64) -> Result<(), String> {
    let _op = native();
    for PlacedView { tab, rect } in views {
        if !state.set_slot(seq, &tab, rect) {
            continue;
        }
        let moved = state.placed.lock().unwrap().get(&tab).is_some_and(|at| *at != Some(rect));
        if !moved {
            continue;
        }
        if let Some(wv) = webview(&app, &tab) {
            flash("set_bounds", &format!("{tab} {}x{} at {},{}", rect.width, rect.height, rect.x, rect.y));
            wv.set_bounds(bounds(rect)).map_err(|e| e.to_string())?;
            state.placed.lock().unwrap().insert(tab, Some(rect));
        }
    }
    Ok(())
}

/// Rounds the bottom corners of a page's view by `radius` logical pixels, for a page that is a pane of a composed tab; 0 makes it a rectangle again. It
/// holds until it is changed, through every move and resize, and is applied to a page not yet lit when that page is first shown. Answers whether this
/// platform clips the view (macOS); where it does not, the view stays a rectangle and the caller draws the pane to suit.
#[tauri::command]
pub async fn browser_round(app: AppHandle, state: State<'_, BrowserState>, tab: String, radius: f64) -> Result<bool, String> {
    if !radius.is_finite() || radius < 0.0 {
        return Err("radius must be a number of pixels, 0 or more".into());
    }
    let _op = native();
    if radius == 0.0 {
        state.corners.lock().unwrap().remove(&tab);
    } else {
        state.corners.lock().unwrap().insert(tab.clone(), radius);
    }
    if let Some(wv) = webview(&app, &tab) {
        crate::views::round(&wv, radius);
    }
    Ok(cfg!(target_os = "macos"))
}

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "snake_case")]
pub enum Control {
    Navigate { url: String },
    Reload,
    Stop,
    Back,
    Forward,
    Zoom { scale: f64 },
    Find { query: String, backwards: bool },
    ClearFind,
    Print,
    Devtools { open: bool },
    /// The app's Edit > Undo while the page has the keyboard. A focused frame gets the engine's text undo, which no script of the top document can
    /// reach; otherwise `page_keys.js` is asked, and hands the key back to the app when the page has no use for it.
    Undo,
}

#[tauri::command]
pub async fn browser_control(app: AppHandle, tab: String, control: Control) -> Result<(), String> {
    use tauri_runtime_cef::WebviewCefExt;
    let wv = page(&app, &tab)?;
    let r = match control {
        Control::Navigate { url } => {
            let url = url.parse::<tauri::Url>().map_err(|e| format!("bad url: {e}"))?;
            if !matches!(url.scheme(), "http" | "https" | "about") {
                return Err(format!("scheme {} is not allowed in a tab", url.scheme()));
            }
            wv.navigate(url)
        }
        Control::Reload => wv.reload(),
        Control::Stop => wv.eval("window.stop()"),
        Control::Back => wv.go_back(),
        Control::Forward => wv.go_forward(),
        Control::Zoom { scale } => wv.set_zoom(scale.clamp(0.25, 5.0)),
        Control::Find { query, backwards } => {
            let q = serde_json::to_string(&query).map_err(|e| e.to_string())?;
            wv.eval(format!("window.find({q}, false, {backwards}, true)"))
        }
        Control::ClearFind => wv.eval("getSelection().removeAllRanges()"),
        Control::Print => wv.print(),
        Control::Devtools { open } => {
            if open { wv.open_devtools() } else { wv.close_devtools() }
            Ok(())
        }
        Control::Undo => {
            let event = app.state::<BrowserState>().undo_events.lock().unwrap().get(wv.label()).cloned().ok_or_else(|| format!("tab {tab} has no undo listener"))?;
            let name = serde_json::to_string(&event).map_err(|e| e.to_string())?;
            let ask = format!("window.dispatchEvent(new CustomEvent({name}))");
            wv.with_cef_webview(move |w| {
                use tauri_runtime_cef::cef::{CefString, ImplBrowser, ImplFrame};
                let browser = w.browser();
                match browser.focused_frame() {
                    Some(frame) if frame.is_main() == 0 => frame.undo(),
                    _ => {
                        if let Some(top) = browser.main_frame() {
                            top.execute_java_script(Some(&CefString::from(ask.as_str())), None, 0);
                        }
                    }
                }
            })
        }
    };
    r.map_err(|e| e.to_string())
}

/// Closes the tab's page. The pointer is React's to keep or drop.
#[tauri::command]
pub async fn browser_close(app: AppHandle, state: State<'_, BrowserState>, tab: String) -> Result<(), String> {
    // The last page of a workspace has its sign-ins read before it goes; the upload to Nas follows, so a far-off box never holds the close up.
    let workspace = state.lit.lock().unwrap().get(&tab).map(|l| l.workspace.clone());
    if let Some(ws) = workspace.filter(|ws| lit_tabs_of(&app, ws).len() == 1) {
        if let Some(taken) = crate::sync::take_before_close(&app, &ws).await {
            crate::sync::upload_behind(&app, ws, taken);
        }
    }
    state.lit.lock().unwrap().remove(&tab);
    let view = webview(&app, &tab);
    forget_tab(&app, &state, &tab);
    let _op = native();
    match view.and_then(|wv| app.get_webview(wv.label())) {
        Some(wv) => {
            let label = wv.label().to_string();
            flash("close", &label);
            mark_closing(&label);
            wv.close().map_err(|e| e.to_string())
        }
        None => Ok(()),
    }
}

/// Drops what is kept about a page that is going away: its listener, address, captured login and favicon record.
fn forget_tab(app: &AppHandle, state: &BrowserState, tab: &str) {
    if let Some(label) = state.pages.lock().unwrap().remove(tab) {
        #[cfg(target_os = "linux")]
        crate::xfocus::forget(&label);
        crate::sync::forget_page(&label);
        state.undo_events.lock().unwrap().remove(&label);
    }
    state.placed.lock().unwrap().remove(tab);
    state.slots.lock().unwrap().remove(tab);
    state.corners.lock().unwrap().remove(tab);
    {
        let mut focused = state.focused.lock().unwrap_or_else(|e| e.into_inner());
        if focused.as_deref() == Some(tab) {
            *focused = None;
        }
    }
    state.urls.lock().unwrap().remove(tab);
    crate::permission::forget_tab(app, tab);
    state.painted.lock().unwrap().remove(tab);
    state.logins.lock().unwrap().remove(tab);
    crate::chaavi_fill::forget(tab);
    app.state::<crate::sync::SyncState>().favicons.lock().unwrap().remove(tab);
}

/// Closes `tab`'s page to give its memory back; the tab stays, and React shows it as a pointer again. Every discard is one `tab_discard` line with its reason.
fn discard(app: &AppHandle, state: &BrowserState, tab: &str, reason: &str) {
    let _op = native();
    state.lit.lock().unwrap().remove(tab);
    let view = webview(app, tab);
    forget_tab(app, state, tab);
    if let Some(wv) = view {
        flash("discard", wv.label());
        mark_closing(wv.label());
        if let Err(e) = wv.close() {
            logutil::emit("error", format!("discard {tab}: {e}"));
        }
    }
    logutil::emit_with("info", &format!("tab_discard {tab} {reason}"), Some("tab_discard"));
    emit(app, BrowserEvent::Discarded { tab: tab.to_string(), reason: reason.to_string() });
}

/// Discards at most one lit tab, and only when [`discard_reason`] gives a reason: more tabs are lit than this machine keeps ([`lit_budget`]) or the system is
/// critically short of memory. The tab is chosen by [`discard_order`] and is skipped when something typed into its page has not been sent. Run after every open
/// and once a minute. Nobody is told: the tab shows its kept picture and loads again when it is chosen.
pub(crate) async fn govern(app: &AppHandle) {
    let state = app.state::<BrowserState>();
    let memory = read_memory();
    let (reason, order, count, budget) = {
        let lit = state.lit.lock().unwrap();
        let budget = lit_budget(WARM_LIMIT.load(Ordering::SeqCst), memory.total);
        let Some(reason) = discard_reason(lit.len(), budget, memory) else { return };
        let placed: Vec<String> = state.placed.lock().unwrap().keys().cloned().collect();
        let wanted = state.want.lock().unwrap().tabs.clone();
        let opening = state.opening.lock().unwrap().clone();
        let playing = PLAYING.lock().unwrap_or_else(|e| e.into_inner()).clone();
        let openers = POPUP_OPENERS.lock().unwrap_or_else(|e| e.into_inner()).clone();
        let navigating = NAVIGATING.lock().unwrap_or_else(|e| e.into_inner()).clone();
        let pinned = PINNED.lock().unwrap_or_else(|e| e.into_inner()).clone();
        let now = Instant::now();
        let candidates = lit
            .iter()
            .map(|(tab, l)| Candidate {
                tab: tab.clone(),
                idle: now.duration_since(l.last_shown),
                pinned: pinned.contains(tab),
                protected: placed.contains(tab)
                    || wanted.contains(tab)
                    || opening.contains(tab)
                    || playing.contains(tab)
                    || has_live_popup(&openers, tab, now)
                    || navigating.iter().any(|(loading, _)| loading == tab),
            })
            .collect();
        (reason, discard_order(candidates), lit.len(), budget)
    };
    let reading = format!("lit={count} budget={budget} mem_level={} mem_critical={} mem_total_mb={}", memory.level.map_or("?".to_string(), |l| l.to_string()), memory.critical, memory.total.map_or("?".to_string(), |b| (b >> 20).to_string()));
    for candidate in order {
        let Some(wv) = webview(app, &candidate.tab) else { continue };
        let answer = tokio::time::timeout(std::time::Duration::from_millis(500), crate::sync::cdp(&wv, "Runtime.evaluate", serde_json::json!({"expression": READING_SCRIPT, "returnByValue": true}))).await;
        let (typing, heap) = match answer {
            Ok(Ok(raw)) => parse_reading(&raw),
            _ => (false, None),
        };
        // The tab may have been chosen while its page was asked.
        if typing || state.wanted(&candidate.tab) {
            continue;
        }
        let detail = format!("{reason} idle_s={} pinned={} heap_mb={} {reading}", candidate.idle.as_secs(), candidate.pinned, heap.map_or("?".to_string(), |h| h.to_string()));
        discard(app, &state, &candidate.tab, &detail);
        return;
    }
    logutil::emit_with("info", &format!("tab_discard_none {reason} {reading}: every lit tab is in use"), Some("tab_discard"));
}

#[tauri::command]
pub async fn browser_discard(app: AppHandle, state: State<'_, BrowserState>, tab: String) -> Result<(), String> {
    page(&app, &tab)?;
    discard(&app, &state, &tab, "asked");
    Ok(())
}

/// One saved answer, as the settings list shows it.
#[derive(Serialize)]
pub struct SavedPermission {
    workspace: String,
    origin: String,
    permission: String,
    allowed: bool,
}

fn permissions_file(app: &AppHandle) -> Option<std::path::PathBuf> {
    let _ = app;
    Some(crate::cef_root().join("permissions.json"))
}

/// Loads the saved answers at start. An unreadable file is logged and treated as empty: pages are then asked again, never silently allowed.
pub fn load_permissions(app: &AppHandle) {
    let Some(path) = permissions_file(app) else { return };
    let Ok(text) = std::fs::read_to_string(&path) else { return };
    match serde_json::from_str::<Vec<(String, String, String, bool)>>(&text) {
        Ok(rows) => {
            let state = app.state::<BrowserState>();
            let mut map = state.permissions.lock().unwrap();
            for (w, o, p, a) in rows {
                map.insert((w, o, p), a);
            }
        }
        Err(e) => logutil::emit("error", format!("permissions.json is unreadable, starting empty: {e}")),
    }
}

pub(crate) fn save_permissions(app: &AppHandle, state: &BrowserState) -> Result<(), String> {
    let Some(path) = permissions_file(app) else { return Err("no data directory".into()) };
    let rows: Vec<(String, String, String, bool)> = state.permissions.lock().unwrap().iter().map(|((w, o, p), a)| (w.clone(), o.clone(), p.clone(), *a)).collect();
    let text = serde_json::to_string(&rows).map_err(|e| e.to_string())?;
    let tmp = path.with_extension("json.tmp");
    std::fs::write(&tmp, text).and_then(|_| std::fs::rename(&tmp, &path)).map_err(|e| format!("save permissions: {e}"))
}

/// Records an answer for an origin in a workspace, or forgets it when `allowed` is absent (the site then asks again). It applies to the next request,
/// in the pages that are open too.
#[tauri::command]
pub fn browser_set_permission(app: AppHandle, state: State<BrowserState>, workspace: String, origin: String, permission: String, allowed: Option<bool>) -> Result<(), String> {
    {
        let mut map = state.permissions.lock().unwrap();
        match allowed {
            Some(a) => map.insert((workspace.clone(), origin.clone(), permission), a),
            None => map.remove(&(workspace.clone(), origin.clone(), permission)),
        };
    }
    // Any running page of the workspace reaches its profile; with none, the next navigation to the site applies it.
    if let Some(view) = crate::warm::any_view(&app, &workspace) {
        crate::permission::sync_site(&app, &view, &workspace, &origin);
    }
    save_permissions(&app, &state)
}

/// Every saved answer, for the settings list.
#[tauri::command]
pub fn browser_permissions(state: State<BrowserState>) -> Vec<SavedPermission> {
    let mut rows: Vec<SavedPermission> = state.permissions.lock().unwrap().iter().map(|((w, o, p), a)| SavedPermission { workspace: w.clone(), origin: o.clone(), permission: p.clone(), allowed: *a }).collect();
    rows.sort_by(|a, b| (&a.origin, &a.permission).cmp(&(&b.origin, &b.permission)));
    rows
}

/// Runs a script in a lit tab's page, for Chaavi fill and sync restore. The result comes back as JSON.
#[tauri::command]
pub async fn browser_eval(app: AppHandle, tab: String, script: String) -> Result<String, String> {
    let wv = page(&app, &tab)?;
    let (tx, rx) = tokio::sync::oneshot::channel();
    let tx = Mutex::new(Some(tx));
    wv.eval_with_callback(script, move |v| {
        if let Some(tx) = tx.lock().unwrap().take() {
            let _ = tx.send(v);
        }
    })
    .map_err(|e| e.to_string())?;
    tokio::time::timeout(std::time::Duration::from_secs(10), rx)
        .await
        .map_err(|_| "page did not answer".to_string())?
        .map_err(|_| "page closed".to_string())
}

/// A picture of what a lit tab's page shows now, as a `data:` URL, so the page view can be hidden while the app draws something over its area and
/// the picture stands in for it. A frozen frame: sound keeps playing, the picture does not move.
#[tauri::command]
pub async fn browser_snapshot(app: AppHandle, tab: String) -> Result<String, String> {
    let wv = page(&app, &tab)?;
    let answer = crate::sync::cdp(&wv, "Page.captureScreenshot", serde_json::json!({"format": "jpeg", "quality": 70, "fromSurface": true})).await?;
    let v: serde_json::Value = serde_json::from_slice(&answer).map_err(|e| format!("snapshot: unreadable answer: {e}"))?;
    let data = v["data"].as_str().ok_or("snapshot: the page gave no picture")?;
    Ok(format!("data:image/jpeg;base64,{data}"))
}

/// A short unguessable suffix for a per-page binding name.
fn uuid_like() -> String {
    use aes_gcm::aead::{rand_core::RngCore, OsRng};
    let mut bytes = [0u8; 8];
    OsRng.fill_bytes(&mut bytes);
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// Tells React a page submitted a login worth offering to save.
pub(crate) fn emit_event(app: &AppHandle, event: BrowserEvent) {
    emit(app, event);
}

pub(crate) fn emit_login(app: &AppHandle, tab: &str, host: String, username: String, change: bool) {
    emit(app, BrowserEvent::LoginSubmitted { tab: tab.to_string(), host, username, change });
}

/// The app's undo, which a page's script sends only when the page had no use for the key; kept out of [`PAGE_CHORDS`], which are swallowed outright.
pub(crate) const UNDO_CHORD: &str = "mod+z";
/// What a page sends when the key of a chord it sent comes up (`KEY_UP` in `pageKeys.ts`).
pub(crate) const KEY_UP: &str = "up";

/// The combinations that are the browser's and not the page's (`mod` is Cmd on macOS and Ctrl elsewhere; `ctrl` is Ctrl itself): address, tabs, hide, close, delete, reload, find,
/// back, forward, pin, tab full screen, the Chaavi fill, the address bar from anywhere, zoom, tab switching, and a composed tab's panes (fill the view, move the focus). The same list is `PAGE_CHORDS` in `pageKeys.ts`.
pub(crate) const PAGE_CHORDS: [&str; 36] = [
    "mod+l", "mod+t", "mod+w", "mod+r", "mod+f", "mod+[", "mod+]", "mod+d", "mod+p", "mod+shift+t", "mod+shift+w", "mod+alt+w", "mod+shift+c", "mod+shift+l", "mod+shift+f", "mod+shift+p", "mod+\\", "mod+=", "mod+-", "mod+0",
    "mod+1", "mod+2", "mod+3", "mod+4", "mod+5", "mod+6", "mod+7", "mod+8", "mod+9", "ctrl+tab", "ctrl+shift+tab",
    "mod+alt+enter", "mod+alt+arrowleft", "mod+alt+arrowright", "mod+alt+arrowup", "mod+alt+arrowdown",
];

/// Tells React a browser chord was pressed in a page.
pub(crate) fn emit_key(app: &AppHandle, tab: &str, key: &str) {
    // A page that heard a key has the keyboard: said first, so the chord runs on that page.
    note_focus(app, tab, false);
    emit(app, BrowserEvent::Key { tab: tab.to_string(), key: key.to_string() });
}

/// Tells React whether a page is making sound.
pub(crate) fn emit_audio(app: &AppHandle, tab: &str, playing: bool) {
    {
        let mut sounding = PLAYING.lock().unwrap_or_else(|e| e.into_inner());
        sounding.retain(|t| t != tab);
        if playing {
            sounding.push(tab.to_string());
        }
    }
    emit(app, BrowserEvent::Audio { tab: tab.to_string(), playing });
}

pub(crate) fn emit_page_down(app: &AppHandle, tab: &str) {
    emit(app, BrowserEvent::PageDown { tab: tab.to_string() });
}

pub(crate) fn emit_page_scroll(app: &AppHandle, tab: &str) {
    emit(app, BrowserEvent::PageScroll { tab: tab.to_string() });
}

/// Tells React a page entered (`on`) or left the HTML full screen of one of its elements.
pub(crate) fn emit_page_fullscreen(app: &AppHandle, tab: &str, on: bool) {
    emit(app, BrowserEvent::PageFullscreen { tab: tab.to_string(), on });
}

/// Tells React a page asked for a passkey (`passkey.rs`).
#[allow(clippy::too_many_arguments)]
pub(crate) fn emit_passkey(app: &AppHandle, tab: &str, op: &str, rp_id: &str, allow: Vec<String>, exclude: Vec<String>, user_name: &str, request: &str) {
    emit(app, BrowserEvent::Passkey { tab: tab.to_string(), op: op.to_string(), rp_id: rp_id.to_string(), allow, exclude, user_name: user_name.to_string(), request: request.to_string() });
}

/// Tells React the page's passkey request is over without an answer.
pub(crate) fn emit_passkey_ended(app: &AppHandle, tab: &str) {
    emit(app, BrowserEvent::PasskeyEnded { tab: tab.to_string() });
}

/// Gives the app's own webview the keyboard, from a page view that has it.
#[tauri::command]
pub async fn browser_focus_app(app: AppHandle) -> Result<(), String> {
    let _op = native();
    app.get_webview("main").ok_or("no main webview")?.set_focus().map_err(|e| e.to_string())?;
    *app.state::<BrowserState>().focused.lock().unwrap_or_else(|e| e.into_inner()) = None;
    settle_focus(&app);
    Ok(())
}

/// Mutes or unmutes everything a lit tab plays, at the browser rather than in the page.
#[tauri::command]
pub async fn browser_set_muted(app: AppHandle, tab: String, muted: bool) -> Result<(), String> {
    use tauri_runtime_cef::WebviewCefExt;
    let wv = page(&app, &tab)?;
    wv.with_cef_webview(move |w| {
        use tauri_runtime_cef::cef::{ImplBrowser, ImplBrowserHost};
        if let Some(host) = w.browser().host() {
            host.set_audio_muted(i32::from(muted));
        }
    })
    .map_err(|e| e.to_string())
}


/// Development builds only: sends one DevTools call to a lit page and returns its raw result, for checking the engine from a script.
#[cfg(debug_assertions)]
#[tauri::command]
pub async fn browser_debug_cdp(app: AppHandle, tab: String, method: String, params: serde_json::Value) -> Result<String, String> {
    let wv = page(&app, &tab)?;
    let raw = crate::sync::cdp(&wv, &method, params).await?;
    Ok(String::from_utf8_lossy(&raw).to_string())
}

/// Development builds only: writes the window as it is composited on screen, page views included, to a PNG at `path`, for checking from a script what a
/// person would see. `tab` is any lit page.
#[cfg(debug_assertions)]
#[tauri::command]
pub async fn browser_debug_window_png(app: AppHandle, tab: String, path: String) -> Result<(), String> {
    let _op = native();
    let wv = page(&app, &tab)?;
    crate::views::window_png(&wv, &path)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn one_window_open_request_is_one_popup_even_when_the_engine_asks_twice() {
        let mut seen = Vec::new();
        let t0 = Instant::now();
        assert!(fresh_request(&mut seen, "t1", "https://accounts.google.com/gsi/select", t0));
        assert!(!fresh_request(&mut seen, "t1", "https://accounts.google.com/gsi/select", t0 + std::time::Duration::from_millis(50)));
        assert!(fresh_request(&mut seen, "t1", "https://accounts.google.com/v3/signin", t0 + std::time::Duration::from_millis(60)), "another address is another request");
        assert!(fresh_request(&mut seen, "t2", "https://accounts.google.com/gsi/select", t0 + std::time::Duration::from_millis(70)), "another opener is another request");
        assert!(fresh_request(&mut seen, "t1", "https://accounts.google.com/gsi/select", t0 + std::time::Duration::from_secs(5)), "later, the same page may be opened again");
    }

    #[test]
    fn a_second_request_before_the_load_finished_is_a_redirect() {
        let mut navigating = Vec::new();
        assert_eq!(note_navigation(&mut navigating, "t1", "https://a.example/"), None);
        assert_eq!(note_navigation(&mut navigating, "t1", "https://b.example/"), Some("https://a.example/".to_string()));
        navigating.retain(|(t, _)| t != "t1");
        assert_eq!(note_navigation(&mut navigating, "t1", "https://c.example/"), None);
    }

    #[test]
    fn a_window_open_request_always_opens_unless_it_is_a_repeat_or_no_tabs() {
        use NewWindow::*;
        // (opener known, blank, given a size, pressed lately, fresh) -> decision
        let table = [
            ((true, false, false, true, true), Tab { background: false }, "a clicked link or target=_blank"),
            ((true, false, false, false, true), Tab { background: true }, "window.open with no press is not blocked"),
            ((true, false, true, true, true), Popup, "a sign-in window"),
            ((true, false, true, false, true), Popup, "a sign-in window opened by script"),
            ((true, false, false, true, false), Deny("repeat"), "the engine asking twice"),
            ((true, false, false, false, false), Deny("repeat"), "a script asking twice"),
            ((true, false, true, true, false), Deny("repeat"), "one popup, not two"),
            ((true, false, true, false, false), Deny("repeat"), "one popup, not two"),
            ((false, false, false, true, true), Deny("no_tab"), "a page no tab shows"),
            ((false, false, true, false, false), Deny("no_tab"), "a page no tab shows"),
            ((true, true, false, true, true), Held, "the first step of window.open(about:blank) after a click"),
            ((true, true, false, false, true), Held, "the first step, with no press"),
            ((true, true, true, true, true), Popup, "a sized blank window is a real window (the OAuth pattern)"),
            ((true, true, true, false, true), Popup, "a sized blank window opened by script"),
            ((true, true, false, true, false), Held, "a blank request is never a repeat"),
            ((true, true, true, false, false), Popup, "a blank request is never a repeat"),
            ((false, true, false, true, true), Deny("no_tab"), "a blank window for a page no tab shows"),
            ((false, true, true, false, true), Deny("no_tab"), "a sized blank window for a page no tab shows"),
        ];
        for ((known, blank, sized, pressed, fresh), want, what) in table {
            assert_eq!(decide_new_window(known, blank, sized, pressed, fresh), want, "{what}");
        }
        assert_eq!(Tab { background: true }.words(), "allow:background_tab");
        assert_eq!(Tab { background: false }.words(), "allow:tab");
        assert_eq!(Popup.words(), "allow:popup");
        assert_eq!(Held.words(), "allow:held");
        assert_eq!(Deny("repeat").words(), "deny:repeat");
    }

    #[test]
    fn a_blank_request_does_not_use_up_the_repeat_memory_of_the_address_that_follows() {
        // The two steps of one open: the blank request is held without being remembered, then the address it is given is asked for and is fresh.
        let t0 = Instant::now();
        let mut seen = Vec::new();
        let first = decide_new_window(true, true, false, true, true);
        assert_eq!(first, NewWindow::Held);
        assert!(seen.is_empty(), "a held request leaves nothing behind");
        let address = "https://jobs.example/original-post";
        let fresh = fresh_request(&mut seen, "t1", address, t0 + std::time::Duration::from_millis(40));
        assert_eq!(decide_new_window(true, false, false, true, fresh), NewWindow::Tab { background: false });
        let again = fresh_request(&mut seen, "t1", address, t0 + std::time::Duration::from_millis(80));
        assert_eq!(decide_new_window(true, false, false, true, again), NewWindow::Deny("repeat"), "the address is remembered once it opened");
    }

    #[test]
    fn a_press_asks_for_a_window_for_a_few_seconds() {
        let t0 = Instant::now();
        let presses = vec![("t1".to_string(), t0)];
        assert!(pressed_lately(&presses, "t1", t0 + std::time::Duration::from_secs(2)), "a page may fetch the address before opening it");
        assert!(!pressed_lately(&presses, "t1", t0 + PRESS_ACTIVE));
        assert!(!pressed_lately(&presses, "t2", t0));
    }

    #[test]
    fn a_view_whose_page_lost_its_tab_is_found_by_its_label() {
        let pages = HashMap::from([("t1".to_string(), "page-t1-4".to_string()), ("t2".to_string(), "spare-7".to_string())]);
        assert_eq!(tab_of_view(&pages, "spare-7").as_deref(), Some("t2"));
        assert_eq!(tab_of_view(&pages, "page-t9-1"), None);
    }

    #[test]
    fn an_opener_with_a_popup_is_kept_for_a_while() {
        let t0 = Instant::now();
        let openers = vec![("t1".to_string(), t0)];
        assert!(has_live_popup(&openers, "t1", t0 + std::time::Duration::from_secs(30)));
        assert!(!has_live_popup(&openers, "t2", t0));
        assert!(!has_live_popup(&openers, "t1", t0 + POPUP_GRACE + std::time::Duration::from_secs(1)));
    }

    #[test]
    fn a_parked_view_keeps_its_size_and_is_wholly_outside_the_window() {
        let rect = PageRect { x: 240.0, y: 52.0, width: 1100.0, height: 700.0 };
        let off = parked(rect);
        assert_eq!((off.width, off.height, off.y), (rect.width, rect.height, rect.y));
        assert!(off.x + off.width < 0.0);
    }

    #[tokio::test]
    async fn a_wait_for_paint_ends_when_the_page_paints_and_at_once_if_it_already_has() {
        let painted = Arc::new(Painted::default());
        assert!(tokio::time::timeout(std::time::Duration::from_millis(20), painted.wait()).await.is_err());
        let waiter = painted.clone();
        let waiting = tokio::spawn(async move { waiter.wait().await });
        tokio::time::sleep(std::time::Duration::from_millis(10)).await;
        painted.mark();
        tokio::time::timeout(std::time::Duration::from_secs(2), waiting).await.expect("woken").expect("joined");
        tokio::time::timeout(std::time::Duration::from_millis(20), painted.wait()).await.expect("already painted");
    }

    fn candidate(tab: &str, idle_s: u64, pinned: bool, protected: bool) -> Candidate {
        Candidate { tab: tab.to_string(), idle: std::time::Duration::from_secs(idle_s), pinned, protected }
    }

    #[test]
    fn an_8_gb_machine_keeps_sixteen_lit_tabs_and_the_apps_own_number_wins() {
        assert_eq!(lit_budget(0, Some(8 << 30)), 16);
        assert_eq!(lit_budget(0, Some(2 << 30)), 8);
        assert_eq!(lit_budget(0, Some(64 << 30)), 32);
        assert_eq!(lit_budget(0, None), DEFAULT_WARM);
        assert_eq!(lit_budget(6, Some(8 << 30)), 6);
    }

    #[test]
    fn nothing_is_discarded_under_the_budget_unless_memory_is_critical() {
        let calm = Memory { total: Some(8 << 30), level: Some(37), critical: false };
        let critical = Memory { critical: true, ..calm };
        assert_eq!(discard_reason(7, 16, calm), None);
        assert_eq!(discard_reason(16, 16, calm), None);
        assert_eq!(discard_reason(17, 16, calm), Some("over_budget"));
        assert_eq!(discard_reason(7, 16, critical), Some("memory_critical"));
        assert_eq!(discard_reason(PRESSURE_FLOOR, 16, critical), None);
    }

    #[test]
    fn the_tab_discarded_is_the_longest_unused_one_that_is_not_pinned_protected_or_recent() {
        let order = discard_order(vec![
            candidate("recent", 60, false, false),
            candidate("pinned-old", 9_000, true, false),
            candidate("playing", 9_000, false, true),
            candidate("old", 3_000, false, false),
            candidate("older", 5_000, false, false),
        ]);
        assert_eq!(order.iter().map(|c| c.tab.as_str()).collect::<Vec<_>>(), ["older", "old", "pinned-old"]);
        assert!(discard_order(vec![candidate("recent", RECENT_USE.as_secs(), false, false), candidate("loading", 9_000, false, true)]).is_empty());
    }

    #[test]
    fn a_page_with_something_typed_says_so_and_an_unreadable_answer_does_not() {
        let typed = br#"{"result":{"type":"string","value":"{\"typing\":true,\"heap\":41}"}}"#;
        assert_eq!(parse_reading(typed), (true, Some(41)));
        let idle = br#"{"result":{"type":"string","value":"{\"typing\":false,\"heap\":null}"}}"#;
        assert_eq!(parse_reading(idle), (false, None));
        assert_eq!(parse_reading(b"not json"), (false, None));
    }

    #[test]
    fn meminfo_gives_the_total_and_the_share_available() {
        let memory = parse_meminfo("MemTotal:       16000000 kB\nMemFree:          100000 kB\nMemAvailable:    4000000 kB\n");
        assert_eq!(memory, Memory { total: Some(16_000_000 * 1024), level: Some(25), critical: false });
        assert!(parse_meminfo("MemTotal: 1000 kB\nMemAvailable: 20 kB\n").critical);
        assert_eq!(parse_meminfo(""), Memory::default());
    }

    #[test]
    fn pages_are_told_the_apps_colour_scheme() {
        assert_eq!(scheme_params(true)["features"][0]["value"], "dark");
        assert_eq!(scheme_params(false)["features"][0]["name"], "prefers-color-scheme");
        assert_eq!(scheme_params(false)["features"][0]["value"], "light");
    }

    #[test]
    fn labels_keep_only_safe_characters() {
        assert_eq!(label("t1/../x y"), "page-t1____x_y");
    }

    #[test]
    fn a_download_never_replaces_a_file() {
        let dir = std::env::temp_dir().join(format!("dadi-dl-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("a.pdf"), b"x").unwrap();
        std::fs::write(dir.join("a (2).pdf"), b"x").unwrap();
        assert_eq!(unique_path(&dir, std::ffi::OsStr::new("a.pdf")), dir.join("a (3).pdf"));
        assert_eq!(unique_path(&dir, std::ffi::OsStr::new("b.pdf")), dir.join("b.pdf"));
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_hidden_page_scheme_is_refused_for_tabs() {
        for bad in ["file:///etc/passwd", "tauri://localhost/", "chrome://gpu"] {
            assert!(!matches!(bad.parse::<tauri::Url>().unwrap().scheme(), "http" | "https" | "about"), "{bad}");
        }
    }

    #[test]
    fn page_chords_are_lowercase_and_unique() {
        for combo in PAGE_CHORDS {
            assert_eq!(combo, combo.to_lowercase());
            assert!(combo.starts_with("mod+") || combo.starts_with("ctrl+"), "{combo}");
            assert_eq!(PAGE_CHORDS.iter().filter(|c| **c == combo).count(), 1, "{combo}");
        }
    }

    fn rect(x: f64) -> PageRect {
        PageRect { x, y: 52.0, width: 400.0, height: 300.0 }
    }

    fn view(tab: &str, x: f64) -> PlacedView {
        PlacedView { tab: tab.to_string(), rect: rect(x) }
    }

    #[test]
    fn one_page_shown_alone_goes_in_the_page_region() {
        let state = BrowserState::default();
        state.intend_alone(1, Some("t1"), true);
        state.set_rect(1, rect(240.0));
        assert!(state.wanted("t1") && state.wants_focus("t1"));
        assert_eq!(state.rect_of("t1"), Some(rect(240.0)));
        state.intend_alone(2, Some("t2"), false);
        assert!(!state.wanted("t1") && state.wanted("t2") && !state.wants_focus("t2"));
        assert_eq!(state.rect_of("t2"), Some(rect(240.0)), "the region is the place of whichever page is shown alone");
        state.intend_alone(3, None, false);
        assert!(!state.wanted("t2"));
    }

    #[test]
    fn pages_placed_together_each_have_their_own_rect_and_one_has_the_keyboard() {
        let state = BrowserState::default();
        state.set_rect(1, rect(240.0));
        let views = [view("a", 0.0), view("b", 409.0), view("c", 818.0), view("d", 1227.0)];
        let tabs: Vec<&str> = views.iter().map(|v| v.tab.as_str()).collect();
        assert!(state.intend(2, &tabs, Some("c")));
        state.set_slots(2, &views);
        for v in &views {
            assert!(state.wanted(&v.tab));
            assert_eq!(state.rect_of(&v.tab), Some(v.rect));
        }
        assert!(state.wants_focus("c") && !state.wants_focus("a"));
        // One of them covered: the placement without it. Its rect goes with it, the others keep theirs.
        assert!(state.intend(3, &["a", "c", "d"], None));
        state.set_slots(3, &[view("a", 0.0), view("c", 818.0), view("d", 1227.0)]);
        assert!(!state.wanted("b"));
        assert_eq!(state.rect_of("b"), Some(rect(240.0)), "a page that is not placed has only the region");
        assert_eq!(state.rect_of("d"), Some(rect(1227.0)));
        // One page shown alone again: nothing keeps a rect of its own.
        state.intend_alone(4, Some("a"), true);
        assert_eq!(state.rect_of("a"), Some(rect(240.0)));
        assert!(!state.wanted("c"));
    }

    #[test]
    fn each_page_keeps_the_newest_rect_reported_for_it() {
        let state = BrowserState::default();
        state.set_slots(5, &[view("a", 0.0), view("b", 409.0)]);
        assert!(state.set_slot(8, "a", rect(10.0)), "a divider moved");
        assert!(!state.set_slot(7, "a", rect(5.0)), "an older report of the same page, arriving late");
        assert!(state.set_slot(7, "b", rect(419.0)), "the other page has its own order");
        assert_eq!((state.rect_of("a"), state.rect_of("b")), (Some(rect(10.0)), Some(rect(419.0))));
        // A placement that was sent before the move and lands after it does not take the page back.
        state.set_slots(6, &[view("a", 0.0), view("b", 409.0)]);
        assert_eq!((state.rect_of("a"), state.rect_of("b")), (Some(rect(10.0)), Some(rect(419.0))));
        // A report that lands before the placement it follows is kept for it.
        assert!(state.set_slot(12, "c", rect(900.0)));
        state.set_slots(11, &[view("a", 0.0), view("c", 818.0)]);
        assert_eq!(state.rect_of("c"), Some(rect(900.0)));
        assert_eq!(state.rect_of("b"), None, "b left the placement and no region was ever reported");
    }

    #[test]
    fn an_older_placement_does_not_replace_a_newer_one() {
        let state = BrowserState::default();
        assert!(state.intend(9, &["a", "b"], Some("b")));
        assert!(!state.intend(8, &["c"], Some("c")));
        assert!(state.wanted("a") && state.wanted("b") && !state.wanted("c") && state.wants_focus("b"));
        state.forget_requests();
        assert!(state.intend(1, &["c"], None), "a reloaded UI counts from the start again");
    }

    #[test]
    fn a_placement_is_at_most_four_different_pages_and_the_keyboard_goes_to_one_of_them() {
        let four = [view("a", 0.0), view("b", 1.0), view("c", 2.0), view("d", 3.0)];
        assert!(check_placement(&four, Some("d")).is_ok());
        assert!(check_placement(&[], None).is_ok(), "no pages is every page hidden");
        let five = [view("a", 0.0), view("b", 1.0), view("c", 2.0), view("d", 3.0), view("e", 4.0)];
        assert!(check_placement(&five, None).unwrap_err().starts_with("invalid_request"));
        assert!(check_placement(&[view("a", 0.0), view("a", 1.0)], None).unwrap_err().starts_with("invalid_request"));
        assert!(check_placement(&four, Some("e")).unwrap_err().starts_with("invalid_request"));
    }

    #[test]
    fn a_placement_arrives_from_react_as_json() {
        let views: Vec<PlacedView> = serde_json::from_str(r#"[{"tab":"t1","rect":{"x":0,"y":52,"width":400,"height":300}}]"#).unwrap();
        assert_eq!(views, vec![view("t1", 0.0)]);
        assert_eq!(serde_json::to_value(BrowserEvent::Focus { tab: "t1".into() }).unwrap(), serde_json::json!({"kind": "focus", "tab": "t1"}));
    }

    #[test]
    fn an_older_request_is_ignored() {
        let state = BrowserState::default();
        assert!(state.admit(5));
        assert!(!state.admit(4));
        assert!(state.admit(5));
    }
}

#[cfg(test)]
mod stress {
    use super::*;
    use std::sync::atomic::AtomicUsize;

    /// A stand-in for the engine's views. A view can be messaged only while it is alive; one that was closed stays findable by its label for a while, as CEF's do, and
    /// a message to it is the crash this module guards against.
    #[derive(Default)]
    struct Layer {
        /// label -> 1 alive, 2 closing
        views: Mutex<HashMap<String, u8>>,
        violations: AtomicUsize,
    }

    impl Layer {
        fn create(&self, label: &str) {
            clear_closing(label);
            self.views.lock().unwrap().insert(label.to_string(), 1);
        }
        fn held(&self, label: &str) -> bool {
            self.views.lock().unwrap().contains_key(label)
        }
        fn message(&self, label: &str) {
            if self.views.lock().unwrap().get(label) == Some(&2) {
                self.violations.fetch_add(1, Ordering::SeqCst);
            }
        }
        fn begin_close(&self, label: &str) {
            if let Some(state) = self.views.lock().unwrap().get_mut(label) {
                *state = 2;
            }
        }
        fn reap(&self, label: &str) {
            let mut views = self.views.lock().unwrap();
            if views.get(label) == Some(&2) {
                views.remove(label);
            }
        }
        /// What `show_only`, `browser_set_rect` and the overlay commands do: under the lock, and never to a view that is closing.
        fn guarded_message(&self, label: &str) {
            let _op = native();
            if closing_with(label, |l| self.held(l)) || !self.held(label) {
                return;
            }
            self.message(label);
        }
        /// What `browser_close`, `discard` and `overlay_close` do.
        fn guarded_close(&self, label: &str) {
            let _op = native();
            if !self.held(label) {
                return;
            }
            mark_closing(label);
            self.begin_close(label);
        }
    }

    #[test]
    fn a_message_after_a_close_reaches_a_closing_view_without_the_guard() {
        // The path before the lock and the closing mark: the engine still finds the view by its label.
        let layer = Layer::default();
        layer.create("old-path");
        layer.begin_close("old-path");
        layer.message("old-path");
        assert_eq!(layer.violations.load(Ordering::SeqCst), 1);
    }

    #[test]
    fn the_guard_keeps_a_message_from_a_closing_view() {
        let layer = Layer::default();
        layer.create("guarded");
        layer.guarded_close("guarded");
        layer.guarded_message("guarded");
        assert_eq!(layer.violations.load(Ordering::SeqCst), 0);
        layer.reap("guarded");
        layer.create("guarded");
        layer.guarded_message("guarded");
        assert_eq!(layer.violations.load(Ordering::SeqCst), 0);
    }

    #[test]
    fn rapid_open_close_switch_and_overlay_toggles_never_message_a_closing_view() {
        let layer = std::sync::Arc::new(Layer::default());
        let labels = ["stress-a", "stress-b", "stress-c", "stress-overlay"];
        let workers: Vec<_> = (0..8u64)
            .map(|worker| {
                let layer = layer.clone();
                std::thread::spawn(move || {
                    let mut seed = 0x9e37_79b9_7f4a_7c15u64 ^ (worker + 1).wrapping_mul(0xbf58_476d_1ce4_e5b9);
                    for _ in 0..2000 {
                        seed ^= seed << 13;
                        seed ^= seed >> 7;
                        seed ^= seed << 17;
                        let label = labels[(seed % labels.len() as u64) as usize];
                        match (seed >> 8) % 6 {
                            0 => {
                                let _op = native();
                                if !layer.held(label) {
                                    layer.create(label);
                                }
                            }
                            1 | 2 | 3 => layer.guarded_message(label),
                            4 => layer.guarded_close(label),
                            _ => {
                                let _op = native();
                                layer.reap(label);
                            }
                        }
                    }
                })
            })
            .collect();
        for worker in workers {
            worker.join().unwrap();
        }
        assert_eq!(layer.violations.load(Ordering::SeqCst), 0);
    }
}
