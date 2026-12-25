import { classifyAddress } from "../../../features/web/address";
import { markOf } from "../../../features/web/newtab/rows";
import { tabHost, tabName } from "../../../features/web/tree";
import { BOX_HOME, baseName, fileMarkdownLink, parentPath } from "../../lib/content/fileLink";
import { agentMarkdown, markdownLink, tabMarkdown } from "../../lib/content/linkMarkdown";
import { closeMatch } from "../../lib/ux/fuzzy";
import type { AgentRecord } from "../../../types/hath";
import type { NasWebTab } from "../../../types/nas";
import type { IconName } from "../../ui/Icon";

/** What a candidate links to, which is also the type mark it carries. */
export type LinkKind = "agent" | "tab" | "file" | "folder" | "website";

/** What a row's mark draws: a tab's own mark, a file's glyph, a folder, an agent, a website, or a command's icon. */
export type LinkMark = { kind: "tab"; tab: NasWebTab } | { kind: "path"; path: string; folder: boolean } | { kind: "agent" } | { kind: "web" } | { kind: "command"; icon: IconName };

/** What choosing a candidate opens: the agent's thread, the tab, the path, or the address. */
export type LinkOpen = { kind: "agent"; id: string } | { kind: "tab"; id: string } | { kind: "path"; path: string; folder: boolean } | { kind: "website"; url: string };

/** One thing the `@` menu and the new tab page offer. */
export type LinkCandidate = {
  key: string;
  kind: LinkKind;
  /** The name that becomes the link's text. */
  label: string;
  /** Where it lives or what it is, quieter than the label. */
  detail: string;
  /** Indices of `label` the typed text matched. */
  at: number[];
  /** The Markdown link inserted: `[label](target)`. */
  markdown: string;
  mark: LinkMark;
  open: LinkOpen;
};

/** What the menu can link to, as the views hold it. */
export type LinkSources = {
  agents: readonly AgentRecord[];
  tabs: readonly NasWebTab[];
  entries: ReadonlyArray<{ path: string; is_dir: boolean }>;
};

const EMPTY_AGENTS = 4;
const EMPTY_TABS = 4;
const EMPTY_FILES = 4;
/** How many matches the `@` menu shows. */
export const SHOWN = 9;

/** The website row for a typed or pasted web address; null when the text is not one. */
function websiteFor(query: string): LinkCandidate | null {
  const destination = classifyAddress(query);
  if (destination === null || destination.kind !== "url" || !/^https?:\/\/[^\s]+$/i.test(destination.url)) {
    return null;
  }
  const address = destination.url.replace(/\(/g, "%28").replace(/\)/g, "%29");
  const label = new URL(destination.url).host.replace(/^www\./, "");
  return { key: `website:${destination.url}`, kind: "website", label, detail: destination.url.replace(/^https?:\/\//, ""), at: [], markdown: markdownLink(label, address), mark: { kind: "web" }, open: { kind: "website", url: destination.url } };
}

function tabCandidate(tab: NasWebTab): LinkCandidate {
  const label = tabName(tab);
  const kind = markOf(tab);
  const detail = kind === "web" ? tabHost(tab) : kind === "terminal" ? "Terminal" : (tab.path ?? "").replace(/^file:\/\//, "").replace(`${BOX_HOME}/`, "");
  return { key: `tab:${tab.id}`, kind: "tab", label, detail, at: [], markdown: tabMarkdown(tab.id, label), mark: { kind: "tab", tab }, open: { kind: "tab", id: tab.id } };
}

function agentCandidate(agent: AgentRecord): LinkCandidate {
  return { key: `agent:${agent.id}`, kind: "agent", label: agent.name, detail: agent.description ?? "", at: [], markdown: agentMarkdown(agent.id, agent.name), mark: { kind: "agent" }, open: { kind: "agent", id: agent.id } };
}

function pathCandidate(entry: { path: string; is_dir: boolean }): LinkCandidate {
  const parent = parentPath(entry.path);
  return { key: `path:${entry.path}`, kind: entry.is_dir ? "folder" : "file", label: `${baseName(entry.path)}${entry.is_dir ? "/" : ""}`, detail: parent === BOX_HOME ? "" : parent.slice(BOX_HOME.length + 1), at: [], markdown: fileMarkdownLink(entry.path, entry.is_dir), mark: { kind: "path", path: entry.path, folder: entry.is_dir }, open: { kind: "path", path: entry.path, folder: entry.is_dir } };
}

/** The tabs that can be linked: every kind this app opens, never a blank page, a helper's session or a kind it does not know. Newest used first. */
function linkableTabs(tabs: readonly NasWebTab[]): NasWebTab[] {
  return tabs
    .filter((tab) => markOf(tab) !== null && !(tab.kind === "web" && (tab.url === "" || tab.url === "about:blank")))
    .sort((a, b) => b.last_used_at.localeCompare(a.last_used_at));
}

/**
 * What the `@` menu lists for `query`. Before anything is typed, a few active agents, open tabs and the box's newest files; then the best matches across all of them (agents and tabs by name and
 * host, files by path), at most `shown` (nine in the menu), and a website row first when the text is a web address. Agents that are retired are never offered, nor are tabs that cannot be opened.
 */
export function linkCandidates(query: string, { agents, tabs, entries }: LinkSources, shown = SHOWN): LinkCandidate[] {
  const typed = query.trim();
  const active = agents.filter((agent) => agent.active);
  const open = linkableTabs(tabs);
  if (typed === "") {
    return [...active.slice(0, EMPTY_AGENTS).map(agentCandidate), ...open.slice(0, EMPTY_TABS).map(tabCandidate), ...entries.slice(0, EMPTY_FILES).map(pathCandidate)];
  }
  const scored: Array<{ candidate: LinkCandidate; score: number }> = [];
  for (const agent of active) {
    const found = closeMatch(typed, agent.name);
    if (found !== null) {
      scored.push({ candidate: { ...agentCandidate(agent), at: found.at }, score: found.score + 3 });
    }
  }
  for (const tab of open) {
    const candidate = tabCandidate(tab);
    const named = closeMatch(typed, candidate.label);
    const found = named ?? closeMatch(typed, tabHost(tab));
    if (found !== null) {
      scored.push({ candidate: { ...candidate, at: named === null ? [] : named.at }, score: found.score + 2 });
    }
  }
  for (const entry of entries) {
    const relative = entry.path.slice(BOX_HOME.length + 1);
    const found = closeMatch(typed, relative);
    if (found !== null) {
      const name = baseName(entry.path);
      const offset = relative.length - name.length;
      scored.push({ candidate: { ...pathCandidate(entry), at: found.at.filter((at) => at >= offset).map((at) => at - offset) }, score: found.score });
    }
  }
  const website = websiteFor(typed);
  return [...(website === null ? [] : [website]), ...scored.sort((a, b) => b.score - a.score).slice(0, shown).map((entry) => entry.candidate)];
}
