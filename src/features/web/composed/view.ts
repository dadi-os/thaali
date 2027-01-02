import type { NasWebTab, NasWebTree } from "../../../types/nas";
import { isPane } from "../tree";
import { defaultSide, hasLeaf, layoutFor, leavesOf, MAX_PANES, type Box, type DropSpot, type Layout, type Side } from "./layout";
import { composedOf, isComposed } from "./model";

/** The leaf that stands in a layout for a pane that is not there yet: the new area of `:split`, and where a carried tab would land. */
export const BED = "bed";

/** The new area `:split` opened in the tab `host` (a tab or a composed tab), on `side` of the pane `beside`. Nothing of it is saved: it is one device's, until something is chosen for it. */
export type PendingPane = { host: string; beside: string; side: Side };

/** What a drag over the view of `host` would do, drawn before it is let go: the arrangement to come, with {@link BED} where the carried tab lands (none when panes only change places). */
export type DropPreview = { host: string; layout: Layout | null; refuse?: string; /** What is carried, named in the place it would take: its words, and its id when it is a tab. */ coming?: { label: string; tab?: string } };

type ViewState = {
  /** The pane with the focus in each composed tab on this device. */
  focused: ReadonlyMap<string, string>;
  pending: PendingPane | null;
  preview: DropPreview | null;
  /** The pane that fills the view of a composed tab for a while (Fill view). */
  filled: ReadonlyMap<string, string>;
  /** The composed tab being named, where its name stands in the sidebar. */
  renaming: string | null;
};

let state: ViewState = { focused: new Map(), pending: null, preview: null, filled: new Map(), renaming: null };
const listeners = new Set<() => void>();
const put = (next: ViewState) => {
  state = next;
  listeners.forEach((listener) => listener());
};

/** Subscribes to what this device holds of composed views: focus, the pending pane, a drop's preview, a filled pane. */
export function subscribeView(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export function getView(): ViewState {
  return state;
}

/** The pane of `composed` with the focus: the one last pressed or moved to, else its first. A pane being carried out of the view does not have it: the first of those that stay does. */
export function focusedPane(composed: NasWebTab, view: ViewState = state): string | null {
  const out = view.preview !== null && view.preview.host === composed.id && view.preview.layout !== null ? view.preview.layout : null;
  const leaves = (composed.layout === undefined ? [] : leavesOf(composed.layout)).filter((id) => out === null || hasLeaf(out, id));
  const held = view.focused.get(composed.id);
  return held !== undefined && leaves.includes(held) ? held : (leaves[0] ?? null);
}

export function setFocusedPane(composed: string, pane: string): void {
  if (state.focused.get(composed) !== pane) {
    put({ ...state, focused: new Map(state.focused).set(composed, pane) });
  }
}

export function setPending(pending: PendingPane | null): void {
  if (pending !== null || state.pending !== null) {
    put({ ...state, pending });
  }
}

export function setPreview(preview: DropPreview | null): void {
  if (preview !== null || state.preview !== null) {
    put({ ...state, preview });
  }
}

/** Fills the view of `composed` with `pane`, or gives the view back to all of them with null. */
export function setFilled(composed: string, pane: string | null): void {
  const filled = new Map(state.filled);
  if (pane === null) {
    filled.delete(composed);
  } else {
    filled.set(composed, pane);
  }
  put({ ...state, filled });
}

/** Starts naming a composed tab, or with null ends it. */
export function setRenaming(composed: string | null): void {
  if (state.renaming !== composed) {
    put({ ...state, renaming: composed });
  }
}

/** For tests: nothing is held. */
export function resetView(): void {
  put({ focused: new Map(), pending: null, preview: null, filled: new Map(), renaming: null });
}

/** The tab whose view a pane or a tab is shown in: the composed tab it is a pane of, else itself. */
export function hostOf(tree: NasWebTree, tab: NasWebTab): NasWebTab {
  return (isPane(tab) ? composedOf(tree, tab) : undefined) ?? tab;
}

/** The arrangement the view of `host` has: a composed tab's own, and one pane for any other tab. */
export function layoutOf(host: NasWebTab): Layout {
  return isComposed(host) && host.layout !== undefined ? host.layout : { pane: host.id };
}

/**
 * Where `:split` opens its new area from the pane `beside`: on `side` when one is named, else to the right when the pane is at least as wide as it is tall and below it otherwise.
 * A string is why it cannot: the view is full, or the panes would be too small.
 */
export function splitPlan(host: NasWebTab, beside: string, side: Side | null, box: Box, fitsIn: (layout: Layout) => boolean): PendingPane | string {
  const layout = layoutOf(host);
  if (leavesOf(layout).length >= MAX_PANES) {
    return "Four panes is the most";
  }
  const at = hasLeaf(layout, beside) ? beside : leavesOf(layout)[0]!;
  const first = side ?? defaultSide(layout, at, box);
  const tries: Side[] = side !== null ? [side] : [first, first === "right" ? "down" : "right"];
  for (const one of tries) {
    const next = layoutFor(layout, BED, { kind: "beside", at, side: one });
    if (next !== null && fitsIn(next)) {
      return { host: host.id, beside: at, side: one };
    }
  }
  return "No room for another pane here";
}

/** The spot a pending pane stands at. */
export function spotOf(pending: PendingPane): DropSpot {
  return { kind: "beside", at: pending.beside, side: pending.side };
}
