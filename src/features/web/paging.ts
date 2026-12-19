import type { NasWebTab, NasWebTree } from "../../types/nas";
import { tabsOf } from "./tree";

/** A workspace's tabs in the order the sidebar shows them: the pinned ones, then the temporary ones. This is the order every rule below walks. */
export function tabOrder(tree: NasWebTree, workspace: string): NasWebTab[] {
  const sections = tabsOf(tree, workspace);
  return [...sections.pinned, ...sections.temporary];
}

/** The tab to show once `id` is closed, as a browser does it: the one to its right, else the one to its left, else none. */
export function neighbourAfterClose(order: readonly string[], id: string): string | null {
  const at = order.indexOf(id);
  if (at < 0) {
    return null;
  }
  return order[at + 1] ?? order[at - 1] ?? null;
}

/** Where a tab opened from `opener` goes: right after it. A pinned opener has no temporary tab after it, so the new one is the first temporary tab (`""`). */
export function placeAfterOpener(opener: NasWebTab): string {
  return opener.pinned ? "" : opener.id;
}

/** The tab one step from `id` in the order, wrapping at the ends; null when there is nowhere else to go. */
export function tabAtStep(order: readonly string[], id: string, step: 1 | -1): string | null {
  const at = order.indexOf(id);
  return order.length < 2 || at < 0 ? null : (order[(at + step + order.length) % order.length] ?? null);
}
