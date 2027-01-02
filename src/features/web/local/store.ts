import type { BrowserEvent, WarmStatus } from "../../../shared/desktop/browser";
import type { PageMenuRequest } from "./pageMenu";
import type { NasWebDownload, NasWebLocalPatch, NasWebTab, NasWebTree } from "../../../types/nas";

/** What this device knows about a tab whose page is running here. A tab with no entry is a dim pointer. */
export type LocalPage = {
  url: string;
  title: string;
  loading: boolean;
  /** How far the load has come, 0 to 1, as the engine counts it; null until it has said. */
  progress: number | null;
  can_back: boolean;
  can_forward: boolean;
  favicon: string | null;
};

type Listener = () => void;

/** What a page asked for and is waiting on: the engine's id of the request, the site the answer is kept for, and each permission by name. */
export type PermissionAsk = { id: number; workspace: string; origin: string; permissions: string[] };
/** The requests each tab's page is waiting on, oldest first. */
let asks = new Map<string, PermissionAsk[]>();

/**
 * A passkey request a tab's page is waiting on, for the site `rpId`: a sign-in (`get`, with the credential ids the site accepts, none meaning any) or a new
 * passkey (`create`, for the account `userName`, with the credential ids the site says that account already has), and the request to answer.
 */
export type PasskeyAsk = { op: "get" | "create"; rpId: string; allow: string[]; exclude: string[]; userName: string; request: string };
let passkeyAsks = new Map<string, PasskeyAsk>();

let playing = new Set<string>();
let muted = new Set<string>();

/** Whether this device mutes a tab's page. */
export function isMuted(tab: string): boolean {
  return muted.has(tab);
}

/** Records that this device mutes (or stops muting) a tab's page. */
export function markMuted(tab: string, value: boolean): void {
  muted = new Set(muted);
  if (value) muted.add(tab);
  else muted.delete(tab);
  publish(new Map(lit));
}

/** A login a page submitted and moved on from: the site, the username and whether it was a password change. Whether Chaavi holds it is decided after (`logins.ts`). */
export type LoginOffer = { host: string; username: string; change: boolean };
let offers = new Map<string, LoginOffer>();
/** The Chaavi item each tab was last filled from, to tell which login a password-only or change form belongs to. */
const filledFrom = new Map<string, string>();

/** Remembers that `tab` was just filled from Chaavi item `item`. */
export function noteFilled(tab: string, item: string): void {
  filledFrom.set(tab, item);
}

/** The Chaavi item `tab` was last filled from, if any. */
export function lastFilledOf(tab: string): string | undefined {
  return filledFrom.get(tab);
}

const NEVER_KEY = "thaali.neverSaveLogin";

/** Sites the person said Chaavi should never offer to save a login for, on this device. */
export function neverSavedHosts(): string[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(NEVER_KEY) ?? "[]");
    return Array.isArray(list) ? list.filter((h): h is string => typeof h === "string") : [];
  } catch {
    return [];
  }
}

/** Remembers that no login should be offered for `host` again. */
export function neverSaveFor(host: string): void {
  localStorage.setItem(NEVER_KEY, JSON.stringify([...new Set([...neverSavedHosts(), host])]));
}

const pageDowns = new Set<() => void>();

/** Hears a press on the native page, which never reaches this document; returns the unsubscribe function. */
export function onPageDown(listener: () => void): () => void {
  pageDowns.add(listener);
  return () => void pageDowns.delete(listener);
}

/** The login a tab's page just submitted, offered for saving. */
export function offerOf(tab: string): LoginOffer | undefined {
  return offers.get(tab);
}

/** Forgets the offer once it is saved or declined. */
export function clearOffer(tab: string): void {
  if (offers.delete(tab)) {
    offers = new Map(offers);
    publish(new Map(lit));
  }
}

/** The question a tab's page has waited on longest, if any: the one to ask now. */
export function askOf(tab: string): PermissionAsk | undefined {
  return asks.get(tab)?.[0];
}

/** Forgets a tab's question once it is answered or the page has moved on; the next one it is waiting on, if any, is then the one to ask. */
export function clearAsk(tab: string, id: number): void {
  const waiting = asks.get(tab);
  if (waiting?.some((ask) => ask.id === id)) {
    const rest = waiting.filter((ask) => ask.id !== id);
    asks = new Map(asks);
    if (rest.length === 0) {
      asks.delete(tab);
    } else {
      asks.set(tab, rest);
    }
    publish(new Map(lit));
  }
}

