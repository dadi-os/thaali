import { note } from "../../contexts/note";
import { recordUndo } from "../../contexts/undo";
import { showPrompt } from "../../contexts/prompts";
import type { NasFileView, NasWebTab } from "../../types/nas";
import { classifyAddress, getSearchEngine } from "./address";

/**
 * A pinned tab is a bookmark: `pinned_url` is the address it goes back to and `url` the page it is on now. Until the box that records `pinned_url` is
 * deployed a pinned tab carries none, and its current address stands in for it on screen; it is never written from that.
 */
export function pinnedAddress(tab: NasWebTab): string {
  return tab.pinned ? (tab.pinned_url ?? tab.url) : "";
}

/** Where a tab is that its own record does not say: the `file://` link of the file or folder an IDE tab shows, which Nas does not hold. */
export type Here = { file?: string };

/** The home of a pinned tab, whatever its kind: a page's bookmark, a file tab's link, a terminal's directory. Empty when it has none. */
export function homeOf(tab: NasWebTab): string {
  if (!tab.pinned) {
    return "";
  }
  return (tab.kind === "file" ? tab.pinned_path : tab.kind === "terminal" ? tab.pinned_cwd : tab.pinned_url) ?? "";
}

/** What a pinned tab's home is called, for "Return to …": the bookmark's site (`canvas.example.edu`), the name of a file tab's file or folder, a terminal's directory. */
export function homeName(tab: NasWebTab): string {
  const home = homeOf(tab);
  if (tab.kind === "web") {
    try {
      return new URL(home).host.replace(/^www\./, "") || home;
    } catch {
      return home;
    }
  }
  const last = home.replace(/\/+$/, "").split("/").pop() ?? home;
  return tab.kind === "file" ? decodeURIComponent(last) : last;
}

/** Where a tab is now, in the same terms as {@link homeOf}: the page's address, the link of what the IDE shows (the tab's own link until it shows another), the shell's directory. */
export function placeOf(tab: NasWebTab, here: Here = {}): string {
  return tab.kind === "file" ? (here.file ?? tab.path ?? "") : tab.kind === "terminal" ? (tab.terminal?.cwd ?? "") : tab.url;
}

/** The view a file tab's file is in now, as the box holds it: rendered, or its text (which is also what no word of it means). */
export function viewNow(tab: NasWebTab): NasFileView {
  return tab.view_state?.mode === "view" ? "view" : "edit";
}

/**
 * The view a pinned file tab goes home to, which its home keeps with its path; undefined for any other tab and while the box keeps none (an older Nas sends no `pinned_view`; the home is then only a
 * place, and no view is ever written from that).
 */
export function homeView(tab: NasWebTab): NasFileView | undefined {
  return tab.pinned && tab.kind === "file" ? tab.pinned_view : undefined;
}

