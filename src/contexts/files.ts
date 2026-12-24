/**
 * Opening a box path from anywhere: a `box://` link in a message, a finished download. The links and the tab host are far apart in the tree, so they share this one place:
 * a link asks, the host mounted in the app frame (`features/web/file`) answers by finding or making the file tab.
 */

/** A request to show a path of the box. */
export type OpenBoxRequest = {
  /** The absolute box path. */
  path: string;
  /** Whether the path is a folder, as a link with a trailing slash says. */
  folder: boolean;
  /** Make the tab but stay where the person is: Cmd/Ctrl-click. */
  background?: boolean;
};

type Listener = (request: OpenBoxRequest) => void;

const listeners = new Set<Listener>();

/** Asks for `path` to be opened as a tab. */
export function requestOpenBox(request: OpenBoxRequest): void {
  for (const listener of listeners) {
    listener(request);
  }
}

/** Listens for open requests; returns the unsubscribe function. */
export function subscribeOpenBox(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
