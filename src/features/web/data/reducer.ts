import { tabOf } from "../../../shared/api/decode";
import type { NasWebChanged, NasWebFolder, NasWebTab, NasWebTabPatch, NasWebTree, NasWebWorkspace } from "../../../types/nas";

/** The fields of a `tab_state` event that are not tab fields. */
const ENVELOPE = ["type", "tab", "rev"];

/** Fields whose absence from a `tab_state` event is itself the news: no `driving` means no helper is working, and no `view_state` that a file tab's was cleared (it went home to its text). */
const CLEARED_WHEN_ABSENT = ["driving", "view_state"] as const;

/** Whether two field values are the same, objects and lists by content. */
function sameValue(a: unknown, b: unknown): boolean {
  return Object.is(a, b) || (typeof a === "object" && typeof b === "object" && a !== null && b !== null && JSON.stringify(a) === JSON.stringify(b));
}

/** What a Nas event does to the tree held in the cache. */
export type WebEventResult = {
  /** The tree after the event: the same object when nothing changed. */
  tree: NasWebTree;
  /** The held tree cannot be trusted to follow the event, so it must be read again. */
  refetch: boolean;
};

/** One part of a commit's patch events (`GET /events?v=4`): the entities it upserts or removes, numbered `part` of `parts` under the commit's `rev`. */
export type NasWebPatch = { type: "tab_upsert" | "folder_upsert" | "workspace_upsert" | "tab_remove" | "folder_remove" | "workspace_remove"; rev: number; part: number; parts: number; tab?: unknown; folder?: NasWebFolder; workspace?: NasWebWorkspace; id?: string };

const PATCH_TYPES = ["tab_upsert", "folder_upsert", "workspace_upsert", "tab_remove", "folder_remove", "workspace_remove"];

/** Where a commit's patch events have got to: the next part expected and when the commit's revision is reached. Null between commits. */
export type CommitProgress = { rev: number; next: number; parts: number } | null;

/** Whether `event` is one of the browsing events the tree reduces. */
export function isWebEvent(event: unknown): event is NasWebChanged | NasWebTabPatch | NasWebPatch {
  const type = typeof event === "object" && event !== null ? (event as { type?: unknown }).type : undefined;
  return type === "web_changed" || type === "tab_state" || (typeof type === "string" && PATCH_TYPES.includes(type));
}

const byOrder = <T extends { order: number }>(a: T, b: T) => a.order - b.order;

/**
 * Apply one patch event. A patch is taken only as part 1 of the commit after the held revision or as the next part of the commit being applied; the tree's revision becomes the commit's after its last part.
 * Anything else means a patch was dropped, so the tree is read again. {@link CommitProgress} carries what the commit still owes.
 */
export function applyPatchEvent(tree: NasWebTree, event: NasWebPatch, progress: CommitProgress): { tree: NasWebTree; progress: CommitProgress; refetch: boolean } {
  const starts = progress === null && event.part === 1 && event.rev === tree.rev + 1;
  const continues = progress !== null && event.rev === progress.rev && event.part === progress.next;
  if (!starts && !continues) {
    return { tree, progress: null, refetch: true };
  }
  let next = tree;
  switch (event.type) {
    case "tab_upsert": {
      const tab = tabOf(event.tab);
      if (tab === null) {
        return { tree, progress: null, refetch: true };
      }
      next = { ...tree, tabs: tree.tabs.some((held) => held.id === tab.id) ? tree.tabs.map((held) => (held.id === tab.id ? tab : held)) : [...tree.tabs, tab] };
      break;
    }
    case "tab_remove":
      next = { ...tree, tabs: tree.tabs.filter((held) => held.id !== event.id) };
      break;
    case "folder_upsert": {
      const folder = event.folder!;
      next = { ...tree, folders: (tree.folders.some((held) => held.id === folder.id) ? tree.folders.map((held) => (held.id === folder.id ? folder : held)) : [...tree.folders, folder]).sort(byOrder) };
      break;
    }
    case "folder_remove":
      next = { ...tree, folders: tree.folders.filter((held) => held.id !== event.id) };
      break;
    case "workspace_upsert": {
      const workspace = event.workspace!;
      next = { ...tree, workspaces: tree.workspaces.some((held) => held.id === workspace.id) ? tree.workspaces.map((held) => (held.id === workspace.id ? workspace : held)) : [...tree.workspaces, workspace] };
      break;
    }
    case "workspace_remove":
      next = { ...tree, workspaces: tree.workspaces.filter((held) => held.id !== event.id) };
      break;
  }
  const last = event.part >= event.parts;
  return { tree: last ? { ...next, rev: event.rev } : next, progress: last ? null : { rev: event.rev, next: event.part + 1, parts: event.parts }, refetch: false };
}

/**
 * Apply one Nas browsing event to the held tree. `web_changed` reads the tree again only when its `rev` is ahead of the one held. `tab_state`
 * patches one tab in place (it carries the current `rev` and does not move it); a patch from before the held tree is dropped, and one from
 * a revision the tree has not reached, or for a tab it does not hold, means an event was missed, so the tree is read again. There is no replay: a reconnect reads the tree without asking this.
 */
export function applyWebEvent(tree: NasWebTree, event: NasWebChanged | NasWebTabPatch): WebEventResult {
  if (event.type === "web_changed") {
    return { tree, refetch: event.rev > tree.rev };
  }
  if (event.rev < tree.rev) {
    return { tree, refetch: false };
  }
  const index = tree.tabs.findIndex((tab) => tab.id === event.tab);
  if (index < 0 || event.rev > tree.rev) {
    return { tree, refetch: true };
  }
  const held = tree.tabs[index] as unknown as Record<string, unknown>;
  const changed = Object.entries(event).filter(([field, value]) => !ENVELOPE.includes(field) && !sameValue(held[field], value));
  const cleared = CLEARED_WHEN_ABSENT.filter((field) => !(field in event) && field in held);
  if (changed.length === 0 && cleared.length === 0) {
    // An event that says what the tab already is changes nothing, so nothing downstream redraws.
    return { tree, refetch: false };
  }
  const patched: Record<string, unknown> = { ...tree.tabs[index] };
  for (const [field, value] of Object.entries(event)) {
    if (!ENVELOPE.includes(field)) {
      patched[field] = value;
    }
  }
  for (const field of CLEARED_WHEN_ABSENT) {
    if (!(field in event)) {
      delete patched[field];
    }
  }
  const tabs = tree.tabs.map((tab, at) => (at === index ? (patched as NasWebTab) : tab));
  return { tree: { ...tree, tabs }, refetch: false };
}
