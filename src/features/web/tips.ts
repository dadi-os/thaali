import type { NasWebTab, NasWebTree, NasWebWorkspace } from "../../types/nas";
import { isAway, pinWords } from "./pin";
import { leftWords, tabName, tabsOf, tierOf } from "./tree";

/** The lines a tooltip shows: the first is the name, the rest are details in the order they matter. */
export type TipLines = string[];

/** `https://host/path?x` without the scheme, `www.` and a bare root slash: what a person reads as the address. */
export function shortAddress(url: string): string {
  try {
    const parsed = new URL(url);
    const rest = `${parsed.pathname === "/" ? "" : parsed.pathname}${parsed.search}`;
    return `${parsed.host.replace(/^www\./, "")}${rest}`;
  } catch {
    return url;
  }
}

/** How long ago a moment was, for a tooltip: "just now", "12 min ago", "1 h 5 min ago". */
export function agoWords(msAgo: number): string {
  return msAgo < 45_000 ? "just now" : `${leftWords(msAgo)} ago`;
}

/**
 * What an agent tab's tooltip says, all of it off the page and out of the row: the page and its address, whose tab it is, what the helper in it is doing (its instruction) or that none is,
 * how long ago it was last used, and when it will close by itself (an hour after last use; never while a helper works in it).
 */
export function agentTabTip(tab: NasWebTab, context: { now: number; owner: string }): TipLines {
  const lines = [tabName(tab)];
  if (tab.url !== "" && tab.url !== "about:blank") {
    lines.push(shortAddress(tab.url));
  }
  lines.push(`${context.owner}’s tab`);
  lines.push(tab.driving === undefined ? "No helper is working in it" : `Helper working: ${tab.driving.instruction}`);
  lines.push(`Last used ${agoWords(Math.max(0, context.now - Date.parse(tab.last_used_at)))}`);
  if (tab.driving === undefined && tab.expires_at !== undefined) {
    const left = Date.parse(tab.expires_at) - context.now;
    lines.push(left > 0 ? `Closes in ${leftWords(left)} unless used` : "Closing now");
  }
  return lines;
}

/** The facts a tab holds about its own use, only those it has: when it was last used and, for a page on this device, when it was last opened, whether it is making sound and how long its history is. */
export function usageLines(tab: NasWebTab, now: number): TipLines {
  const lines: TipLines = [];
  if (isAway(tab)) {
    lines.push(`Pinned to ${pinWords(tab.pinned_url!)}`);
  }
  const used = Date.parse(tab.last_used_at);
  if (!Number.isNaN(used)) {
    lines.push(`Last used ${agoWords(Math.max(0, now - used))}`);
  }
  if (tab.where === "local") {
    const opened = tab.last_opened_at === undefined ? Number.NaN : Date.parse(tab.last_opened_at);
    if (!Number.isNaN(opened)) {
      lines.push(`Opened ${agoWords(Math.max(0, now - opened))}`);
    }
    if (tab.audio !== undefined) {
      lines.push(tab.audio === "playing" ? "Playing sound" : "Muted");
    }
    if (tab.history_len !== undefined && tab.history_len > 1) {
      lines.push(`${tab.history_len} pages in its history`);
    }
  }
  return lines;
}

/**
 * What one of Ankur's tabs' tooltip says: its name and address, the workspace it belongs to when that is not the one on show, how long it keeps
 * when it is temporary (a plain sentence, never a count), and why it is not live. Everything a row leaves out lives here.
 */
export function tabTip(tab: NasWebTab, context: { now: number; workspace: NasWebWorkspace | null; shownWorkspace: string | null }): TipLines {
  const lines = [tabName(tab)];
  if (tab.url !== "" && tab.url !== "about:blank") {
    lines.push(shortAddress(tab.url));
  }
  if (context.workspace !== null && context.workspace.id !== context.shownWorkspace) {
    lines.push(`In ${context.workspace.name}`);
  }
  if (tierOf(tab) === "temporary" && tab.expires_at !== undefined) {
    const left = Date.parse(tab.expires_at) - context.now;
    lines.push(left > 0 ? `Closes in ${leftWords(left)} unless you pin it` : "Closing now");
  }
  lines.push(...usageLines(tab, context.now));
  if (tab.state === "frozen") lines.push("Frozen to save memory; opening it wakes it");
  if (tab.state === "crashed") lines.push("Its page crashed");
  return lines;
}

/** What a workspace's tooltip says: its name, how many tabs it holds and how many are pinned. */
export function workspaceTip(tree: NasWebTree, workspace: NasWebWorkspace): TipLines {
  const tabs = tree.tabs.filter((tab) => tab.workspace_id === workspace.id).length;
  const lines = [workspace.name, tabs === 0 ? "No tabs" : `${tabs} ${tabs === 1 ? "tab" : "tabs"}`];
  const kept = tabsOf(tree, workspace.id).pinned.length;
  if (kept > 0) {
    lines.push(`${kept} pinned`);
  }
  return lines;
}
