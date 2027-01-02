/** Thaali's local browser engine (Rust, `browser.rs`): commands to light and drive a page, and the events it sends back. */

import type { ChaaviItemType } from "../../types/chaavi";
import { isTauriRuntime } from "./runtime";

/** The page region in logical pixels, relative to the window. */
export type PageRect = { x: number; y: number; width: number; height: number };

/** One page and the rect its view goes in, for several pages on screen at once. */
export type PlacedView = { tab: string; rect: PageRect };

/** What the engine has on screen, and which page has the keyboard (null when none has had it since the app's own view took it). */
export type Placement = { views: PlacedView[]; focused: string | null };

/** The most pages the engine puts on screen at once (`MAX_PLACED` in `browser.rs`). */
export const MAX_PLACED = 4;

/** What the engine tells React; `tab` is the id React gave `open`. */
export type BrowserEvent =
  | { kind: "progress"; tab: string; value: number }
  | { kind: "state"; tab: string; url: string | null; title: string | null; loading: boolean | null; can_back: boolean | null; can_forward: boolean | null; favicon: string | null }
  /** A page asked for a new window; `background` when no press asked for it, so the tab opens without being shown. */
  | { kind: "popup"; opener: string; url: string; background: boolean }
  | { kind: "download"; tab: string; url: string; state: "started" | "done" | "failed"; path: string | null }
  /** A page asked for `permissions` and is waiting; answered with `answerPermission`. `origin` is the site of the tab's page, which the answer is kept for. */
  | { kind: "permission"; id: number; tab: string; workspace: string; origin: string; permissions: string[] }
  /** The page moved on from the permission request it was waiting on. */
  | { kind: "permission_ended"; id: number; tab: string }
  /** The page was allowed the `microphone` or the `camera`, but the operating system refuses it to the app. */
  | { kind: "permission_refused"; tab: string; permission: string }
  /** A page submitted a login and moved on from its form; `change` when it was a password change (the captured password is the new one). */
  | { kind: "login_submitted"; tab: string; host: string; username: string; change: boolean }
  | { kind: "key"; tab: string; key: string }
  | { kind: "audio"; tab: string; playing: boolean }
  /**
   * A page asked for a passkey of the site `rp_id` and waits, under this `request`. A sign-in (`get`) is answered with `answerPasskey`; `allow` holds the
   * credential ids the site accepts (as Chaavi lists them), empty when it accepts any. A new passkey (`create`) for the account `user_name` is answered
   * with `makePasskey`; `exclude` holds the credential ids the site says the account already has.
   */
  | { kind: "passkey"; tab: string; op: "get" | "create"; rp_id: string; allow: string[]; exclude: string[]; user_name: string; request: string }
  /** The page moved on from the passkey request it was waiting on. */
  | { kind: "passkey_ended"; tab: string }
  | { kind: "page_down"; tab: string }
  /** The page was scrolled with the wheel; told at most a few times a second. */
  | { kind: "page_scroll"; tab: string }
  /**
   * The page was right-clicked and did not take the click itself: what is under the pointer, at `x`, `y` in the page view's own px. `edit` is what an editable
   * field can do now, as the engine's edit flags. The engine holds the click until `answerPageMenu`.
   */
  | { kind: "page_menu"; id: number; tab: string; x: number; y: number; link: string; media: string; source: string; has_image: boolean; selection: string; editable: boolean; edit: number; misspelled: string; suggestions: string[]; page_url: string; frame_url: string; inspect: boolean }
  | { kind: "sync_problem"; workspace: string; code: string }
  | { kind: "sync_recovered"; workspace: string }
  | { kind: "display"; id: number; origin: string; wants_audio: boolean }
  | { kind: "warm"; workspace: string; engine: EngineState; sync: SyncState }
  | { kind: "open_failed"; tab: string; message: string }
  | { kind: "discarded"; tab: string; reason: string }
  /** The page entered or left the HTML full screen of one of its elements (a video); the runtime has already put the window full screen, or will give it back. */
  | { kind: "page_fullscreen"; tab: string; on: boolean }
  /** The tab's page view took the keyboard: it was pressed, or given it. With several pages on screen, this is the one the keys and the header belong to. */
  | { kind: "focus"; tab: string };

