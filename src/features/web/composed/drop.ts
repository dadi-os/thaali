import { useEffect, useRef, type RefObject } from "react";
import { pushToast } from "../../../contexts/toasts";
import { getOpenTab, setOpenTab } from "../../../contexts/webTab";
import { getDragState, registerDropZone, subscribeDrag, type Carried, type DragState } from "../../../shared/interaction/drag";
import { TAB_SCHEME } from "../../../shared/lib/content/tabLink";
import { baseName } from "../../../shared/lib/content/fileLink";
import type { NasWebTab, NasWebTree } from "../../../types/nas";
import { failureWords } from "../data/failure";
import { useWebActions } from "../data/useWebActions";
import { fileOf } from "../file/fileDrag";
import { tabPathOf } from "../file/target";
import { isSystemOwned } from "../tree";
import type { Joining } from "./actions";
import { hasLeaf, leavesOf, MAX_PANES, plannedDrop, removeLeaf, replaceLeaf, spotAt, swapLeaves, type Box, type DropSpot, type Layout } from "./layout";
import { canBePane, isComposed } from "./model";
import { BED, setFocusedPane, setPreview, type DropPreview } from "./view";

/** Why a view takes nothing more, said once when the thing is let go over it. */
export const FULL_WORDS = "Four panes is the most";
export const ROOM_WORDS = "No room for another pane here";

/** The tab a carried thing is: a tab's row or a pane's cap, or a link to a tab carried from the bar's list. */
function tabOf(tree: NasWebTree, carried: Carried): NasWebTab | null {
  const id = carried.kind === "tab" ? carried.id : carried.kind === "link" && carried.link !== undefined ? tabLinked(carried.link.markdown) : null;
  return id === null ? null : (tree.tabs.find((tab) => tab.id === id) ?? null);
}

function tabLinked(markdown: string): string | null {
  const at = markdown.indexOf(`(${TAB_SCHEME}`);
  const end = at < 0 ? -1 : markdown.indexOf(")", at);
  return end < 0 ? null : decodeURIComponent(markdown.slice(at + 1 + TAB_SCHEME.length, end));
}

/** What letting a carried thing go over a view would do. */
export type ViewDrop =
  | { kind: "join"; joining: Joining; incoming: string; spot: DropSpot; layout: Layout }
  | { kind: "arrange"; layout: Layout; pane: string }
  | { kind: "refuse"; words?: string }
  /** The thing is where it would land already. */
  | { kind: "stay" };

/**
 * What a thing carried over the view of `host` would do at the point (`x`, `y`) of `box`, sides first: the left and right halves of the pane under the pointer put it beside that pane, the top and bottom quarters stack it,
 * the outer edge of a view of several panes gives it the whole side, and a stack the view has no room for falls back to the side nearer the pointer. Null when the thing is none of a view's business.
 */
export function viewDrop(tree: NasWebTree, host: NasWebTab, layout: Layout, box: Box, carried: Carried, x: number, y: number, narrow: boolean): ViewDrop | null {
  const file = fileOf(carried);
  const tab = file === null ? tabOf(tree, carried) : null;
  if (file === null && tab === null) {
    return null;
  }
  if (isSystemOwned(tree, host.workspace_id) || !(isComposed(host) || canBePane(host))) {
    return { kind: "refuse" };
  }
  const own = tab !== null && hasLeaf(layout, tab.id) && isComposed(host);
  if (tab !== null && !own && (isComposed(tab) || !canBePane(tab) || tab.id === host.id || tab.workspace_id !== host.workspace_id || isSystemOwned(tree, tab.workspace_id))) {
    return { kind: "refuse" };
  }
  if (narrow) {
    return { kind: "refuse", words: ROOM_WORDS };
  }
  if (!own && leavesOf(layout).length >= MAX_PANES) {
    return { kind: "refuse", words: FULL_WORDS };
  }
  const spot = spotAt(layout, box, x, y);
  if (spot === null) {
    return null;
  }
  const incoming = tab?.id ?? BED;
  if (own && (leavesOf(layout).length < 2 || (spot.kind === "beside" && spot.at === incoming))) {
    return { kind: "stay" };
  }
  const planned = plannedDrop(layout, incoming, spot, box, x - box.x < box.width / 2 ? "left" : "right");
  if (planned === null) {
    return { kind: "refuse", words: ROOM_WORDS };
  }
  if (own) {
    return { kind: "arrange", layout: planned.layout, pane: incoming };
  }
  const joining: Joining = tab !== null ? { tab } : { make: { kind: "file", path: tabPathOf({ path: file!.path, folder: file!.folder }), title: baseName(file!.path) } };
  return { kind: "join", joining, incoming, spot: planned.spot, layout: planned.layout };
}

/** Which zone drew the preview on show, so it goes when the pointer leaves that zone; `out` is a pane carried out of its view, which lasts as long as the drag. */
let previewOf: string | null = null;

/** Draws what a drop would do (see `DropPreview`) for as long as the pointer stays over the target `key`. */
export function previewFor(key: string, host: string, layout: Layout | null, refuse?: string, coming?: DropPreview["coming"]): void {
  previewOf = key;
  setPreview({ host, layout, ...(refuse === undefined ? {} : { refuse }), ...(coming === undefined ? {} : { coming }) });
}

function clearPreview(): void {
  previewOf = null;
  setPreview(null);
}

