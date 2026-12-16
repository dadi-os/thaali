/**
 * How wide the two resizable side panes are right now, so each can leave the other its room: the conversation rail on the left and the
 * browsing sidebar on the right both take their bounds from the window less the other, and the main area keeps its minimum.
 */

type Pane = "rail" | "web";
type Listener = () => void;

const widths: Record<Pane, number> = { rail: 0, web: 0 };
const listeners = new Set<Listener>();

/** The width in px a pane takes of the window now; 0 until it has been laid out. */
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

/** Says how wide a pane is. */
export function setPaneWidth(pane: Pane, width: number): void {
  if (widths[pane] === width) {
    return;
  }
  widths[pane] = width;
  for (const listener of listeners) {
    listener();
  }
}