/** Whether a workspace's spare page (and so its request context, DevTools plumbing and login capture) is up. */
export type EngineState = { state: "warming" } | { state: "ready" } | { state: "failed"; code: string; message: string };

/** Whether a workspace's sign-ins are in step with Nas: not tried yet, in step, or not (with the error code). */
export type SyncState = { state: "pending" } | { state: "synced" } | { state: "unsynced"; code: string };

/** One workspace's readiness, as the engine reports it. */
export type WarmStatus = { workspace: string; engine: EngineState; sync: SyncState };

/** One extension installed in a workspace: `icon` is its own picture as a `data:` address (empty when it has none); `removable` is false for one the person cannot remove. */
export type BrowserExtension = { id: string; name: string; version: string; description: string; enabled: boolean; icon: string; removable: boolean };

/** One saved answer to a permission prompt. */
export type SavedPermission = { workspace: string; origin: string; permission: string; allowed: boolean };

/** Where a new passkey is kept, or why none is made. */
export type PasskeyKeep = { to: "item"; item: string } | { to: "new"; name: string } | { to: "held" } | { to: "refuse" };

/**
 * What was chosen in a page's menu, for the engine: nothing it has to do (the menu closed, or the app ran the row), one of its own commands on what was
 * clicked, a replacement for the misspelled word, or an address to download.
 */
export type PageMenuAnswer =
  | { op: "cancel" }
  | { op: "command"; command: "undo" | "redo" | "cut" | "copy" | "paste" | "paste_plain" | "select_all" | "copy_image" | "inspect" }
  | { op: "replace"; word: string }
  | { op: "save"; url: string };

/** What a lit tab can be told to do. */
export type BrowserControl =
  | { op: "navigate"; url: string }
  | { op: "reload" }
  | { op: "stop" }
  | { op: "back" }
  | { op: "forward" }
  | { op: "zoom"; scale: number }
  | { op: "find"; query: string; backwards: boolean }
  | { op: "clear_find" }
  /** Edit ▸ Undo for a page that holds the keyboard: it undoes its own text, or hands the chord back as a `key` event. */
  | { op: "undo" }
  | { op: "print" }
  | { op: "devtools"; open: boolean };

/** Whether this build has the local engine: the Tauri desktop app. A plain browser (the visual harness, the box-served Thaali) has none. */
export function localEngineAvailable(): boolean {
  return isTauriRuntime();
}

async function invoke<T>(command: string, args: Record<string, unknown>): Promise<T> {
  const { invoke: call } = await import("@tauri-apps/api/core");
  return call<T>(command, args);
}

/** One lit page, as the engine reports it to a UI that has just (re)loaded. */
export type LitTab = { tab: string; workspace: string; url: string };

/** Numbers every show, hide and open, so the engine can ignore one that lands after a newer one. */
let order = 0;