/**
 * Makes the view of `host` a place to drop things: a tab's row, a pane's cap, or a file joins it where the pointer is, and the view shows the arrangement to come before it is let go, what is there gliding aside for the bed the thing will lie in.
 * A cap dropped on another cap changes the two panes' places. A pane carried out of the view leaves it: the others close over its place at once, and it lands where it is dropped in the sidebar, or just after the tab's own row
 * when it is let go anywhere else.
 */
export function useViewDrop({ host, tree, root, layout, box, narrow }: { host: NasWebTab; tree: NasWebTree; root: RefObject<HTMLDivElement | null>; layout: Layout; box: Box; narrow: boolean }): void {
  const web = useWebActions();
  const now = useRef({ host, tree, layout, box, narrow, web });
  now.current = { host, tree, layout, box, narrow, web };
  useEffect(() => {
    const viewKey = `view:${host.id}`;
    const failed = (error: unknown) => pushToast({ key: "web-composed", tone: "error", title: "Couldn’t do that", body: failureWords(error) });
    const read = (carried: Carried, at: { fx: number; fy: number }) => {
      const { host: on, tree: held, layout: arranged, box: within, narrow: small } = now.current;
      return viewDrop(held, on, arranged, within, carried, within.x + at.fx * within.width, within.y + at.fy * within.height, small);
    };
    const swap = (carried: Carried, key: string): Layout | null => {
      const { host: on, layout: arranged } = now.current;
      const over = key.startsWith("cap:") ? key.slice(4) : null;
      return over !== null && carried.kind === "tab" && isComposed(on) && over !== carried.id && hasLeaf(arranged, carried.id) && hasLeaf(arranged, over) ? swapLeaves(arranged, carried.id, over) : null;
    };
    const unregister = registerDropZone({
      plan: (carried, key, at) => {
        if (at.element.closest("[data-drop^='view:']") !== root.current && at.element !== root.current) {
          return null;
        }
        const swapped = swap(carried, key);
        if (swapped !== null) {
          previewFor(key, host.id, swapped);
          return { type: "into" };
        }
        if (key !== viewKey) {
          return null;
        }
        const drop = read(carried, at);
        if (drop === null) {
          return null;
        }
        if (drop.kind === "stay") {
          previewFor(viewKey, host.id, now.current.layout);
          return "stay";
        }
        if (drop.kind === "refuse") {
          previewFor(viewKey, host.id, null, drop.words ?? "");
          return { type: "refuse" };
        }
        previewFor(viewKey, host.id, drop.kind === "join" ? replaceLeaf(drop.layout, drop.incoming, BED) : drop.layout, undefined, drop.kind === "join" ? { label: carried.label, ...(carried.kind === "tab" ? { tab: carried.id } : {}) } : undefined);
        return { type: "into" };
      },
      drop: (carried, key, _verdict, at) => {
        const { host: on, web: actions } = now.current;
        const swapped = swap(carried, key);
        const drop = swapped !== null ? ({ kind: "arrange", layout: swapped, pane: carried.id } as const) : read(carried, at);
        clearPreview();
        if (drop === null || drop.kind === "stay" || drop.kind === "refuse") {
          return undefined;
        }
        if (drop.kind === "arrange") {
          void actions.arrange(on, drop.layout).catch(failed);
          return { at: `[data-pane="${CSS.escape(drop.pane)}"] .pane-cap`, whole: true };
        }
        let landed: string | null = "tab" in drop.joining ? drop.joining.tab.id : null;
        void actions.join(on, drop.joining, drop.spot).then((joined) => {
          if (joined !== null) {
            landed = joined.pane;
            setFocusedPane(joined.composed, joined.pane);
            if (getOpenTab() === on.id) {
              setOpenTab(joined.composed);
            }
          }
        }, failed);
        return { at: () => (landed === null ? null : document.querySelector(`[data-pane="${CSS.escape(landed)}"] .pane-cap`)), whole: true };
      },
    });

    // A pane carried out of the view: the others close over its place while it is away, and let go over nothing it leaves the view for the row after the tab's own.
    let last: DragState | null = null;
    let released = false;
    const up = () => {
      released = true;
    };
    const watch = () => {
      const state = getDragState();
      const was = last;
      last = state;
      const { host: on, tree: held, layout: arranged, web: actions } = now.current;
      if (state === null) {
        const carried = was?.carried;
        const pane = carried?.kind === "tab" && isComposed(on) ? held.tabs.find((tab) => tab.id === carried.id && tab.composed_in === on.id) : undefined;
        if (previewOf !== null) {
          clearPreview();
        }
        if (pane !== undefined && was !== null && was.over === null && released) {
          void actions.takeOut(pane).catch(failed);
        }
        released = false;
        return;
      }
      if (was === null) {
        released = false;
      }
      const mine = state.carried.kind === "tab" && isComposed(on) && hasLeaf(arranged, state.carried.id);
      const inside = state.over === viewKey || (state.over?.startsWith("cap:") ?? false);
      if (state.verdict === "refuse" && state.over === viewKey) {
        return;
      }
      if (mine && !inside) {
        const rest = removeLeaf(arranged, state.carried.id);
        previewFor("out", on.id, rest ?? arranged);
      } else if (previewOf !== null && previewOf !== state.over && !(previewOf === viewKey && state.over === null && mine)) {
        clearPreview();
      }
    };
    const unwatch = subscribeDrag(watch);
    window.addEventListener("pointerup", up, true);
    return () => {
      unregister();
      unwatch();
      window.removeEventListener("pointerup", up, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [host.id]);
}
