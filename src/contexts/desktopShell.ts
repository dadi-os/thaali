/** Desktop shell actions from inside the page (the onboarding's Forget link) to the shell that owns the confirmation. */

export type DesktopShellAction = { type: "forget_device" };

type Listener = (action: DesktopShellAction) => void;

const listeners = new Set<Listener>();

/** Subscribe to shell actions. Returns unsubscribe. */
export function subscribeDesktopShell(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Dispatch a shell action to all listeners. */
export function dispatchDesktopShell(action: DesktopShellAction): void {
  for (const listener of listeners) {
    listener(action);
  }
}
