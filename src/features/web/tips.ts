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

/** How long an unpinned tab of Ankur's keeps after its last use, and an agent's tab: the lengths the draining bars measure. */
export const TEMPORARY_KEEP_MS = 36 * 3_600_000;
export const AGENT_KEEP_MS = 3_600_000;

/** What a tab has per-page from the engine: its memory against the budget one warm tab is held to, and its processor share when the engine reports it. */
export type TabUsage = { memoryMb: number; budgetMb: number; cpu?: number };

/** A tab's countdown: `share` is how much of its keep is left (1 just used, 0 closing now). */
export type Expiry = { kind: "temporary" | "agent"; share: number; left: number };

/** A tab's countdown, or null when it never closes by itself (pinned) or a helper is working in it. */
export function expiryOf(tab: NasWebTab, now: number): Expiry | null {
  if (tab.pinned || tab.expires_at === undefined || tab.driving !== undefined) {
    return null;
  }
  const kind = tab.created_by.startsWith("agent:") ? "agent" : "temporary";
  const left = Math.max(0, Date.parse(tab.expires_at) - now);
  return { kind, left, share: Math.min(1, left / (kind === "agent" ? AGENT_KEEP_MS : TEMPORARY_KEEP_MS)) };
}

/** A measure as a 0..1 fill: `value` against `budget`, clamped. */
export function fillOf(value: number, budget: number): number {
  return budget > 0 ? Math.min(1, Math.max(0, value / budget)) : 0;
}

/** What a tab's card shows, only what carries information: everything absent is left off the card. */
export type TabCardModel = {
  title: string;
  host: string;
  state: "loaded" | "unloaded" | "crashed";
  tier: "pinned" | "temporary" | "agent";
  /** The workspace's name, when the tab is not in the one on show. */
  workspace?: string;
  /** A pinned tab that is away from its bookmark: the bookmark, as words. */
  pinnedTo?: string;
  expiry: Expiry | null;
  lastOpened?: string;
  lastUsed?: string;
  sound?: "playing" | "muted";
  /** What the helper working in an agent's tab was told, and whose tab it is. */
  helper?: string;
  owner?: string;
  usage?: TabUsage;
};

/** The card of one tab for a tooltip: {@link TabCardModel}. */
export function tabCard(tab: NasWebTab, context: { now: number; workspace: NasWebWorkspace | null; shownWorkspace: string | null; usage?: TabUsage }): TabCardModel {
  const used = Date.parse(tab.last_used_at);
  const opened = tab.last_opened_at === undefined ? Number.NaN : Date.parse(tab.last_opened_at);
  const agent = tab.created_by.startsWith("agent:");
  return {
    title: tabName(tab),
    host: tab.url === "" || tab.url === "about:blank" ? "" : shortAddress(tab.url),
    state: tab.state === "crashed" ? "crashed" : tab.state === "frozen" ? "unloaded" : "loaded",
    tier: agent ? "agent" : tierOf(tab),
    ...(context.workspace !== null && context.workspace.id !== context.shownWorkspace ? { workspace: context.workspace.name } : {}),
    ...(isAway(tab) ? { pinnedTo: pinWords(tab.pinned_url!) } : {}),
    expiry: expiryOf(tab, context.now),
    ...(Number.isNaN(used) ? {} : { lastUsed: agoWords(Math.max(0, context.now - used)) }),
    ...(tab.where === "local" && !Number.isNaN(opened) ? { lastOpened: agoWords(Math.max(0, context.now - opened)) } : {}),
    ...(tab.where === "local" && tab.audio !== undefined ? { sound: tab.audio } : {}),
    ...(agent ? { owner: context.workspace?.name ?? "An agent", helper: tab.driving?.instruction } : {}),
    ...(context.usage === undefined ? {} : { usage: context.usage }),
  };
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
