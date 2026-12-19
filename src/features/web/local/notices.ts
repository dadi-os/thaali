import type { ToastInput } from "../../../contexts/toasts";
import { permissionWords } from "./bars";
import type { PermissionAsk } from "./store";

/** How long the offer to save a login stays up before it goes as Not now. */
export const LOGIN_OFFER_MS = 20_000;

/** The toast key of a tab's offer to save a login. */
export const loginKey = (tab: string) => `web-login-${tab}`;
/** The toast key of a tab's permission request. */
export const permissionKey = (tab: string) => `web-permission-${tab}`;

/**
 * The toast offered after a page submits a login Chaavi does not hold. Saving sends the password from this device's process straight to Chaavi; it never reaches this screen.
 * Leaving it alone or dismissing it is Not now; Never for this site is remembered on this device.
 */
export function loginNotice(offer: { host: string; username: string }, tab: string, answers: { save: () => void; later: () => void; never: () => void }): ToastInput {
  return {
    key: loginKey(tab),
    tone: "info",
    module: "chaavi",
    title: "Save login to Chaavi?",
    body: offer.username === "" ? offer.host : `${offer.username} on ${offer.host}`,
    visibleMs: LOGIN_OFFER_MS,
    actions: [
      { label: "Save", fill: true, run: answers.save },
      { label: "Not now", run: answers.later },
      { label: "Never for this site", run: answers.never },
    ],
    onClose: answers.later,
  };
}

/** The toast a page's permission request opens. It stays until answered: the page is waiting, and Allow reloads it so the request is made again with the answer in place. */
export function permissionNotice(ask: PermissionAsk, tab: string, answers: { answer: (allowed: boolean) => void; dropped: () => void }): ToastInput {
  return {
    key: permissionKey(tab),
    tone: "info",
    title: `${ask.origin.replace(/^https?:\/\//, "")} wants to ${permissionWords(ask.permission)}`,
    persistent: true,
    actions: [
      { label: "Allow", fill: true, run: () => answers.answer(true) },
      { label: "Block", run: () => answers.answer(false) },
    ],
    onClose: answers.dropped,
  };
}