/** The engine's seam; the harness replaces it with a recorder. */
export type BrowserEngine = {
  /**
   * Lights `tab` at `url` in the page region `rect`. Resolves once the page is on screen: after its first paint, or after a few seconds for a site slow to answer.
   * The page that was on screen is hidden at once, so the app's own drawing of the slot shows until then.
   * With `beside`, the page is lit for a placement of several (`place`): nothing on screen is touched, and the page is put in `rect` only if the newest
   * placement holds the tab.
   */
  open(tab: string, workspace: string, url: string, rect: PageRect, beside?: boolean): Promise<void>;
  /**
   * Puts a lit tab's page on screen, in `rect` when given, and resolves once it is there. The page that was on screen is taken off at once, so the app's own drawing
   * of the slot (the arriving tab's kept picture, or its waiting state) shows until the arriving page has drawn a frame. It takes the keyboard unless `focus` is
   * false (something of the app has it, such as the address bar).
   */
  show(tab: string, focus?: boolean, rect?: PageRect): Promise<void>;
  /**
   * Puts several pages on screen at once (at most {@link MAX_PLACED}), each in its own rect, and takes every other page off in the same step: `views` is
   * the whole of what is on screen afterwards, so a page covered by a layer of the app is left out and one uncovered is put back. `focus` names the page
   * that takes the keyboard; without it the keyboard stays where it is. A tab that is not lit yet is put on screen by its `open` (with `beside`) when
   * that finishes. Resolves once every lit page named is on screen. `show` is the same for one page alone in the page region.
   */
  place(views: PlacedView[], focus?: string): Promise<void>;
  /** What is on screen now and which page has the keyboard. */
  placed(): Promise<Placement>;
  hideAll(): Promise<void>;
  /** Moves the page shown alone (`show`, `open`) to `rect`. */
  setRect(rect: PageRect): Promise<void>;
  /** Moves pages placed together (`place`) to their rects, all in one step. Each page keeps the newest rect sent for it, whatever order the calls land in. */
  setRects(views: PlacedView[]): Promise<void>;
  /** Rounds the bottom corners of a page's view by `radius` px (0: square), until changed. Resolves false where the platform cannot clip a page's view, which then stays a rectangle. */
  round(tab: string, radius: number): Promise<boolean>;
  /** Names the workspaces on screen so the engine warms each one in the background; answers with where each stands. */
  warm(workspaces: string[]): Promise<WarmStatus[]>;
  /** The pages that are lit now, for a UI that reloaded and lost track of them. */
  lit(): Promise<LitTab[]>;
  control(tab: string, control: BrowserControl): Promise<void>;
  close(tab: string): Promise<void>;
  discard(tab: string): Promise<void>;
  /** Saves the answer for an origin in a workspace (`null` forgets it); it applies to the page's next request. */
  /** Answers a page's waiting permission request where it stands: allow or block (kept for the site in the workspace), or `null` to leave it unanswered, which refuses the page this once. */
  answerPermission(id: number, allowed: boolean | null): Promise<void>;
  setPermission(workspace: string, origin: string, permission: string, allowed: boolean | null): Promise<void>;
  permissions(): Promise<SavedPermission[]>;
  /** The extensions installed in a workspace. */
  extensions(workspace: string): Promise<BrowserExtension[]>;
  /** Removes an extension from a workspace and resolves with the ones left. */
  removeExtension(workspace: string, id: string): Promise<BrowserExtension[]>;
  /**
   * Saves the login the page just submitted (the password goes from this device's process to Chaavi, never through the UI): a new item, or, given `item`, that
   * item's new password, with its username set too when `setUsername`. Rejects with Chaavi's error code; the capture is kept to try again.
   */
  saveLogin(tab: string, item?: string, setUsername?: boolean): Promise<void>;
  /** Which of `items` holds the password the page just submitted, or null; the comparison happens in this device's process. */
  loginMatches(tab: string, items: string[]): Promise<string | null>;
  setMuted(tab: string, muted: boolean): Promise<void>;
  /** Answers a page's request to share the screen. Sharing asks macOS for Screen Recording permission and rejects with `screen_recording_denied` without it. */
  answerDisplay(id: number, share: boolean): Promise<void>;
  /** Answers the `page_menu` event `id`; the engine lets go of the click. A cancel for a click it no longer holds is not an error. */
  answerPageMenu(id: number, answer: PageMenuAnswer): Promise<void>;
  dropLogin(tab: string): Promise<void>;
  /**
   * Answers the passkey request a tab's page is waiting on: with the passkey of the Chaavi login `item`, read and loaded in this device's process (the key
   * never comes here), or with no item to refuse it. Rejects, and refuses the request, when the passkey cannot be used.
   */
  answerPasskey(tab: string, request: string, item?: string): Promise<void>;
  /**
   * Answers the request for a new passkey a tab's page is waiting on. `item` or `new` has the engine make the key and Chaavi keep it (on that login, which
   * must hold no passkey, or on a new login of that name); it resolves once Chaavi has it, and only then does the page get its answer. It rejects, and the
   * page's request fails, when the passkey was not made or not kept. `held` tells the page the account already has a passkey; `refuse` is Not now.
   */
  makePasskey(tab: string, request: string, keep: PasskeyKeep): Promise<void>;
  evaluate(tab: string, script: string): Promise<string>;
  /** A picture (a `data:` URL) of what the tab's page shows now, to stand in for the page view while something is drawn over its area. */
  snapshot(tab: string): Promise<string>;
  subscribe(listener: (event: BrowserEvent) => void): Promise<() => void>;
};

