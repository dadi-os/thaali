import type { NasWebChanged, NasWebTab, NasWebTabPatch, NasWebTree } from "../../../types/nas";

/** The fields of a `tab_state` event that are not tab fields. */
const ENVELOPE = ["type", "tab", "rev"];

/** Fields whose absence from a `tab_state` event is itself the news: no `driving` means no helper is working. */
const CLEARED_WHEN_ABSENT = ["driving"] as const;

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

/** Whether `event` is one of the browsing events the tree reduces. */
export function isWebEvent(event: unknown): event is NasWebChanged | NasWebTabPatch {
  const type = typeof event === "object" && event !== null ? (event as { type?: unknown }).type : undefined;
  return type === "web_changed" || type === "tab_state";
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