/** The passkey sign-in a tab's page is waiting on, if any. */
export function passkeyAskOf(tab: string): PasskeyAsk | undefined {
  return passkeyAsks.get(tab);
}

/** Forgets a tab's passkey request once it is answered or the page moved on. */
export function clearPasskeyAsk(tab: string): void {
  if (passkeyAsks.delete(tab)) {
    passkeyAsks = new Map(passkeyAsks);
    publish(new Map(lit));
  }
}

/** How many of this device's downloads the toolbar lists. */
const DOWNLOADS_KEPT = 20;
let downloads: NasWebDownload[] = [];

/** What this device's own pages have downloaded since the app started, newest first. */
export function localDownloads(): NasWebDownload[] {
  return downloads;
}

const warmth = new Map<string, WarmStatus>();
const openFailures = new Map<string, string>();

/** Where a workspace's engine and sign-ins stand, once the engine has said. */
export function warmOf(workspace: string): WarmStatus | undefined {
  return warmth.get(workspace);
}

/** Why a tab's page could not be opened, if the engine said so. */
export function openFailure(tab: string): string | undefined {
  return openFailures.get(tab);
}

/** Takes the engine's answer about which workspaces are warm. */
export function setWarm(statuses: WarmStatus[]): void {
  statuses.forEach((s) => warmth.set(s.workspace, s));
  publish(new Map(lit));
}

let pageMenu: PageMenuRequest | null = null;

/** The right click a page is waiting on a menu for, if any: the newest one, since the engine holds one at a time. */
export function pageMenuAsk(): PageMenuRequest | null {
  return pageMenu;
}

/** Forgets the right click `id` (or whichever is waiting) once its menu has closed. */
export function clearPageMenu(id?: number): void {
  if (pageMenu !== null && (id === undefined || pageMenu.id === id)) {
    pageMenu = null;
    publish(new Map(lit));
  }
}

let displays: Array<{ id: number; origin: string }> = [];

/** The oldest request to share the screen that is waiting for an answer, if any; later ones wait their turn. */
export function displayAsk(): { id: number; origin: string } | null {
  return displays[0] ?? null;
}

/** Forgets the screen share request once it is answered. */
export function clearDisplay(): void {
  displays = displays.slice(1);
  publish(new Map(lit));
}

let focused: string | null = null;

/**
 * The tab whose page view last took the keyboard (a press in it, or the engine giving it), or null when no page has since the app started or that page went.
 * With several pages on screen it is the one the header, the keys and the menus act on. It says nothing of whether the app's own window has the keyboard now.
 */
export function focusedPage(): string | null {
  return focused;
}

let lit = new Map<string, LocalPage>();
let version = 0;
const listeners = new Set<Listener>();

function publish(next: Map<string, LocalPage>): void {
  lit = next;
  version += 1;
  for (const listener of listeners) {
    listener();
  }
}

