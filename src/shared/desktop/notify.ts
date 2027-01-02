import {
  isPermissionGranted,
  requestPermission,
  sendNotification,
} from "@tauri-apps/plugin-notification";
import { isTauriRuntime } from "./runtime";

const MAX_SEEN = 500;
const seen = new Set<string>();

let quiet = false;

/** Stops (or allows again) native notifications: while a page has the whole window for a video of its own, nothing of Dadi may appear over it. The message stays unread in its thread. */
export function setNotificationsQuiet(on: boolean): void {
  quiet = on;
}

/**
 * Raise a native notification for a Hath `notification` event (an agent's message to you;
 * Hath alone decides what qualifies and supplies the plain-text preview) while the dadi
 * window is hidden or unfocused, unless notifications are quiet ({@link setNotificationsQuiet}). Desktop only: the plain-browser dev build has no
 * notification plugin. Permission is asked for the first time it is needed. An `id` already
 * seen (a repeat or replay) is not shown again.
 * @throws When permission is refused or the OS rejects the notification.
 */
export async function notifyAgentMessage(id: string, agentName: string, text: string): Promise<void> {
  if (!isTauriRuntime() || quiet || document.hasFocus() || seen.has(id)) {
    return;
  }
  seen.add(id);
  if (seen.size > MAX_SEEN) {
    seen.delete(seen.values().next().value as string);
  }
  const granted = (await isPermissionGranted()) || (await requestPermission()) === "granted";
  if (!granted) {
    throw new Error(`notification permission not granted; ${agentName}'s message was not shown`);
  }
  sendNotification({ title: agentName, body: text });
}
