import { classifyAddress } from "../../../features/web/address";
import { targetOf } from "../../../features/web/file/target";
import { kindOf } from "../../../features/web/kinds";
import { tabHost, tabTitle } from "../../../features/web/tree";
import { BOX_HOME, baseName, fileMarkdownLink, parentPath } from "../../lib/content/fileLink";
import { agentMarkdown, markdownLink, tabMarkdown } from "../../lib/content/linkMarkdown";
import { matchName } from "../../lib/ux/fuzzy";
import type { AgentRecord } from "../../../types/hath";
import type { NasFindEntry, NasWebTab } from "../../../types/nas";
import type { IconName } from "../../ui/Icon";

/** What a row's mark draws: a tab's own mark, a file's glyph, a folder, an agent, a website, or a command's icon. */
export type LinkMark = { kind: "tab"; tab: NasWebTab } | { kind: "path"; path: string; folder: boolean } | { kind: "agent" } | { kind: "web" } | { kind: "command"; icon: IconName };

/** What choosing a candidate opens: the agent's thread, the tab, the path, or the address. */
export type LinkOpen = { kind: "agent"; id: string } | { kind: "tab"; id: string } | { kind: "path"; path: string; folder: boolean } | { kind: "website"; url: string };

/** One thing the `@` menu and the bar offer. */
export type LinkCandidate = {
  key: string;
  /** The name that becomes the link's text. */
  label: string;
  /** Where it lives or what it is, quieter than the label. */
  detail: string;
  /** The detail is a path, which is cut from its front. */
  detailIsPath?: boolean;
  /** Indices of `label` the typed text matched. */
  at: number[];
  /** The Markdown link inserted: `[label](target)`. */
  markdown: string;
  mark: LinkMark;
  open: LinkOpen;
};

/** Rows of one sort under a heading. */
export type Group<T> = {
  name: string;
  items: T[];
  /** How good its best row is, lowest first (see `matchName`). */
  rank: number;
  /** More rows arrive as he scrolls, so what the head leaves out is listed after every other group's. */
  endless?: boolean;
};

/** What the menu can link to, as the views hold it; `entries` are the box's answer to the text. */
export type LinkSources = { agents: readonly AgentRecord[]; tabs: readonly NasWebTab[]; entries: readonly NasFindEntry[] };

/** How many rows the menu shares among the kinds that matched before the rest follow: what its height shows at once. */
const MENU_ROOM = 6;

/** A box path as he writes it: `~/Documents`. */
export const homePath = (path: string) => (path === BOX_HOME ? "~" : path.startsWith(`${BOX_HOME}/`) ? `~/${path.slice(BOX_HOME.length + 1)}` : path);

/**
 * The rows of several groups as one list, the group with the best row first. The first `room` rows are shared out among the groups, best rows first, so none crowds another out of sight; everything they leave
 * out follows under "More …", the endless group last. A group alone is simply listed.
 */
export function layOut<T>(groups: ReadonlyArray<Group<T>>, room: number): Array<T & { group: string }> {
  const held = groups.filter((group) => group.items.length > 0).sort((a, b) => a.rank - b.rank);
  const shown = held.map(() => 0);
  for (let left = held.length === 1 ? Infinity : room; left > 0 && held.some(({ items }, index) => shown[index]! < items.length); ) {
    held.forEach(({ items }, index) => {
      if (left > 0 && shown[index]! < items.length) {
        shown[index]! += 1;
        left -= 1;
      }
    });
  }
  const rows = (items: T[], name: string) => items.map((item) => ({ ...item, group: name }));
  const rest = held.map((group, index) => ({ group, items: group.items.slice(shown[index]) })).sort((a, b) => Number(a.group.endless ?? false) - Number(b.group.endless ?? false));
  return [...held.flatMap((group, index) => rows(group.items.slice(0, shown[index]), group.name)), ...rest.flatMap(({ group, items }) => rows(items, `More ${group.name.toLowerCase()}`))];
}

/** The candidates `typed` matches, best first and otherwise in the order given; all of them when nothing is typed. */
function matching(name: string, typed: string, candidates: LinkCandidate[]): Group<LinkCandidate> {
  if (typed.trim() === "") {
    return { name, items: candidates, rank: 0 };
  }
  const found = candidates.flatMap((candidate) => {
    const match = matchName(typed, candidate.label, candidate.mark.kind === "agent" ? "" : candidate.detail);
    return match === null ? [] : [{ rank: match.rank, candidate: { ...candidate, at: match.at } }];
  });
  found.sort((a, b) => a.rank - b.rank);
  return { name, items: found.map((entry) => entry.candidate), rank: found[0]?.rank ?? 0 };
}