/** Listens for any change to the lit tabs; returns the unsubscribe function. */
export function subscribeLocal(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Changes whenever a lit tab appears, changes or goes. */
export function localVersion(): number {
  return version;
}

/** The lit page of a tab, or undefined while it is only a pointer. */
export function litPage(tab: string): LocalPage | undefined {
  return lit.get(tab);
}

/** Records that a tab's page is now running here, at `url`. */
export function markLit(tab: string, url: string, title = ""): void {
  openFailures.delete(tab);
  publish(new Map(lit).set(tab, { url, title, loading: true, progress: null, can_back: false, can_forward: false, favicon: null }));
}

/** Folds one engine event into the lit tabs. Events for a tab that is not lit (a late one after a close) are dropped. */
export function applyBrowserEvent(event: BrowserEvent): void {
  if (event.kind === "warm") {
    setWarm([{ workspace: event.workspace, engine: event.engine, sync: event.sync }]);
    return;
  }
  if (event.kind === "download") {
    // The engine names the file when it starts; the report that it ended may carry no path.
    const path = event.path ?? downloads.find((download) => download.id === event.url)?.path;
    const name = (path ?? event.url).split(/[\\/]/).pop() || "file";
    downloads = [{ type: "tab_download" as const, tab: event.tab, id: event.url, name, state: event.state, path }, ...downloads.filter((download) => download.id !== event.url)].slice(0, DOWNLOADS_KEPT);
    publish(new Map(lit));
    return;
  }
  if (event.kind === "open_failed") {
    openFailures.set(event.tab, event.message);
    publish(new Map(lit));
    return;
  }
  if (event.kind === "focus") {
    if (focused !== event.tab) {
      focused = event.tab;
      publish(new Map(lit));
    }
    return;
  }
  if (event.kind === "discarded") {
    focused = focused === event.tab ? null : focused;
    const next = new Map(lit);
    next.delete(event.tab);
    publish(next);
    return;
  }
  if (event.kind === "audio") {
    playing = new Set(playing);
    if (event.playing) playing.add(event.tab);
    else playing.delete(event.tab);
    publish(new Map(lit));
    return;
  }
  if (event.kind === "page_down") {
    pageDowns.forEach((listener) => listener());
    return;
  }
  if (event.kind === "page_menu") {
    pageMenu = { id: event.id, tab: event.tab, x: event.x, y: event.y, link: event.link, media: event.media, source: event.source, hasImage: event.has_image, selection: event.selection, editable: event.editable, edit: event.edit, misspelled: event.misspelled, suggestions: event.suggestions, pageUrl: event.page_url, inspect: event.inspect };
    publish(new Map(lit));
    return;
  }
  if (event.kind === "page_scroll") {
    // A menu drawn at the pointer does not follow the page under it.
    if (pageMenu?.tab === event.tab) {
      clearPageMenu();
    }
    return;
  }
  if (event.kind === "passkey") {
    passkeyAsks = new Map(passkeyAsks).set(event.tab, { op: event.op, rpId: event.rp_id, allow: event.allow, exclude: event.exclude, userName: event.user_name, request: event.request });
    publish(new Map(lit));
    return;
  }
  if (event.kind === "passkey_ended") {
    clearPasskeyAsk(event.tab);
    return;
  }
  if (event.kind === "display") {
    displays = [...displays, { id: event.id, origin: event.origin }];
    publish(new Map(lit));
    return;
  }
  if (event.kind === "login_submitted") {
    offers = new Map(offers).set(event.tab, { host: event.host, username: event.username, change: event.change });
    publish(new Map(lit));
    return;
  }
  if (event.kind === "permission") {
    asks = new Map(asks).set(event.tab, [...(asks.get(event.tab) ?? []), { id: event.id, workspace: event.workspace, origin: event.origin, permissions: event.permissions }]);
    publish(new Map(lit));
    return;
  }
  if (event.kind === "permission_ended") {
    clearAsk(event.tab, event.id);
    return;
  }
  if (event.kind === "progress") {
    const page = lit.get(event.tab);
    if (page !== undefined) {
      // The engine says "all of it" once the page is read and drawn, which is often before the last image is in; said after the load has been reported over, it belongs to no load still running.
      publish(new Map(lit).set(event.tab, { ...page, progress: event.value >= 1 && !page.loading ? null : Math.min(1, event.value) }));
    }
    return;
  }
  if (event.kind !== "state") {
    return;
  }
  const held = lit.get(event.tab);
  if (held === undefined) {
    return;
  }
  publish(
    new Map(lit).set(event.tab, {
      url: event.url ?? held.url,
      title: event.title ?? held.title,
      loading: event.loading ?? held.loading,
      // A load that ended leaves no figure behind for the next one to start from.
      progress: event.loading === false ? null : held.progress,
      can_back: event.can_back ?? held.can_back,
      can_forward: event.can_forward ?? held.can_forward,
      favicon: event.favicon ?? held.favicon,
    }),
  );
}

/** Forgets a tab whose page was closed. */
export function markDim(tab: string): void {
  if (lit.has(tab)) {
    const next = new Map(lit);
    next.delete(tab);
    filledFrom.delete(tab);
    focused = focused === tab ? null : focused;
    publish(next);
  }
}

/** The pages the engine is shutting, by tab, until each is gone. */
const shutting = new Map<string, Promise<unknown>>();

/** Notes that the engine is shutting a tab's page, `closing` settling once it is gone, so the tab is not opened again over the page that is leaving. */
export function markShutting(tab: string, closing: Promise<unknown>): void {
  shutting.set(tab, closing);
  void closing.finally(() => shutting.get(tab) === closing && shutting.delete(tab));
}

/** The shutting of a tab's page that is still going on, to wait for before opening the tab again; undefined when none is. */
export function shuttingOf(tab: string): Promise<unknown> | undefined {
  return shutting.get(tab);
}

/** Empties the store (tests). */
export function resetLocal(): void {
  filledFrom.clear();
  asks = new Map();
  passkeyAsks = new Map();
  pageMenu = null;
  focused = null;
  publish(new Map());
}

/**
 * A tab as every piece of browser chrome should see it: a local tab is `live` with the page's own address, title and navigation state
 * while its page runs here, and `frozen` (a dim pointer) while it does not. Box tabs pass through untouched.
 */
export function withLocalState(tab: NasWebTab): NasWebTab {
  if (tab.where !== "local") {
    return tab;
  }
  return kept(tab, seenLocal(tab));
}

/** What each local tab looked like the last time it was seen through its page, to give back the same object while nothing about it changed. */
const shown = new Map<string, { from: NasWebTab; out: NasWebTab }>();

/** `out` for `from`, or the object given last time when it says the same: one lit page changing must not make every row, and the tree, a new object. */
function kept(from: NasWebTab, out: NasWebTab): NasWebTab {
  const before = shown.get(from.id);
  if (before !== undefined && before.from === from) {
    const keys = Object.keys(out) as (keyof NasWebTab)[];
    if (keys.length === Object.keys(before.out).length && keys.every((key) => Object.is(out[key], before.out[key]))) {
      return before.out;
    }
  }
  shown.set(from.id, { from, out });
  return out;
}

function seenLocal(tab: NasWebTab): NasWebTab {
  const page = lit.get(tab.id);
  if (page === undefined) {
    return { ...tab, state: "frozen", loading: false, can_back: false, can_forward: false };
  }
  return { ...tab, audio: muted.has(tab.id) ? "muted" : playing.has(tab.id) ? "playing" : undefined, state: "live", url: page.url, title: page.title !== "" ? page.title : tab.title, loading: page.loading, can_back: page.can_back, can_forward: page.can_forward };
}

/** The tree with every local tab seen through {@link withLocalState}. */
export function withLocalTree(tree: NasWebTree): NasWebTree {
  if (!tree.tabs.some((tab) => tab.where === "local")) {
    return tree;
  }
  const tabs = tree.tabs.map(withLocalState);
  const before = seenTree;
  if (before !== null && before.from === tree && before.out.tabs.length === tabs.length && tabs.every((tab, at) => tab === before.out.tabs[at])) {
    return before.out;
  }
  seenTree = { from: tree, out: { ...tree, tabs } };
  return seenTree.out;
}

let seenTree: { from: NasWebTree; out: NasWebTree } | null = null;

/** What each lit tab last said, folded until a quiet moment and then told to Nas. */
export const pendingReports = new Map<string, { change: NasWebLocalPatch; timer: ReturnType<typeof setTimeout> }>();

/** Forgets a tab's report that has not been sent yet, for a tab that is going away. */
export function dropReport(tab: string): void {
  const held = pendingReports.get(tab);
  if (held !== undefined) {
    clearTimeout(held.timer);
    pendingReports.delete(tab);
  }
}

const ZOOM_STEPS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5];
const zooms = new Map<string, number>();

