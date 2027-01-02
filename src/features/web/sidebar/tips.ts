import type { NasWebTab, NasWebTree, NasWebWorkspace } from "../../../types/nas";
import { places } from "../file/places";
import { homeOf, isAway, pinWords, type Here } from "../pin";
import { leftWords, tabName } from "../tree";
import { HELPER_WORD, helperOf } from "../terminal/helper";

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

/** How long an unpinned tab of Ankur's keeps after its last use, and an agent's tab. */
export const TEMPORARY_KEEP_MS = 36 * 3_600_000;
export const AGENT_KEEP_MS = 3_600_000;

/** A tab's countdown: how long it has left before it closes by itself. */
export type Expiry = { kind: "temporary" | "agent"; left: number };

/** A tab's countdown, or null when it never closes by itself (pinned) or a helper is working in it. */
export function expiryOf(tab: NasWebTab, now: number): Expiry | null {
  if (tab.pinned || tab.expires_at === undefined || tab.driving !== undefined) {
    return null;
  }
  return { kind: tab.created_by.startsWith("agent:") ? "agent" : "temporary", left: Math.max(0, Date.parse(tab.expires_at) - now) };
}

/** The line under a tab's name in its card: a page's address, a file's path, or what else the tab is. */
function tabSubject(tab: NasWebTab): string {
  switch (tab.kind) {
    case "web":
      return tab.url === "" || tab.url === "about:blank" ? "" : shortAddress(tab.url);
    case "file":
      return (tab.path ?? "").replace(/^file:\/\//, "");
    case "terminal":
      return "Terminal";
    case "session":
      return tab.task_kind === undefined ? "Helper session" : `${tab.task_kind} helper session`;
    case "composed":
      return "Composed tab";
    case "unsupported":
      return "From a newer version of Dadi";
  }
}

/** One line of a tab's card: what it is about (`label`) and its answer. */
export type CardLine = { label: string; value: string };

/**
 * What a tab's card shows. Every tab has the same header (mark, title, host) and then these lines, in this order, each only when it is meaningful:
 *
 * | line        | shown when                                    | label       | value                                         |
 * |-------------|-----------------------------------------------|-------------|-----------------------------------------------|
 * | page        | a page with a title                           | Page        | the page's title                              |
 * | state       | always                                        | State       | Loaded / Unloaded / Waking up / Crashed      |
 * | keeping     | pinned                                        | Pinned      | Stays open                                    |
 * |             | a helper is working in it                     | Helper      | Working                                       |
 * |             | it has a countdown (temporary: 36 h after its | Deletes     | "in 18 h" / "in 1 h 30 min" / "now"           |
 * |             | last use, agent's: 1 h after)                 |             |                                               |
 * | home        | pinned and away from its bookmark             | Home        | the bookmark, as words                        |
 * | last        | the engine opened it on this machine          | Last opened | "5 min ago"                                   |
 * |             | otherwise, when the box knows its last use    | Last used   | "5 min ago"                                   |
 *
 * Memory and processor are not here: the engine reports nothing per page. Sound, owner and workspace are on the row and in the sidebar already.
 */
export type TabCardModel = { title: string; host: string; lines: CardLine[] };

/** The card of one tab for a tooltip: {@link TabCardModel}. */
export function tabCard(tab: NasWebTab, context: { now: number; here?: Here; /** A composed tab's panes, in reading order, and which of them are away from their pins. */ panes?: readonly NasWebTab[]; away?: ReadonlySet<string>; /** Its arrangement differs from the pinned one. */ moved?: boolean }): TabCardModel {
  const lines: CardLine[] = [];
  if (tab.kind === "composed") {
    // One line a pane, in reading order: what it is and, for a pinned one that has drifted, that it is away.
    (context.panes ?? []).forEach((pane, index) => lines.push({ label: `${index + 1}`, value: `${tabName(pane)}${context.away?.has(pane.id) === true ? " · away" : ""}` }));
    if (context.moved === true) {
      lines.push({ label: "Layout", value: "Away from the pinned one" });
    }
  } else if (tab.kind === "web") {
    if (tab.title.trim() !== "" && tab.title.trim() !== tabName(tab)) {
      lines.push({ label: "Page", value: tab.title.trim() });
    }
    lines.push({ label: "State", value: tab.state === "crashed" ? "Crashed" : tab.state === "live" ? "Loaded" : tab.state === "waking" ? "Waking up" : "Unloaded" });
  } else if (tab.kind === "terminal") {
    lines.push({ label: "State", value: tab.state === "gone" ? "Unloaded" : "Loaded" });
    if (tab.state !== "gone" && tab.terminal?.busy === true) {
      lines.push({ label: "Running", value: tab.terminal.command ?? "A command" });
    }
    const helper = helperOf(tab);
    if (helper !== null) {
      lines.push({ label: "Helper", value: HELPER_WORD[helper] });
    }
  } else if (tab.state === "live" || tab.state === "crashed") {
    lines.push({ label: "State", value: tab.state === "crashed" ? "Crashed" : tab.kind === "file" && places.isHidden(tab.id) ? "Unloaded" : "Loaded" });
  }
  const expiry = expiryOf(tab, context.now);
  if (tab.pinned) {
    lines.push({ label: "Pinned", value: "Stays open" });
  } else if (tab.driving !== undefined) {
    lines.push({ label: "Helper", value: "Working" });
  } else if (expiry !== null) {
    lines.push({ label: "Deletes", value: expiry.left === 0 ? "now" : `in ${leftWords(expiry.left)}` });
  }
  if (isAway(tab, context.here)) {
    lines.push({ label: "Home", value: tab.kind === "web" ? pinWords(tab.pinned_url!) : homeOf(tab).replace(/^file:\/\//, "") });
  }
  const opened = tab.last_opened_at === undefined ? Number.NaN : Date.parse(tab.last_opened_at);
  const used = Date.parse(tab.last_used_at);
  if (tab.where === "local" && !Number.isNaN(opened)) {
    lines.push({ label: "Last opened", value: agoWords(Math.max(0, context.now - opened)) });
  } else if (!Number.isNaN(used)) {
    lines.push({ label: "Last used", value: agoWords(Math.max(0, context.now - used)) });
  }
  return { title: tabName(tab, context.here), host: tabSubject(tab), lines };
}

/** What a workspace's tooltip says: its name, how many tabs it holds and how many are pinned. */
export function workspaceTip(tree: NasWebTree, workspace: NasWebWorkspace): TipLines {
  const tabs = tree.tabs.filter((tab) => tab.workspace_id === workspace.id).length;
  const lines = [workspace.name, tabs === 0 ? "No tabs" : `${tabs} ${tabs === 1 ? "tab" : "tabs"}`];
  const kept = tree.tabs.filter((tab) => tab.workspace_id === workspace.id && tab.pinned).length;
  if (kept > 0) {
    lines.push(`${kept} pinned`);
  }
  return lines;
}