/** Every active agent `typed` names; a retired one is never offered. */
export function agentGroup(typed: string, agents: readonly AgentRecord[]): Group<LinkCandidate> {
  return matching("Agents", typed, agents.filter((agent) => agent.active).map((agent) => ({ key: `agent:${agent.id}`, label: agent.name, detail: agent.description ?? "", at: [], markdown: agentMarkdown(agent.id, agent.name), mark: { kind: "agent" }, open: { kind: "agent", id: agent.id } })));
}

function tabCandidate(tab: NasWebTab): LinkCandidate {
  const label = tabTitle(tab);
  const kind = kindOf(tab);
  const where = kind === "web" ? tabHost(tab.pinned && tab.pinned_url ? { ...tab, url: tab.pinned_url } : tab) : homePath(kind === "terminal" ? (tab.terminal?.cwd ?? "") : parentPath(targetOf(tab).path));
  return { key: `tab:${tab.id}`, label, detail: where, detailIsPath: kind !== "web", at: [], markdown: tabMarkdown(tab.id, label), mark: { kind: "tab", tab }, open: { kind: "tab", id: tab.id } };
}

/** The open tabs `typed` names, by title or by host or path, last used first: every kind that can be opened, never a new tab, a blank page, a helper's session or a kind this app does not know. */
export function tabGroup(typed: string, tabs: readonly NasWebTab[], name = "Tabs"): Group<LinkCandidate> {
  const open = tabs.filter((tab) => kindOf(tab) !== null && !(tab.kind === "web" && (tab.url === "" || tab.url === "about:blank"))).sort((a, b) => b.last_used_at.localeCompare(a.last_used_at));
  return matching(name, typed, open.map(tabCandidate));
}

/** The box's answer to `typed` in the box's order, without the paths in `open` (an open tab stands for its file). */
export function fileGroup(typed: string, entries: readonly NasFindEntry[], open: ReadonlySet<string> = new Set(), name = "Files"): Group<LinkCandidate> {
  const items = entries
    .filter((entry) => !open.has(entry.path))
    .map((entry): LinkCandidate => {
      const base = baseName(entry.path);
      const detail = homePath(parentPath(entry.path));
      return { key: `path:${entry.path}`, label: `${base}${entry.is_dir ? "/" : ""}`, detail, detailIsPath: true, at: matchName(typed, base, detail)?.at ?? [], markdown: fileMarkdownLink(entry.path, entry.is_dir), mark: { kind: "path", path: entry.path, folder: entry.is_dir }, open: { kind: "path", path: entry.path, folder: entry.is_dir } };
    });
  const best = items[0];
  return { name, items, rank: typed.trim() === "" || best === undefined ? 0 : (matchName(typed, best.label, best.detail)?.rank ?? 4), endless: true };
}

/** The rank of typed text as a web address: written out it is one before anything else; a bare host gives way only to something of exactly that name (`notes.md` is a file when there is one). */
export function addressRank(typed: string): number {
  return /^[a-z][a-z0-9+.-]*:\S/i.test(typed.trim()) ? -1 : 0.5;
}

/** The website a typed or pasted web address names, if it is one. */
function websiteGroup(typed: string): Group<LinkCandidate> {
  const destination = classifyAddress(typed);
  if (destination === null || destination.kind !== "url" || !/^https?:\/\/[^\s]+$/i.test(destination.url)) {
    return { name: "Web", items: [], rank: 0 };
  }
  const address = destination.url.replace(/\(/g, "%28").replace(/\)/g, "%29");
  const label = new URL(destination.url).host.replace(/^www\./, "");
  return { name: "Web", rank: addressRank(typed), items: [{ key: `website:${destination.url}`, label, detail: destination.url.replace(/^https?:\/\//, ""), at: [], markdown: markdownLink(label, address), mark: { kind: "web" }, open: { kind: "website", url: destination.url } }] };
}

/**
 * What the `@` menu lists for `query`, in groups. Before anything is typed: every active agent, every tab that can be linked and your files, newest first. Then every match among them, the group with the best one
 * first, and the website when the text is a web address. Files go on for as long as the box has more. Set to a kind (`@:file res`) it lists only that kind: files and folders, open pages and a typed address,
 * or open terminals.
 */
export function linkCandidates(query: string, { agents, tabs, entries }: LinkSources, only: "web" | "file" | "shell" | null = null): Array<LinkCandidate & { group: string }> {
  const blank = query.trim() === "";
  if (only === "file") {
    return layOut([fileGroup(query, entries)], Infinity);
  }
  if (only !== null) {
    const kind = only === "shell" ? "terminal" : "web";
    const open = tabGroup(query, tabs.filter((tab) => tab.kind === kind));
    return layOut(only === "web" && !blank ? [websiteGroup(query), open] : [open], Infinity);
  }
  const groups = [agentGroup(query, agents), tabGroup(query, tabs), fileGroup(query, entries)];
  return blank ? layOut(groups, Infinity) : layOut([websiteGroup(query), ...groups], MENU_ROOM);
}
