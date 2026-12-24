/**
 * A toast is a notification: one pushed while the window is not focused is also raised as a native notification, once. The
 * toast itself stays up until Ankur is back to see it (see the Toaster). Nothing that toasts needs to know this.
 */

import { getToasts, subscribeToasts, type Toast } from "../../contexts/toasts";
import { clearWarning, setWarning } from "../../contexts/health";
import { logLine } from "../lib/log";
import { windowFocused } from "./focus";
import { notifyAgentMessage } from "./notify";

/** Tells the light that says notifications cannot be shown, or puts it out. */
export function notificationFailed(error: unknown): void {
  const message = error instanceof Error ? error.message : String(error);
  logLine("error", message, "notification_failed");
  setWarning({ key: "notifications", tone: "error", module: "system", label: "Notifications off", detail: message });
}

/** Raises a native notification through `send`, keeping the notifications light true. */
export function raiseNative(send: Promise<void>): void {
  send.then(() => clearWarning("notifications"), notificationFailed);
}

/** Watches the toast store and notifies for what arrives unseen. Returns the function that stops it. */
export function startToastDelivery(): () => void {
  const delivered = new Set<number>();
  const deliver = (toasts: Toast[]) => {
    for (const toast of toasts) {
      if (delivered.has(toast.id)) {
        continue;
      }
      delivered.add(toast.id);
      if (!windowFocused()) {
        raiseNative(notifyAgentMessage(`toast:${toast.id}`, toast.title, toast.body ?? ""));
      }
    }
  };
  deliver(getToasts());
  return subscribeToasts(deliver);
}
