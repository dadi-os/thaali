import { tabOf } from "../../../shared/api/decode";
import type { LinkChange } from "../../../shared/api/nas/link";
import type { NasWebFolder, NasWebTab, NasWebTabPatch, NasWebTree, NasWebWorkspace } from "../../../types/nas";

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

const byOrder = <T extends { order: number }>(a: T, b: T) => a.order - b.order;

/**
 * Apply one commit from the sync link: the entities it upserts and removes, in Nas's order, after which the tree is at the commit's `rev`. A commit the tree already holds is dropped. Null when the
 * commit is not the one after the held revision or cannot be read, so the tree can no longer follow and must be had whole again.
 */
export function applyCommit(tree: NasWebTree, rev: number, changes: readonly LinkChange[]): NasWebTree | null {
  if (rev <= tree.rev) {
    return tree;
  }
  if (rev !== tree.rev + 1) {
    return null;
  }
  let { tabs, folders, workspaces } = tree;
  for (const change of changes) {
    switch (change.type) {
      case "tab_upsert": {
        const tab = tabOf(change.tab);
        if (tab === null) {
          return null;
        }
        tabs = tabs.some((held) => held.id === tab.id) ? tabs.map((held) => (held.id === tab.id ? tab : held)) : [...tabs, tab];
        break;
      }
      case "tab_remove":
        tabs = tabs.filter((held) => held.id !== change.id);
        break;
      case "folder_upsert": {
        const folder = change.folder as NasWebFolder;
        folders = (folders.some((held) => held.id === folder.id) ? folders.map((held) => (held.id === folder.id ? folder : held)) : [...folders, folder]).sort(byOrder);
        break;
      }
      case "folder_remove":
        folders = folders.filter((held) => held.id !== change.id);
        break;
      case "workspace_upsert": {
        const workspace = change.workspace as NasWebWorkspace;
        workspaces = workspaces.some((held) => held.id === workspace.id) ? workspaces.map((held) => (held.id === workspace.id ? workspace : held)) : [...workspaces, workspace];
        break;
      }
      case "workspace_remove":
        workspaces = workspaces.filter((held) => held.id !== change.id);
        break;
      default:
        return null;
    }
  }
  return { ...tree, rev, tabs, folders, workspaces };
}

/**
 * Apply one `tab_state` to the held tree: it patches one tab in place, carries the current `rev` and does not move it. One from before the held tree is dropped, and one from a revision the tree has
 * not reached, or for a tab it does not hold, means something was missed, so the tree must be had whole again.
 */
export function applyWebEvent(tree: NasWebTree, event: NasWebTabPatch): WebEventResult {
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