const tauriEngine: BrowserEngine = {
  open: (tab, workspace, url, rect, beside) => invoke("browser_open", { tab, workspace, url, rect, seq: ++order, beside: beside ?? false }),
  show: (tab, focus, rect) => invoke("browser_show", { tab, seq: ++order, focus, rect }),
  place: (views, focus) => invoke("browser_place", { views, focus: focus ?? null, seq: ++order }),
  placed: () => invoke("browser_placed", {}),
  hideAll: () => invoke("browser_hide_all", { seq: ++order }),
  lit: () => invoke("browser_lit", {}),
  warm: (workspaces) => invoke("browser_warm", { workspaces }),
  setRect: (rect) => invoke("browser_set_rect", { rect, seq: ++order }),
  setRects: (views) => invoke("browser_set_rects", { views, seq: ++order }),
  round: (tab, radius) => invoke("browser_round", { tab, radius }),
  control: (tab, control) => invoke("browser_control", { tab, control }),
  close: (tab) => invoke("browser_close", { tab }),
  discard: (tab) => invoke("browser_discard", { tab }),
  answerPermission: (id, allowed) => invoke("browser_permission_answer", { id, allowed }),
  setPermission: (workspace, origin, permission, allowed) => invoke("browser_set_permission", { workspace, origin, permission, allowed }),
  permissions: () => invoke("browser_permissions", {}),
  extensions: (workspace) => invoke("browser_extensions", { workspace }),
  removeExtension: (workspace, id) => invoke("browser_extension_remove", { workspace, id }),
  setMuted: (tab, muted) => invoke("browser_set_muted", { tab, muted }),
  answerDisplay: (id, share) => invoke("browser_display_answer", { id, share }),
  answerPageMenu: (id, answer) => invoke("browser_page_menu_answer", { id, answer }),
  saveLogin: (tab, item, setUsername) => invoke("browser_save_login", { tab, item: item ?? null, setUsername: setUsername ?? false }),
  loginMatches: (tab, items) => invoke("browser_login_matches", { tab, items }),
  dropLogin: (tab) => invoke("browser_drop_login", { tab }),
  answerPasskey: (tab, request, item) => invoke("browser_passkey", { tab, request, item: item ?? null }),
  makePasskey: (tab, request, keep) => invoke("browser_passkey_make", { tab, request, keep }),
  evaluate: (tab, script) => invoke("browser_eval", { tab, script }),
  snapshot: (tab) => invoke("browser_snapshot", { tab }),
  subscribe: async (listener) => {
    const { listen } = await import("@tauri-apps/api/event");
    return listen<BrowserEvent>("browser-event", (event) => listener(event.payload));
  },
};

/** The pictures of tabs' pages kept on disk, so a cold start can show them on its first frame. Only this device reads them. */
export const snapshotCache = {
  put: (tab: string, picture: string): Promise<void> => invoke("snapshot_cache_put", { tab, picture }),
  get: (tab: string): Promise<string | null> => invoke("snapshot_cache_get", { tab }),
  clear: (tabs: string[]): Promise<void> => invoke("snapshot_cache_clear", { tabs }),
};

/** Sets how many lit pages the engine keeps, for a device that says so itself; without it the engine goes by the machine's memory (16 on an 8 GB Mac). */
export function setWarmLimit(limit: number): Promise<void> {
  return invoke("browser_set_warm_limit", { limit });
}

