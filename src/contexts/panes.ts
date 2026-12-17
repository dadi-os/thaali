/**
 * What the two resizable side panes take of the window, so each leaves the other its room: the conversation rail on the left reports its width and the
 * browsing sidebar on the right the least it keeps (its narrowest width, or its rail's while collapsed). The sidebar fits the window less the rail's width, and the
 * rail the window less the sidebar's least, so the two never answer each other's width and cannot trade places forever; the main area keeps its minimum.
 */

type Pane = "rail" | "web";
type Listener = () => void;

const widths: Record<Pane, number> = { rail: 0, web: 0 };
const listeners = new Set<Listener>();

/** What a pane takes of the window now, in px: the rail's width, the sidebar's least; 0 until it has been laid out. */
export function getPaneWidth(pane: Pane): number {
  return widths[pane];
}

/** Listens for either pane changing width; returns the unsubscribe function. */
export function subscribePanes(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Says what a pane takes. */
export function setPaneWidth(pane: Pane, width: number): void {
  if (widths[pane] === width) {
    return;
  }
  widths[pane] = width;
  for (const listener of listeners) {
    listener();
  }
}
