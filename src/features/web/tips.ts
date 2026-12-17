import { STATUS_WORD } from "../../shared/components/Task/TaskStatus";
import type { NasWebTab, NasWebTree, NasWebWorkspace } from "../../types/nas";
import { favoritesOf, isAgentWorkspace, leftWords, tabName, tabsOf, tierOf } from "./tree";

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

/**
 * What a tab's tooltip says: its name and address, the workspace it belongs to when that is not the one on show, the task working in it, how long it keeps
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
  const task = tab.attached[0];
  if (task !== undefined) {
    lines.push(`A task is ${STATUS_WORD[task.status]} here`);
  }
  const agentTab = context.workspace !== null && isAgentWorkspace(context.workspace);
  if (!agentTab && tierOf(tab) === "temporary" && tab.expires_at !== undefined) {
    const left = Date.parse(tab.expires_at) - context.now;
    lines.push(left > 0 ? `Closes in ${leftWords(left)} unless you pin it` : "Closing now");
  }
  if (tab.state === "frozen") lines.push("Frozen to save memory; opening it wakes it");
  if (tab.state === "crashed") lines.push("Its page crashed");
  return lines;
}

/** What a workspace's tooltip says: its name, how many tabs it holds and how many are pinned; for an agent's workspace, whose it is and that it is the agent's to run. */
export function workspaceTip(tree: NasWebTree, workspace: NasWebWorkspace): TipLines {
  const tabs = tree.tabs.filter((tab) => tab.workspace_id === workspace.id).length;
  const lines = [workspace.name, tabs === 0 ? "No tabs" : `${tabs} ${tabs === 1 ? "tab" : "tabs"}`];
  if (workspace.owner !== undefined) {
    lines.push("Run by an agent; take over a tab to use it");
    return lines;
  }
  const kept = tabsOf(tree, workspace.id).pinned.length;
  if (kept > 0) {
    lines.push(`${kept} pinned`);
  }
  return lines;
}

/** The favorites a delete of these workspaces takes with it, in the Favorites row's order. */
export function favoritesLost(tree: NasWebTree, workspaces: readonly string[]): NasWebTab[] {
  return favoritesOf(tree).filter((tab) => workspaces.includes(tab.workspace_id));
}