/** How far a tab's page is zoomed on this device (1 is the page's own size). */
export function zoomOf(tab: string): number {
  return zooms.get(tab) ?? 1;
}

/** Moves a tab's zoom one step in or out (`direction` 1 or -1), or back to 1 (0); returns the new zoom, and tells the lit tabs so the toolbar shows it. */
export function stepZoom(tab: string, direction: 1 | 0 | -1): number {
  const now = zoomOf(tab);
  const next = direction === 0 ? 1 : direction === 1 ? (ZOOM_STEPS.find((z) => z > now + 1e-6) ?? now) : ([...ZOOM_STEPS].reverse().find((z) => z < now - 1e-6) ?? now);
  if (next === 1) {
    zooms.delete(tab);
  } else {
    zooms.set(tab, next);
  }
  publish(new Map(lit));
  return next;
}

const closed = new Map<string, string[]>();

/** Remembers the address of a local tab that was closed in `workspace`, so it can be reopened (the last ten). */
export function rememberClosed(workspace: string, url: string): void {
  if (url === "" || url === "about:blank") {
    return;
  }
  closed.set(workspace, [...(closed.get(workspace) ?? []), url].slice(-10));
}

/** The address of the tab most recently closed in `workspace`, taken off the list; undefined when there is none. */
export function takeClosed(workspace: string): string | undefined {
  const stack = closed.get(workspace) ?? [];
  const url = stack.pop();
  closed.set(workspace, stack);
  return url;
}
