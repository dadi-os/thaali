import { useSyncExternalStore } from "react";

/** The search engines the address bar can send a search to. */
export const SEARCH_ENGINES = {
  google: { name: "Google", url: "https://www.google.com/search?q=" },
  duckduckgo: { name: "DuckDuckGo", url: "https://duckduckgo.com/?q=" },
  bing: { name: "Bing", url: "https://www.bing.com/search?q=" },
  brave: { name: "Brave", url: "https://search.brave.com/search?q=" },
} as const;

export type SearchEngine = keyof typeof SEARCH_ENGINES;

const ENGINE_KEY = "thaali.searchEngine";
const listeners = new Set<() => void>();

/** The engine searches go to; Google until another is chosen. */
export function getSearchEngine(): SearchEngine {
  try {
    const held = localStorage.getItem(ENGINE_KEY);
    return held !== null && held in SEARCH_ENGINES ? (held as SearchEngine) : "google";
  } catch {
    return "google";
  }
}

/** Chooses the engine searches go to. */
export function setSearchEngine(engine: SearchEngine): void {
  localStorage.setItem(ENGINE_KEY, engine);
  for (const listener of listeners) {
    listener();
  }
}

/** The chosen engine, live. */
export function useSearchEngine(): SearchEngine {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSearchEngine,
  );
}

const SCHEME = /^[a-z][a-z0-9+.-]*:/i;
const HOST_PORT = /^[^\s/:]+:\d+(\/|$|\?|#)/;
const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;

/** Whether `host` (no port) is a name or address a page can be served from: localhost, an IP, or a dotted name ending in letters. */
function isHost(host: string): boolean {
  if (host === "localhost" || IPV4.test(host) || /^\[[0-9a-f:.]+\]$/i.test(host)) {
    return true;
  }
  return /^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/i.test(host);
}

/** Hosts reached over plain http because they are on this machine or this network. */
function isPrivate(host: string): boolean {
  return host === "localhost" || IPV4.test(host) || /^\[/.test(host) || /\.(dadi|local|localhost|lan)$/i.test(host);
}

/** What the address bar does with typed text: go to an address, or search. */
export type Destination = { kind: "url" | "search"; url: string };

/**
 * Reads what a person typed into the address bar as Safari does: an address (a scheme, a host with or without a scheme, `localhost:3000`, an IP, a file path)
 * goes there; anything else, including a single word or text with spaces, is a search on `engine`. Null for an empty entry.
 */
export function classifyAddress(text: string, engine: SearchEngine = "google"): Destination | null {
  const typed = text.trim();
  if (typed === "") {
    return null;
  }
  const search = (): Destination => ({ kind: "search", url: SEARCH_ENGINES[engine].url + encodeURIComponent(typed) });
  const url = (address: string): Destination => ({ kind: "url", url: address });
  if (/^(\/|~\/)/.test(typed) && !/\s{2,}/.test(typed)) {
    return url(`file://${typed.replace(/ /g, "%20")}`);
  }
  if (/^[a-z]:[\\/]/i.test(typed)) {
    return url(`file:///${typed.replace(/\\/g, "/").replace(/ /g, "%20")}`);
  }
  if (/\s/.test(typed)) {
    return SCHEME.test(typed) && !HOST_PORT.test(typed) && /^(https?|file):\/\/\S+$/i.test(typed) ? url(typed) : search();
  }
  if (SCHEME.test(typed) && !HOST_PORT.test(typed)) {
    return url(typed);
  }
  const host = /^\[[^\]]+\]/.exec(typed)?.[0] ?? typed.split(/[/:?#]/)[0]!;
  if (!isHost(host)) {
    return search();
  }
  return url(`${isPrivate(host) ? "http" : "https"}://${typed}`);
}

/** What can happen to the address field while it may be being edited. */
export type AddressEvent = "chord" | "away" | "escape";

/**
 * The text being edited after `event`, `null` meaning the field shows its normal display. Cmd+L opens the edit on the page's address and, pressed again, puts it
 * away; a press anywhere else (the page, the sidebar, another window) or Escape discards whatever was typed and shows the display again. Navigating is Enter's, not this.
 */
export function nextEditText(editing: string | null, event: AddressEvent, address: string): string | null {
  if (event === "chord") {
    return editing === null ? address : null;
  }
  return null;
}