/** Names the pinned tabs, which the engine discards only when no other tab can be. */
export function setPinnedTabs(tabs: string[]): Promise<void> {
  return invoke("browser_set_pinned", { tabs });
}

/**
 * Tells the engine how pages should look: `dark` is the app's own theme, which every page then sees as `prefers-color-scheme`, and `fadeMs` is how long a page
 * fades in over the picture that stood in for it (0 for none).
 */
export function setPageAppearance(dark: boolean, fadeMs: number): Promise<void> {
  return invoke("browser_set_appearance", { dark, fadeMs });
}

/** A rectangle in window coordinates with a corner radius: the page's slot, or a layer drawn over it. */
export type RegionShape = { x: number; y: number; width: number; height: number; radius: number };

/** What the app draws over the page, for the layered page (`layering.rs`): the slot, the shapes of the layers that meet it, the modal dim or null. */
export type Regions = { slot: RegionShape | null; shapes: RegionShape[]; scrim: number | null };

/** Wraps the main webview above the page views (macOS, once at launch). Rejects where the layered page cannot run. */
export function layeringInstall(): Promise<void> {
  return invoke("layering_install", {});
}

/** Gives the app's own webview the keyboard (it can be with a native page view), so a field of the app can be typed in. A no-op outside the desktop app. */
export async function focusApp(): Promise<void> {
  if (isTauriRuntime()) {
    await invoke("browser_focus_app", {});
  }
}

/** What the attempt to make the app's webview transparent on stock CEF found (`layered_transparent` in the log has the same). */
export type TransparencyReport = { ok: boolean; protocol: string; pixel: string; layers: string };

/** Tries to make the app's webview see-through; undoes itself and reports ok=false when stock CEF keeps it opaque. */
export function layeringTransparent(): Promise<TransparencyReport> {
  return invoke("layering_transparent", {});
}

/** Moves the hole over the page and the shapes drawn over it. */
export function layeringRegions(regions: Regions): Promise<void> {
  return invoke("layering_regions", { regions });
}

let engine: BrowserEngine = tauriEngine;

/** The engine in use. */
export function browserEngine(): BrowserEngine {
  return engine;
}

/** Replaces the engine (tests and the visual harness only). */
export function setBrowserEngine(next: BrowserEngine): void {
  engine = next;
}

/** The web links other apps handed to Dadi since the last call (it is the default browser), oldest first. */
export async function takeOpenedLinks(): Promise<string[]> {
  return invoke<string[]>("browser_take_links", {});
}

/** Calls `listener` whenever links arrive from another app; returns the unsubscribe. */
export async function onOpenedLinks(listener: () => void): Promise<() => void> {
  const { listen } = await import("@tauri-apps/api/event");
  return listen("open-links", listener);
}

/** Whether Dadi is the system's default browser. */
export function defaultBrowserStatus(): Promise<boolean> {
  return invoke<boolean>("default_browser_status", {});
}

/** Asks the system to make Dadi the default browser; resolves with words for what the person must still do, or null when it is done. */
export function setDefaultBrowser(): Promise<string | null> {
  return invoke<string | null>("default_browser_set", {});
}

/** What a fill wrote, by field name only. */
export type FillResult = { filled: string[]; skipped: string[] };

/**
 * Fills a Chaavi item of any type into a lit local page, when the person asks. The values are read and written inside the Thaali process; only field names
 * come back, and none when the page has no field for the item. `host` is the site the person was shown: a page that has left it is refused.
 */
export function fillLocal(tab: string, item: string, host: string): Promise<FillResult> {
  return invoke<FillResult>("browser_fill", { tab, item, host });
}

/** The Chaavi item types a lit local page has fields for, read from the page without any secret. */
export function fillableTypes(tab: string): Promise<ChaaviItemType[]> {
  return invoke<ChaaviItemType[]>("browser_fillable", { tab });
}

/** Another device pushed `workspace`'s sign-ins at `version`: take them into the profile running here (a push of our own is recognised and ignored). */
export function syncChanged(workspace: string, version: number): Promise<void> {
  return invoke("browser_sync_apply", { workspace, version });
}
