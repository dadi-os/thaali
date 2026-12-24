import { pushToast } from "../../contexts/toasts";
import { note } from "../../contexts/note";
import { recordUndo } from "../../contexts/undo";
import { showPrompt } from "../../contexts/prompts";
import type { NasWebTab } from "../../types/nas";
import { classifyAddress, getSearchEngine } from "./address";

/**
 * A pinned tab is a bookmark: `pinned_url` is the address it goes back to and `url` the page it is on now. Until the box that records `pinned_url` is
 * deployed a pinned tab carries none, and its current address stands in for it on screen; it is never written from that.
 */
export function pinnedAddress(tab: NasWebTab): string {
  return tab.pinned ? (tab.pinned_url ?? tab.url) : "";
}

/** Whether a pinned tab is somewhere other than its bookmark. */
export function isAway(tab: NasWebTab): boolean {
  return tab.pinned && tab.pinned_url !== undefined && tab.pinned_url !== "" && tab.url !== tab.pinned_url;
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

/** What Update pinned tab needs: sending the new bookmark to Nas (which loads and opens nothing), and the words of a failure. */
export type PinDeps = { setPinnedUrl: (id: string, url: string) => Promise<unknown>; failure: (error: unknown) => string };

/**
 * Update pinned tab, one action for every case. A page running here that is not at its bookmark becomes the bookmark, and a quiet note says so; Cmd+Z puts the old one back. A tab
 * that is not running here shows its bookmark under the address bar, to change in place; Confirm sends it and loads nothing.
 */
export async function updatePinnedTab(tab: NasWebTab, deps: PinDeps): Promise<void> {
  const key = `web-pin-${tab.id}`;
  const before = pinnedAddress(tab);
  switch (pinUpdateCase(tab)) {
    case "update":
      try {
        await deps.setPinnedUrl(tab.id, tab.url);
      } catch (error) {
        pushToast({ key, tone: "error", title: "Couldn’t update the pinned tab", body: deps.failure(error) });
        return;
      }
      recordUndo({ label: "update the pinned tab", undo: () => deps.setPinnedUrl(tab.id, before) });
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
              recordUndo({ label: "update the pinned tab", undo: () => deps.setPinnedUrl(tab.id, before) });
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