/** Whether a pinned tab is somewhere other than its home: at another place, or, for a file, at its home but turned to the other view. The lines a file link names are not another place. */
export function isAway(tab: NasWebTab, here: Here = {}): boolean {
  const home = homeOf(tab);
  const at = (place: string) => (tab.kind === "file" ? place.replace(/#.*$/, "") : place);
  const view = homeView(tab);
  return home !== "" && (at(placeOf(tab, here)) !== at(home) || (view !== undefined && viewNow(tab) !== view));
}

/** What Update pinned tab needs for a file or terminal tab: `putHome` shows the new home (and, for a file tab whose home keeps a view, that view) at once and sends it behind, and says so itself if the box refuses it. */
export type HomeDeps = { putHome: (tab: NasWebTab, home: string, view?: NasFileView) => Promise<unknown> };

/**
 * Update pinned tab for a file or terminal tab: the place it is at, in the view it is in, becomes its home at once, a quiet note says so and Cmd+Z puts the old home back as it was, view and all.
 * Nothing happens at home or when the place is not known.
 */
export async function updatePinnedHome(tab: NasWebTab, here: Here, deps: HomeDeps): Promise<void> {
  const before = homeOf(tab);
  const now = placeOf(tab, here);
  if (before === "" || now === "" || !isAway(tab, here)) {
    return;
  }
  // A home that keeps no view (an older box) is put as a place alone.
  const view = homeView(tab);
  const put = (home: string, kept: NasFileView) => (view === undefined ? deps.putHome(tab, home) : deps.putHome(tab, home, kept));
  await put(now, viewNow(tab));
  recordUndo({ label: "update the pinned tab", undo: () => put(before, view ?? "edit") });
  note("Pinned tab updated");
}

/** What the Update pinned tab action does to this tab: `update` takes the page it is on as the bookmark, `edit` asks for the address (the page is not running here), `current` means it is already there. */
export type PinUpdate = "none" | "update" | "edit" | "current";

/** Which case of Update pinned tab a tab is in. */
export function pinUpdateCase(tab: NasWebTab): PinUpdate {
  if (!tab.pinned) {
    return "none";
  }
  if (tab.state !== "live") {
    return "edit";
  }
  return tab.url === pinnedAddress(tab) ? "current" : "update";
}

/** An address as a short phrase: the host and path, with no scheme, no `www.` and no trailing slash. */
export function pinWords(url: string): string {
  try {
    const parsed = new URL(url);
    const path = parsed.pathname === "/" ? "" : parsed.pathname.replace(/\/$/, "");
    return `${parsed.host.replace(/^www\./, "")}${path}`;
  } catch {
    return url;
  }
}

/** Reads what was typed as the address to pin: the address bar's own rule, a bare host getting https://, and a search is not an address. Returns the address, or the reason it is refused. */
export function pinAddressFrom(text: string): { url: string } | { error: string } {
  const found = classifyAddress(text, getSearchEngine());
  if (found === null || found.kind === "search") {
    return { error: "That is not a web address" };
  }
  return { url: found.url };
}

/**
 * What Update pinned tab needs. `putPinnedUrl` shows a bookmark the box is sure to take (the address a page is on, or the bookmark before) at once and sends it behind, and says so itself if the box refuses it.
 * `setPinnedUrl` sends a typed address and waits, because the box decides whether it is one (`invalid_url`); `failure` is the words of its refusal. Neither loads or opens anything.
 */
export type PinDeps = { putPinnedUrl: (id: string, url: string) => Promise<unknown>; setPinnedUrl: (id: string, url: string) => Promise<unknown>; failure: (error: unknown) => string };

/**
 * Update pinned tab, one action for every case. A page running here that is not at its bookmark becomes the bookmark at once, and a quiet note says so; Cmd+Z puts the old one back. A tab
 * that is not running here shows its bookmark under the address bar, to change in place; Confirm sends it, waits for the box to take it and loads nothing.
 */
export async function updatePinnedTab(tab: NasWebTab, deps: PinDeps): Promise<void> {
  const key = `web-pin-${tab.id}`;
  const before = pinnedAddress(tab);
  switch (pinUpdateCase(tab)) {
    case "update":
      await deps.putPinnedUrl(tab.id, tab.url);
      recordUndo({ label: "update the pinned tab", undo: () => deps.putPinnedUrl(tab.id, before) });
      note(`Pinned tab updated to ${pinWords(tab.url)}`);
      return;
    case "edit":
      showPrompt({
        key,
        title: "Pinned address",
        edit: {
          value: before,
          confirmLabel: "Confirm",
          submit: async (text) => {
            const read = pinAddressFrom(text);
            if ("error" in read) {
              return read.error;
            }
            try {
              await deps.setPinnedUrl(tab.id, read.url);
              recordUndo({ label: "update the pinned tab", undo: () => deps.putPinnedUrl(tab.id, before) });
              return null;
            } catch (error) {
              return deps.failure(error);
            }
          },
        },
      });
      return;
    default:
      return;
  }
}
