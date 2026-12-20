import { pushToast } from "../../../contexts/toasts";
import type { BrowserEvent, WarmStatus } from "../../../shared/desktop/browser";
import type { NasWebLocalPatch, NasWebTab, NasWebTree } from "../../../types/nas";

/** What this device knows about a tab whose page is running here. A tab with no entry is a dim pointer. */
export type LocalPage = {
  url: string;
  title: string;
  loading: boolean;
  can_back: boolean;
  can_forward: boolean;
  favicon: string | null;
};

type Listener = () => void;

/** A permission a page asked for that nothing has answered yet. */
export type PermissionAsk = { workspace: string; origin: string; permission: string };
let asks = new Map<string, PermissionAsk>();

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

/** A login a page submitted that Chaavi does not hold: the site and username only. */
export type LoginOffer = { host: string; username: string };
let offers = new Map<string, LoginOffer>();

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

/** Where the sign-in field with focus is, in the page's own viewport. */
export type FocusedField = { field: "username" | "password" | "otp"; x: number; y: number; w: number; h: number };
let fields = new Map<string, FocusedField>();
const pageDowns = new Set<() => void>();

/** Hears a press on the native page, which never reaches this document; returns the unsubscribe function. */
export function onPageDown(listener: () => void): () => void {
  pageDowns.add(listener);
  return () => void pageDowns.delete(listener);
}
const chipKeys = new Set<(tab: string, key: "up" | "down" | "enter" | "esc") => void>();

/** The sign-in field that has focus on a lit tab, if any. */
export function fieldOf(tab: string): FocusedField | undefined {
  return fields.get(tab);
}

/** Hears the keys pressed in the page's field while a suggestion is shown; returns the unsubscribe function. */
export function onChipKey(listener: (tab: string, key: "up" | "down" | "enter" | "esc") => void): () => void {
  chipKeys.add(listener);
  return () => void chipKeys.delete(listener);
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

/** The question a tab's page is waiting on, if any. */
export function askOf(tab: string): PermissionAsk | undefined {
  return asks.get(tab);
}

/** Forgets a tab's question once it is answered or the page is gone. */
export function clearAsk(tab: string): void {
  if (asks.delete(tab)) {
    asks = new Map(asks);
    publish(new Map(lit));
  }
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
  publish(new Map(lit).set(tab, { url, title, loading: true, can_back: false, can_forward: false, favicon: null }));
}

/**
 * Resolves once the page of `tab` has finished its first load (it has drawn something at its bounds), or after `timeoutMs` when it is slow: the page view is shown
 * only then, over the picture the slot already holds, so a blank view is never seen.
 */
export function afterFirstPaint(tab: string, timeoutMs: number): Promise<void> {
  return new Promise((resolve) => {
    let stop = (): void => undefined;
    const timer = setTimeout(() => {
      stop();
      resolve();
    }, timeoutMs);
    const check = () => {
      if (litPage(tab)?.loading === false) {
        clearTimeout(timer);
        stop();
        resolve();
      }
    };
    stop = subscribeLocal(check);
    check();
  });
}

/** Folds one engine event into the lit tabs. Events for a tab that is not lit (a late one after a close) are dropped. */
export function applyBrowserEvent(event: BrowserEvent): void {
  if (event.kind === "warm") {
    setWarm([{ workspace: event.workspace, engine: event.engine, sync: event.sync }]);
    return;
  }
  if (event.kind === "open_failed") {
    openFailures.set(event.tab, event.message);
    publish(new Map(lit));
    return;
  }
  if (event.kind === "discarded") {
    const next = new Map(lit);
    next.delete(event.tab);
    fields.delete(event.tab);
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
  if (event.kind === "field") {
    fields = new Map(fields).set(event.tab, { field: event.field, x: event.x, y: event.y, w: event.w, h: event.h });
    publish(new Map(lit));
    return;
  }
  if (event.kind === "field_blur") {
    if (fields.has(event.tab)) {
      fields = new Map(fields);
      fields.delete(event.tab);
      publish(new Map(lit));
    }
    return;
  }
  if (event.kind === "page_down") {
    pageDowns.forEach((listener) => listener());
    return;
  }
  if (event.kind === "chip_key") {
    chipKeys.forEach((listener) => listener(event.tab, event.key));
    return;
  }
  if (event.kind === "passkey") {
    pushToast({ key: "web-passkey", tone: "info", title: "Passkeys need Dadi to be signed by Apple", body: "Use another method, such as a code or a push approval." });
    return;
  }
  if (event.kind === "display") {
    displays = [...displays, { id: event.id, origin: event.origin }];
    publish(new Map(lit));
    return;
  }
  if (event.kind === "login_submitted") {
    offers = new Map(offers).set(event.tab, { host: event.host, username: event.username });
    publish(new Map(lit));
    return;
  }
  if (event.kind === "permission") {
    asks = new Map(asks).set(event.tab, { workspace: event.workspace, origin: event.origin, permission: event.permission });
    publish(new Map(lit));
    return;
  }
  if (event.kind !== "state") {
    return;
  }
  const held = lit.get(event.tab);
  if (held === undefined) {
    return;
  }
  if (event.url !== undefined && event.url !== held.url && fields.has(event.tab)) {
    // A new page has no focused field until it takes one.
    fields = new Map(fields);
    fields.delete(event.tab);
  }
  publish(
    new Map(lit).set(event.tab, {
      url: event.url ?? held.url,
      title: event.title ?? held.title,
      loading: event.loading ?? held.loading,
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
    fields.delete(tab);
    publish(next);
  }
}

/** Empties the store (tests). */
export function resetLocal(): void {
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
