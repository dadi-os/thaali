import { getJson } from "../../../shared/desktop/http";
import { SEARCH_ENGINES, type SearchEngine } from "../address";
import { pinWords } from "../pin";
import type { NasWebTab } from "../../../types/nas";

/** Where search suggestions come from: Google's public endpoint, which needs no key. Only asked while Google is the chosen engine, so what is typed goes nowhere the person did not choose. */
export const SUGGEST_URL = "https://suggestqueries.google.com/complete/search?client=firefox&q=";

/** One line of the address bar's list: a tab already open (Enter switches to it) or a search the engine suggests (Enter goes to its results). */
export type Suggestion = { kind: "tab"; tab: string; title: string; detail: string } | { kind: "search"; text: string };

/** Reads the endpoint's answer, `[query, [suggestion, ...], ...]`; anything else is no suggestions. */
export function parseSuggestions(body: unknown): string[] {
  if (!Array.isArray(body) || !Array.isArray(body[1])) {
    return [];
  }
  return body[1].filter((entry): entry is string => typeof entry === "string" && entry.trim() !== "");
}

/** Asks for suggestions for `query`. A failure is no suggestions: typing never waits on, or complains about, the network. */
export async function fetchSuggestions(query: string, signal?: AbortSignal): Promise<string[]> {
  try {
    return parseSuggestions(await getJson(SUGGEST_URL + encodeURIComponent(query), signal));
  } catch {
    return [];
  }
}

/** The tabs whose title or address holds what was typed, pinned ones first, at most three. */
export function tabMatches(text: string, tabs: readonly NasWebTab[], except: string): Suggestion[] {
  const needle = text.trim().toLowerCase();
  if (needle.length < 2) {
    return [];
  }
  return tabs
    .filter((tab) => tab.id !== except && tab.where !== "unsupported" && (tab.title.toLowerCase().includes(needle) || tab.url.toLowerCase().includes(needle)))
    .sort((a, b) => Number(b.pinned) - Number(a.pinned))
    .slice(0, 3)
    .map((tab): Suggestion => ({ kind: "tab", tab: tab.id, title: tab.title === "" ? pinWords(tab.url) : tab.title, detail: pinWords(tab.url) }));
}

/** Open tabs first, then the engine's suggestions, with the typed text itself left out (Enter already searches it). */
export function suggestionList(text: string, tabs: readonly NasWebTab[], except: string, remote: readonly string[]): Suggestion[] {
  const typed = text.trim().toLowerCase();
  return [...tabMatches(text, tabs, except), ...remote.filter((entry) => entry.toLowerCase() !== typed).slice(0, 6).map((entry): Suggestion => ({ kind: "search", text: entry }))];
}

/** The address a search suggestion goes to on `engine`. */
export function searchUrl(text: string, engine: SearchEngine): string {
  return SEARCH_ENGINES[engine].url + encodeURIComponent(text);
}
